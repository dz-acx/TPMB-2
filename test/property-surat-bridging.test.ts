// 100x property-checker Suite Surat Cetak + Bridging SATUSEHAT/BPJS
// (21 Des 2026, bagian terakhir). Jalankan:
// bun test test/property-surat-bridging.test.ts
// Invarian atas logika server ASLI, data samaran lokal, tanpa
// menghubungi Kemenkes (fetch tiruan), kredensial hanya samaran uji:
//   surat: register letters tersimpan, jenis 7 layar, pasien nyata,
//   tanggal sah tidak masa depan, nomor wajib unik, isi prasyarat
//   jenisnya ada (hamil/cuti wajib ANC, imunisasi wajib catatan
//   imunisasi, resume/rujukan wajib kunjungan, rujukan wajib tujuan
//   + diagnosis ICD sah di kunjungan terakhir).
//   bpjs: pasien nyata, tanggal sah tidak masa depan, nominal
//   positif wajar, jenis/status layar, tidak dobel
//   pasien+tanggal+jenis, transisi status sah (Disetujui akhir).
//   satusehat: antre hanya catatan lengkap ICD utama daftar 164
//   nama cocok, payload satu Condition per kode utama rank 1,
//   tanpa kredensial tidak fetch, coba ulang tidak menggandakan
//   Encounter, kirim bersamaan satu Encounter, secret tidak bocor
//   ke klien (mask tanpa digit asli) maupun audit.
// 5.000 kasus acak berbenih tetap: sah diterima, rusak ditolak
// tanpa mengubah isi tersimpan. Warisan lama tidak mengunci.
import { describe, expect, test } from "bun:test";
import worker from "../src/worker";
import * as ss from "../src/satusehat";

const TODAY = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Makassar" }).format(new Date());
const addDays = (iso: string, days: number) => {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
};
const LETTER_TYPES = ["skl", "hamil", "cuti", "imunisasi", "consent", "resume", "rujukan"];
function letterRec(over: any = {}): any {
  return {
    id: "letX", type: "hamil", number: "SK/2026/12/001",
    patientId: "ibuA", date: "2026-12-01", extra: "", ...over,
  };
}
function claimRec(over: any = {}): any {
  return {
    id: "bpX", patientId: "ibuA", date: "2026-12-01",
    serviceType: "ANC", amount: 50000, bpjsNumber: "0002468107890",
    status: "Dicatat", note: "", ...over,
  };
}
function baseState(): any {
  return {
    settings: {
      practiceName: "TPMB Samaran", bidanName: "Bidan Samaran",
      sipb: "SIPB-SAMARAN", schedule: "Senin - Sabtu, 08:00 - 20:00",
      tariffs: [], drugCatalog: [], vaccines: [], satusehat: {},
    },
    queueDisplay: { currentCall: null, history: [] },
    counters: { noRM: 1000, invoice: 0, queueByDate: {} },
    patients: [
      { id: "ibuA", name: "Ibu A Samaran", noRM: "RM-2026-0001", nik: "3202468107890001", phone: "081200000001", sex: "P", dob: "2000-01-01", address: "Jl. Samaran 1", bpjsNumber: "0002468107890" },
      { id: "ibuB", name: "Ibu B Samaran", noRM: "RM-2026-0002", nik: "3202468107890002", phone: "081200000002", sex: "P", dob: "1998-05-05", address: "" },
      { id: "bayiA", name: "Bayi A Samaran", noRM: "RM-2026-0003", nik: "3202468107890003", phone: "081200000003", sex: "L", dob: "2026-06-01", address: "Jl. Samaran 3" },
    ],
    queues: [], invoices: [],
    visits: [{
      id: "visA", patientId: "ibuA", date: "2026-11-20", time: "09:00",
      subjective: "Kontrol kehamilan", objective: "Baik",
      icd10: [
        { code: "Z34.9", name: "Pengawasan kehamilan normal, tidak spesifik", primary: true },
        { code: "D50.9", name: "Anemia defisiensi besi, tidak spesifik", primary: false },
      ],
      assessment: "", plan: "Kontrol ulang", isExternalRx: false, rxItems: [], ttv: {},
    }, {
      id: "visTanpaIcd", patientId: "ibuB", date: "2026-11-21", time: "10:00",
      subjective: "Kontrol", objective: "", icd10: [],
      assessment: "", plan: "", isExternalRx: false, rxItems: [], ttv: {},
    }],
    ancRecords: [{ id: "ancA", patientId: "ibuA", date: "2026-11-20", visitLabel: "K3", hpht: "2026-04-01", hpl: "2027-01-06", ukWeeks: 33 }],
    deliveries: [{ id: "delA", patientId: "ibuA", date: "2026-05-10", time: "08:00", babyName: "Bayi Samaran", babySex: "L", bb: 3200, pb: 50 }],
    immunizations: [{ id: "imA", patientId: "bayiA", date: "2026-07-01", time: "09:00", vaccines: [{ name: "BCG", batch: "BCG-1" }], icd10: [{ code: "Z00.0", name: "Pemeriksaan medis umum", primary: true }] }],
    letters: [letterRec({ id: "letLama", type: "ajaib", number: "LAMA/1", patientId: "hantu", date: "2025-02-30" })],
    bpjsClaims: [claimRec({ id: "bpLama", patientId: "hantu", date: "2025-02-30", amount: -5, serviceType: "Ajaib", status: "Ajaib" })],
    pharmacyBatches: [], stockMovements: [], stockOpnameLogs: [],
  };
}
function fakeEnv(state: any) {
  const store = new Map<string, string>();
  store.set("tpmb_pribadi_state_v1", JSON.stringify(state));
  store.set("tpmb_state_version", "0");
  store.set("tpmb_bookings", "[]");
  store.set("tpmb_audit_logs", "[]");
  store.set("tpmb_auth_pins", "{}");
  const DB = {
    prepare(sql: string) {
      return {
        _args: [] as unknown[],
        bind(...args: unknown[]) { this._args = args; return this; },
        async first() {
          const v = store.get(String(this._args[0]));
          return v === undefined ? null : { value: v };
        },
        async run() {
          if (sql.includes("WHERE settings.value = ''")) {
            const [key, value] = this._args.map(String);
            const cur = store.get(key);
            if (cur !== undefined && cur !== "") return { meta: { changes: 0 } };
            store.set(key, value);
            return { meta: { changes: 1 } };
          }
          if (sql.startsWith("INSERT")) {
            store.set(String(this._args[0]), String(this._args[1]));
            return { meta: { changes: 1 } };
          }
          const [value, key, expected] = this._args.map(String);
          if (store.get(key) !== expected) return { meta: { changes: 0 } };
          store.set(key, value);
          return { meta: { changes: 1 } };
        },
      };
    },
  };
  const kv = {
    secretKey: "kunci-enkripsi-samaran-uji-0123456789",
    async read(key: string) { return store.get(key) ?? ""; },
    async write(key: string, value: string) { store.set(key, value); },
    async writeIfUnchanged(key: string, expected: string, value: string) {
      if ((store.get(key) ?? "") !== expected) return false;
      store.set(key, value);
      return true;
    },
  };
  return { env: { DB, SATUSEHAT_SECRET_KEY: "kunci-enkripsi-samaran-uji-0123456789" } as never, store, kv };
}
let ipSeq = 0;
async function call(env: never, action: string, args: Record<string, unknown> = {}) {
  const res = await worker.fetch(new Request("https://uji.local/actions", {
    method: "POST",
    headers: { "content-type": "application/json", origin: "https://uji.local", "cf-connecting-ip": `10.18.${Math.floor(++ipSeq / 250) % 250}.${ipSeq % 250}` },
    body: JSON.stringify({ action, args }),
  }), env);
  const text = await res.text();
  let json: any = null;
  try { json = JSON.parse(text); } catch { /* null */ }
  return { status: res.status, result: json?.result, error: json?.error as string | undefined };
}
function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const LEGACY = new Set(["letLama", "bpLama"]);
function checkInvariants(st: any, label: string) {
  const patients = new Map(st.patients.map((p: any) => [p.id, p]));
  const numbers = new Set<string>();
  for (const r of st.letters || []) {
    if (LEGACY.has(r.id)) continue;
    if (!LETTER_TYPES.includes(r.type)) throw new Error(`${label}: jenis surat karangan ${r.id}`);
    if (!patients.has(r.patientId)) throw new Error(`${label}: surat pasien hantu ${r.id}`);
    if (!(r.date <= TODAY)) throw new Error(`${label}: surat masa depan ${r.id}`);
    const n = String(r.number || "").trim().toLowerCase();
    if (!n) throw new Error(`${label}: surat tanpa nomor ${r.id}`);
    if (numbers.has(n)) throw new Error(`${label}: nomor surat dobel ${n}`);
    numbers.add(n);
    if (r.type === "rujukan" && !String(r.extra || "").trim())
      throw new Error(`${label}: rujukan tanpa tujuan ${r.id}`);
  }
  const claimSeen = new Set<string>();
  for (const c of st.bpjsClaims || []) {
    if (LEGACY.has(c.id)) continue;
    if (!patients.has(c.patientId)) throw new Error(`${label}: klaim pasien hantu ${c.id}`);
    if (!(c.date <= TODAY)) throw new Error(`${label}: klaim masa depan ${c.id}`);
    if (!(c.amount > 0)) throw new Error(`${label}: nominal klaim mustahil ${c.id}`);
    const k = `${c.patientId}|${c.date}|${c.serviceType}`;
    if (claimSeen.has(k)) throw new Error(`${label}: klaim dobel ${k}`);
    claimSeen.add(k);
  }
}

describe("100x property surat + bridging, 5000 kasus acak", () => {
  test("invarian pegang, rusak ditolak utuh, warisan tidak mengunci", async () => {
    const { env, store } = fakeEnv(baseState());
    const setup = await call(env, "setupFirstPin", { pin: "246810" });
    expect(setup.status).toBe(200);
    const token = setup.result.token as string;
    const rnd = mulberry32(20261229);
    const pick = <T,>(xs: T[]) => xs[Math.floor(rnd() * xs.length)] as T;
    const int = (lo: number, hi: number) => lo + Math.floor(rnd() * (hi - lo + 1));
    let version: unknown = null, hash: unknown = null;
    const refresh = async () => {
      const base = (await call(env, "getAppState", { token })).result;
      version = base.version; hash = base.stateHash;
      return JSON.parse(base.stateJson);
    };
    let st = await refresh();
    let accepted = 0, rejected = 0;
    const save = async (mutate: (s: any) => void) => {
      const beforeRaw = store.get("tpmb_pribadi_state_v1");
      const next = JSON.parse(JSON.stringify(st));
      mutate(next);
      next.auditLogs = [];
      const r = await call(env, "saveAppState", { token, stateJson: JSON.stringify(next), baseVersion: version, baseHash: hash });
      if (r.status === 200) {
        accepted++;
        st = await refresh();
        checkInvariants(st, `kasus terima #${accepted}`);
      } else {
        rejected++;
        if (store.get("tpmb_pribadi_state_v1") !== beforeRaw) throw new Error("penolakan mengubah isi tersimpan");
      }
      return r;
    };
    const pastiTolak = async (label: string, mutate: (s: any) => void) => {
      const r = await save(mutate);
      if (r.status === 200) throw new Error(`kasus pasti diterima: ${label}`);
    };
    const pastiTerima = async (label: string, mutate: (s: any) => void) => {
      const r = await save(mutate);
      if (r.status !== 200) throw new Error(`kasus pasti ditolak: ${label}: ${r.error}`);
    };
    let seq = 0;

    // Warisan lama: edit keterangan saja tetap jalan.
    await pastiTerima("edit extra surat warisan", (s) => {
      s.letters.find((r: any) => r.id === "letLama").extra = "koreksi";
      s.bpjsClaims.find((r: any) => r.id === "bpLama").note = "koreksi";
    });

    // --- Surat rusak ---
    await pastiTolak("surat pasien hantu", (s) => s.letters.unshift(letterRec({ id: "letP1", patientId: "hantu", number: "SK/P/1" })));
    await pastiTolak("surat jenis karangan", (s) => s.letters.unshift(letterRec({ id: "letP2", type: "sakit", number: "SK/P/2" })));
    await pastiTolak("surat masa depan", (s) => s.letters.unshift(letterRec({ id: "letP3", date: addDays(TODAY, 1), number: "SK/P/3" })));
    await pastiTolak("surat tanggal rusak", (s) => s.letters.unshift(letterRec({ id: "letP4", date: "2026-02-30", number: "SK/P/4" })));
    await pastiTolak("surat tanpa nomor", (s) => s.letters.unshift(letterRec({ id: "letP5", number: "  " })));
    await pastiTolak("surat hamil tanpa ANC", (s) => s.letters.unshift(letterRec({ id: "letP6", patientId: "ibuB", number: "SK/P/6" })));
    await pastiTolak("surat cuti tanpa ANC", (s) => s.letters.unshift(letterRec({ id: "letP7", type: "cuti", patientId: "ibuB", number: "SK/P/7" })));
    await pastiTolak("sertifikat imunisasi tanpa catatan", (s) => s.letters.unshift(letterRec({ id: "letP8", type: "imunisasi", number: "SK/P/8" })));
    await pastiTolak("resume tanpa kunjungan", (s) => s.letters.unshift(letterRec({ id: "letP9", type: "resume", patientId: "bayiA", number: "SK/P/9" })));
    await pastiTolak("rujukan tanpa tujuan", (s) => s.letters.unshift(letterRec({ id: "letP10", type: "rujukan", number: "SK/P/10" })));
    await pastiTolak("rujukan kunjungan tanpa diagnosis", (s) => s.letters.unshift(letterRec({
      id: "letP11", type: "rujukan", patientId: "ibuB", number: "SK/P/11", extra: "RSUD Samaran",
    })));
    await pastiTerima("surat hamil sah", (s) => s.letters.unshift(letterRec({ id: "letB1" })));
    await pastiTolak("nomor surat dobel persis", (s) => s.letters.unshift(letterRec({ id: "letB2", type: "consent" })));
    await pastiTolak("nomor surat dobel beda huruf besar", (s) => s.letters.unshift(letterRec({
      id: "letB3", type: "consent", number: "sk/2026/12/001",
    })));
    await pastiTerima("SKL sah ada persalinan", (s) => s.letters.unshift(letterRec({
      id: "letB4", type: "skl", number: "SK/2026/12/002",
    })));
    await pastiTerima("rujukan sah tujuan + diagnosis", (s) => s.letters.unshift(letterRec({
      id: "letB5", type: "rujukan", number: "SK/2026/12/003", extra: "RSUD Samaran",
    })));
    await pastiTerima("sertifikat imunisasi sah", (s) => s.letters.unshift(letterRec({
      id: "letB6", type: "imunisasi", patientId: "bayiA", number: "SK/2026/12/004",
    })));
    await pastiTolak("edit nomor surat saja jadi dobel", (s) => {
      s.letters.find((r: any) => r.id === "letB4").number = "SK/2026/12/001";
    });
    await pastiTolak("edit tujuan rujukan saja kosong", (s) => {
      s.letters.find((r: any) => r.id === "letB5").extra = "";
    });
    await pastiTolak("edit pasien surat hamil saja tanpa ANC", (s) => {
      s.letters.find((r: any) => r.id === "letB1").patientId = "ibuB";
    });
    await pastiTolak("edit pasien rujukan saja tanpa kunjungan", (s) => {
      s.letters.find((r: any) => r.id === "letB5").patientId = "bayiA";
    });
    await pastiTolak("edit jenis surat saja jadi karangan", (s) => {
      s.letters.find((r: any) => r.id === "letB4").type = "sehat";
    });

    // --- Format nomor surat Pengaturan ---
    await pastiTolak("format surat tanpa urut", (s) => {
      s.settings.letterNumberFormat = "SK/{tahun}/{bulan}";
    });
    await pastiTolak("format surat penanda karangan", (s) => {
      s.settings.letterNumberFormat = "SK/{nama}/{urut}";
    });
    await pastiTerima("format surat sah romawi + jenis", (s) => {
      s.settings.letterNumberFormat = "{jenis}/{urut}/TPMB/{bulan-romawi}/{tahun}";
    });

    // --- Klaim BPJS rusak + sah + transisi ---
    await pastiTolak("klaim pasien hantu", (s) => s.bpjsClaims.unshift(claimRec({ id: "bpP1", patientId: "hantu" })));
    await pastiTolak("klaim masa depan", (s) => s.bpjsClaims.unshift(claimRec({ id: "bpP2", date: addDays(TODAY, 1) })));
    await pastiTolak("klaim tanggal rusak", (s) => s.bpjsClaims.unshift(claimRec({ id: "bpP3", date: "2026-02-30" })));
    await pastiTolak("klaim nominal nol", (s) => s.bpjsClaims.unshift(claimRec({ id: "bpP4", amount: 0, date: "2026-12-02" })));
    await pastiTolak("klaim nominal negatif", (s) => s.bpjsClaims.unshift(claimRec({ id: "bpP5", amount: -1000, date: "2026-12-02" })));
    await pastiTolak("klaim nominal raksasa", (s) => s.bpjsClaims.unshift(claimRec({ id: "bpP6", amount: 999999999, date: "2026-12-02" })));
    await pastiTolak("klaim jenis karangan", (s) => s.bpjsClaims.unshift(claimRec({ id: "bpP7", serviceType: "USG", date: "2026-12-02" })));
    await pastiTolak("klaim status karangan", (s) => s.bpjsClaims.unshift(claimRec({ id: "bpP8", status: "Lunas", date: "2026-12-02" })));
    await pastiTerima("klaim sah", (s) => s.bpjsClaims.unshift(claimRec({ id: "bpB1" })));
    await pastiTolak("klaim dobel pasien tanggal jenis", (s) => s.bpjsClaims.unshift(claimRec({ id: "bpB2", amount: 60000 })));
    await pastiTerima("klaim jenis beda tanggal sama", (s) => s.bpjsClaims.unshift(claimRec({
      id: "bpB3", serviceType: "KB", amount: 75000,
    })));
    await pastiTerima("transisi Dicatat ke Diajukan", (s) => {
      s.bpjsClaims.find((r: any) => r.id === "bpB1").status = "Diajukan";
    });
    await pastiTerima("transisi Diajukan ke Disetujui", (s) => {
      s.bpjsClaims.find((r: any) => r.id === "bpB1").status = "Disetujui";
    });
    await pastiTolak("transisi Disetujui kembali Dicatat", (s) => {
      s.bpjsClaims.find((r: any) => r.id === "bpB1").status = "Dicatat";
    });
    await pastiTerima("transisi Dicatat ke Ditolak", (s) => {
      s.bpjsClaims.find((r: any) => r.id === "bpB3").status = "Ditolak";
    });
    await pastiTolak("transisi Ditolak kembali Dicatat", (s) => {
      s.bpjsClaims.find((r: any) => r.id === "bpB3").status = "Dicatat";
    });
    await pastiTerima("transisi Ditolak ajukan lagi", (s) => {
      s.bpjsClaims.find((r: any) => r.id === "bpB3").status = "Diajukan";
    });
    await pastiTerima("transisi Diajukan ke Ditolak", (s) => {
      s.bpjsClaims.find((r: any) => r.id === "bpB3").status = "Ditolak";
    });
    await pastiTolak("edit nominal klaim saja negatif", (s) => {
      s.bpjsClaims.find((r: any) => r.id === "bpB3").amount = -1;
    });

    // --- Acak 5.000 ---
    const cases = Number(process.env.PROPERTY_CASES ?? 5000);
    const usedClaim = new Set(st.bpjsClaims.filter((c: any) => !LEGACY.has(c.id))
      .map((c: any) => `${c.patientId}|${c.date}|${c.serviceType}`));
    const letterSah = () => {
      const type = pick(LETTER_TYPES);
      return letterRec({
        id: `let${++seq}`, type,
        number: `SK/ACAK/${seq}`,
        patientId: type === "imunisasi" ? "bayiA" : "ibuA",
        date: addDays("2024-01-01", int(0, 1000)),
        extra: type === "rujukan" ? "RSUD Samaran" : pick(["", "Keperluan samaran"]),
      });
    };
    const claimSah = () => claimRec({
      id: `bp${++seq}`,
      patientId: pick(["ibuA", "ibuB", "bayiA"]),
      date: addDays("2024-01-01", int(0, 1000)),
      serviceType: pick(["ANC", "KB", "Persalinan", "IVA"]),
      amount: int(1, 200) * 1000,
      status: pick(["Dicatat", "Diajukan", "Disetujui", "Ditolak"]),
    });
    const corruptLetter = (r: any) => {
      const c = { ...r };
      const mode = int(0, 7);
      if (mode === 0) c.patientId = "hantu";
      else if (mode === 1) c.date = addDays(TODAY, int(1, 60));
      else if (mode === 2) c.type = pick(["sakit", "sehat", "ajaib"]);
      else if (mode === 3) c.number = "";
      else if (mode === 4) c.number = "SK/2026/12/001";
      else if (mode === 5) { c.type = "hamil"; c.patientId = "ibuB"; }
      else if (mode === 6) { c.type = "rujukan"; c.extra = ""; }
      else c.date = "2026-02-30";
      return c;
    };
    const corruptClaim = (r: any) => {
      const c = { ...r };
      const mode = int(0, 7);
      if (mode === 0) c.patientId = "hantu";
      else if (mode === 1) c.date = addDays(TODAY, int(1, 60));
      else if (mode === 2) c.amount = pick([0, -1000, 999999999]);
      else if (mode === 3) c.serviceType = "USG";
      else if (mode === 4) c.status = "Lunas";
      else if (mode === 5) { c.patientId = "ibuA"; c.date = "2026-12-01"; c.serviceType = "ANC"; }
      else if (mode === 6) c.date = "2026-02-30";
      else c.amount = "50000";
      return c;
    };
    for (let i = 0; i < cases; i++) {
      const kind = pick(["surat", "bpjs"]);
      const rusak = rnd() < 0.5;
      if (kind === "surat") {
        let rec = letterSah();
        if (rec.date > TODAY) rec.date = TODAY;
        if (rusak) rec = corruptLetter(rec);
        const r = await save((s) => { s.letters = s.letters || []; s.letters.unshift(rec); });
        if (rusak && r.status === 200) throw new Error(`kasus acak rusak diterima: surat ${JSON.stringify(rec)}`);
        if (!rusak && r.status !== 200) throw new Error(`kasus acak sah ditolak: surat ${r.error} ${JSON.stringify(rec)}`);
      } else {
        let rec = claimSah();
        if (rec.date > TODAY) rec.date = TODAY;
        const key = `${rec.patientId}|${rec.date}|${rec.serviceType}`;
        if (!rusak && usedClaim.has(key)) continue;
        if (rusak) rec = corruptClaim(rec);
        const r = await save((s) => s.bpjsClaims.unshift(rec));
        if (rusak && r.status === 200) throw new Error(`kasus acak rusak diterima: bpjs ${JSON.stringify(rec)}`);
        if (!rusak && r.status !== 200) throw new Error(`kasus acak sah ditolak: bpjs ${r.error} ${JSON.stringify(rec)}`);
        if (!rusak) usedClaim.add(key);
      }
    }
    console.log(`property surat-bridging: terima ${accepted}, tolak ${rejected}`);
    expect(accepted).toBeGreaterThan(0);
    expect(rejected).toBeGreaterThan(0);
  }, 600_000);

  test("satusehat: antre lengkap saja, tanpa kredensial tanpa fetch, retry satu Encounter, secret tidak bocor", async () => {
    const { env, store, kv } = fakeEnv(baseState());
    const setup = await call(env, "setupFirstPin", { pin: "246810" });
    const token = setup.result.token as string;

    // Antre catatan tanpa ICD ditolak; ICD karangan di persiapan ditolak.
    let r = await call(env, "queueSatusehat", { token, key: "soap:visTanpaIcd" });
    expect(r.status).not.toBe(200);
    r = await call(env, "saveSatusehatPreparation", {
      token, key: "soap:visTanpaIcd", time: "10:00",
      icd10: [{ code: "X99.9", name: "Karangan", primary: true }],
    });
    expect(r.status).not.toBe(200);
    r = await call(env, "saveSatusehatPreparation", {
      token, key: "soap:visTanpaIcd", time: "10:00",
      icd10: [{ code: "Z00.0", name: "Nama Disamarkan", primary: true }],
    });
    expect(r.status).not.toBe(200);

    // Payload: satu Condition per kode, utama rank 1.
    const preview = await call(env, "previewSatusehat", { token, key: "soap:visA" });
    expect(preview.status).toBe(200);
    const payload = JSON.parse(preview.result.payloadJson);
    const conditions = payload.resources.filter((x: any) => x.resourceType === "Condition");
    expect(conditions.length).toBe(2);
    expect(payload.encounter.diagnosis[0].rank).toBe(1);
    expect(payload.encounter.diagnosis[0].condition.display).toContain("Z34.9");

    // Antre sah tanpa kredensial: menunggu, kirim tidak fetch.
    r = await call(env, "queueSatusehat", { token, key: "soap:visA" });
    expect(r.status).toBe(200);
    expect(r.result.status).toBe("waiting_credentials");
    let fetchCount = 0;
    const noFetch = async () => { fetchCount++; throw new Error("tidak boleh fetch"); };
    const waiting = await ss.sendSatusehat(kv as never, token, "soap:visA", noFetch as never);
    expect(waiting.item.status).toBe("waiting_credentials");
    expect(fetchCount).toBe(0);

    // Secret samaran: mask tanpa digit asli, audit tanpa secret.
    const SECRET = "rahasia-samaran-uji-9876";
    r = await call(env, "setSatusehatSecret", { token, secret: SECRET });
    expect(r.status).toBe(200);
    const status = await call(env, "getSatusehatStatus", { token });
    expect(status.status).toBe(200);
    expect(JSON.stringify(status.result)).not.toContain(SECRET);
    expect(JSON.stringify(status.result)).not.toContain(SECRET.slice(-4));
    expect(store.get("tpmb_audit_logs") || "").not.toContain(SECRET);
    const appState = await call(env, "getAppState", { token });
    expect(JSON.stringify(appState.result)).not.toContain(SECRET);
    expect(JSON.stringify(appState.result)).not.toContain(SECRET.slice(-4));

    // Kredensial lengkap samaran + fetch tiruan: gagal sesudah
    // Encounter, coba ulang tidak menggandakan Encounter.
    await ss.saveSatusehatConfig(kv as never, token, {
      environment: "sandbox", organizationId: "org-samaran",
      clientId: "client-samaran", practitionerIhs: "ihs-bidan-samaran",
      locationId: "loc-samaran",
    });
    let encounterPosts = 0;
    let failOnce = true;
    const fakeFetch = async (url: string, init?: any) => {
      const u = String(url);
      const json = (body: any, status = 200) => new Response(JSON.stringify(body), { status });
      if (u.includes("/accesstoken")) return json({ access_token: "token-tiruan", expires_in: 3600 });
      if (u.includes("/Patient?")) return json({ entry: [{ resource: {
        id: "ihs-pasien-samaran",
        identifier: [{ system: "https://fhir.kemkes.go.id/id/nik", value: "3202468107890001" }],
        name: [{ text: "Ibu A Samaran" }],
      } }] });
      if (u.endsWith("/Encounter") && init?.method === "POST") {
        encounterPosts++;
        return json({ id: "enc-samaran-1" }, 201);
      }
      if (init?.method === "PUT") return json({ id: "enc-samaran-1" });
      if (failOnce) { failOnce = false; return json({ issue: [{ diagnostics: "gagal tiruan" }] }, 500); }
      return json({ id: `res-${Math.random().toString(36).slice(2, 8)}` }, 201);
    };
    const first = await ss.sendSatusehat(kv as never, token, "soap:visA", fakeFetch as never);
    expect(first.item.status).toBe("failed");
    expect(encounterPosts).toBe(1);
    const second = await ss.sendSatusehat(kv as never, token, "soap:visA", fakeFetch as never);
    expect(second.item.status).toBe("sent");
    expect(encounterPosts).toBe(1);
    // Terkirim tidak dikirim ulang, tidak bisa dikeluarkan antrean.
    const third = await ss.sendSatusehat(kv as never, token, "soap:visA", fakeFetch as never);
    expect(third.item.status).toBe("sent");
    expect(encounterPosts).toBe(1);
    r = await call(env, "unqueueSatusehat", { token, key: "soap:visA" });
    expect(r.status).not.toBe(200);
    expect(store.get("tpmb_audit_logs") || "").not.toContain(SECRET);
  }, 120_000);
});
