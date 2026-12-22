// 100x property-checker Lab PMB 8 tes + USG + IVA/SADANIS
// (21 Des 2026, lanjutan kasir+stok, antrean+jadwal,
// persalinan+nifas, KB, ANC, imunisasi+stunting).
// Jalankan: bun test test/property-lab-usg-iva.test.ts
// Invarian atas logika server ASLI (saveAppState, D1 tiruan, data
// samaran), catatan baru/berubah saja; warisan lama tak berubah
// tidak dikunci:
//   lab: pasien nyata, tanggal sah tidak masa depan/sebelum
//   lahir, tes dari 8 daftar layar (bentuk penuh, cepat Laporan,
//   gabungan ANC), hasil pilihan layar atau angka masuk akal
//   (Hb 2-25, GDS 10-1500), penanda Normal/Abnormal sama aturan
//   deteksi otomatis layar, tidak dobel pasien+tes+tanggal.
//   Layar lab tidak terhubung stok reagen: stok tidak berubah.
//   usg: pasien nyata, tanggal sah, pilihan layar jumlah janin/
//   presentasi/plasenta, UK tertulis minggu+hari 3-45, HPL USG
//   cocok UK+tanggal (toleransi 21 hari), biometri mm masuk akal
//   dan cocok UK (pita longgar), EFW cocok Hadlock layar
//   (toleransi manual alat lain), DJJ 50-240, SDP masuk akal,
//   kesimpulan wajib, tidak dobel persis.
//   iva: pasien nyata, tanggal sah, pilihan layar, tindakan dan
//   krioterapi cocok hasil (positif/curiga tidak pulang edukasi
//   saja, negatif tidak dikrioterapi), lesi wajib bila positif,
//   tidak dobel pasien+tanggal+hasil.
//   sadanis: pasien nyata, tanggal sah, hasil pilihan layar,
//   edukasi SADARI boolean, tidak normal wajib temuan dan
//   tindak lanjut khusus (bukan kontrol rutin), tidak dobel.
// 5.000 kasus acak berbenih tetap: sah wajib diterima, rusak
// wajib ditolak tanpa mengubah isi tersimpan.
import { describe, expect, test } from "bun:test";
import worker from "../src/worker";

const TODAY = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Makassar" }).format(new Date());
const addDays = (iso: string, days: number) => {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
};
const LAB: Record<string, { name: string; unit: string; options?: string[] }> = {
  hb: { name: "Hemoglobin (Hb)", unit: "g/dL" },
  goldar: { name: "Golongan Darah", unit: "", options: ["A (+)", "A (-)", "B (+)", "B (-)", "AB (+)", "AB (-)", "O (+)", "O (-)"] },
  protein_urine: { name: "Protein Urine", unit: "", options: ["Negatif", "+1 (Positif 1)", "+2 (Positif 2)", "+3 (Positif 3)", "+4 (Positif 4)"] },
  gds: { name: "Gula Darah Sewaktu (GDS)", unit: "mg/dL" },
  hbsag: { name: "HBsAg", unit: "", options: ["Non-Reaktif", "Reaktif"] },
  sifilis: { name: "Sifilis", unit: "", options: ["Non-Reaktif", "Reaktif"] },
  hiv: { name: "HIV", unit: "", options: ["Non-Reaktif", "Reaktif"] },
  plano: { name: "Tes Kehamilan (Plano)", unit: "", options: ["Negatif", "Positif"] },
};
const flagOf = (id: string, result: string) => {
  const v = parseFloat(result);
  const ab = id === "hb" ? v < 11 : id === "gds" ? v >= 140
    : id === "protein_urine" ? result !== "Negatif"
    : ["hbsag", "sifilis", "hiv"].includes(id) ? result === "Reaktif" : false;
  return ab ? "Abnormal / Perlu Perhatian" : "Normal";
};
const hadlock = (bpd: number, ac: number, fl: number) => Math.round(Math.pow(10,
  1.335 - 0.0034 * (ac / 10) * (fl / 10) + 0.0316 * (bpd / 10)
  + 0.0457 * (ac / 10) + 0.1623 * (fl / 10)));
function labRec(over: any = {}): any {
  return {
    id: "labX", patientId: "ibuA", date: "2026-12-01", examiner: "Bidan Samaran",
    testId: "hb", testName: "Hemoglobin (Hb)", result: "11.8", unit: "g/dL",
    refValue: ">= 11.0 g/dL (Ibu hamil) / 12.0–16.0 g/dL", flag: "Normal", notes: "",
    ...over,
  };
}
function usgRec(over: any = {}): any {
  const bpd = 66, ac = 213, fl = 45;
  return {
    id: "usgX", patientId: "ibuA", date: "2026-12-01", examiner: "Bidan Samaran",
    fetusCount: "Tunggal Hidup", presentation: "Kepala",
    bpd: String(bpd), hc: "244", ac: String(ac), fl: String(fl),
    efw: String(hadlock(bpd, ac, fl)), gaUsg: "28 minggu 0 hari",
    eddUsg: addDays("2026-12-01", 280 - 196), placenta: "Fundus",
    sdp: "4.5 cm (Cukup)", djj: "144", conclusion: "Janin tunggal hidup sesuai UK.",
    ...over,
  };
}
function ivaRec(over: any = {}): any {
  return {
    id: "ivaX", patientId: "ibuA", date: "2026-12-01", ssk: "Ya (Tampak Jelas)",
    result: "Negatif", lesion: "", cryoEligibility: "Tidak Perlu (Negatif)",
    action: "Edukasi & Kontrol Ulang 1-5 Tahun", notes: "", ...over,
  };
}
function sadRec(over: any = {}): any {
  return {
    id: "sadX", patientId: "ibuA", date: "2026-12-01",
    result: "Normal (Tidak ada kelainan)", finding: "Simetris, tidak teraba massa.",
    sadariEducated: true, plan: "Kontrol rutin & SADARI bulanan", ...over,
  };
}
function baseState(): any {
  return {
    settings: {
      practiceName: "TPMB Samaran", bidanName: "Bidan Samaran",
      schedule: "Senin - Sabtu, 08:00 - 20:00", tariffs: [], satusehat: {}, vaccines: [],
    },
    queueDisplay: { currentCall: null, history: [] },
    counters: { noRM: 1000, invoice: 0, queueByDate: {} },
    patients: [
      { id: "ibuA", name: "Ibu A Samaran", noRM: "RM-2026-0001", phone: "081200000001", sex: "P", dob: "2000-01-01" },
      { id: "ibuB", name: "Ibu B Samaran", noRM: "RM-2026-0002", phone: "081200000002", sex: "P", dob: "1998-05-05" },
    ],
    queues: [], invoices: [], deliveries: [], nifasRecords: [], kbRecords: [],
    ancRecords: [], immunizations: [], coldChainLogs: [], kipiRecords: [],
    stuntingRecords: [], kpspRecords: [],
    labRecords: [labRec({ id: "labLama", patientId: "hantu", date: "2025-02-30", testId: "karangan", testName: "Tes Ajaib", result: "Bagus", flag: "Normal" })],
    usgRecords: [usgRec({ id: "usgLama", patientId: "hantu", date: "2025-02-30", gaUsg: "ngawur", conclusion: "" })],
    ivaRecords: [ivaRec({ id: "ivaLama", patientId: "hantu", date: "2025-02-30", result: "Curiga Kanker" })],
    sadanisRecords: [sadRec({ id: "sadLama", patientId: "hantu", date: "2025-02-30", result: "Benjolan / Massa", finding: "" })],
    pharmacyBatches: [
      { id: "batch1", name: "Strip Hb", category: "Alat", batchNumber: "HB-1", expiryDate: "2027-06-01", qty: 10, unit: "strip", price: 0 },
    ],
    stockMovements: [], stockOpnameLogs: [],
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
  return { env: { DB } as never, store };
}
let ipSeq = 0;
async function call(env: never, action: string, args: Record<string, unknown> = {}) {
  const res = await worker.fetch(new Request("https://uji.local/actions", {
    method: "POST",
    headers: { "content-type": "application/json", origin: "https://uji.local", "cf-connecting-ip": `10.16.${Math.floor(++ipSeq / 250) % 250}.${ipSeq % 250}` },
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
const LEGACY = new Set(["labLama", "usgLama", "ivaLama", "sadLama"]);
function checkInvariants(st: any, label: string) {
  const patients = new Set(st.patients.map((p: any) => p.id));
  const labSeen = new Set<string>();
  for (const r of st.labRecords) {
    if (LEGACY.has(r.id)) continue;
    if (!patients.has(r.patientId)) throw new Error(`${label}: lab pasien hantu ${r.id}`);
    if (!(r.date <= TODAY)) throw new Error(`${label}: lab masa depan ${r.id}`);
    const k = `${r.patientId}|${r.date}|${r.testId || r.testName}`;
    if (labSeen.has(k)) throw new Error(`${label}: lab dobel ${k}`);
    labSeen.add(k);
    if (r.testId && LAB[r.testId]) {
      if (r.flag !== flagOf(r.testId, r.result)) throw new Error(`${label}: lab penanda ${r.id}`);
    }
  }
  for (const r of st.usgRecords) {
    if (LEGACY.has(r.id)) continue;
    if (!patients.has(r.patientId)) throw new Error(`${label}: USG pasien hantu`);
    if (!r.conclusion) throw new Error(`${label}: USG tanpa kesimpulan`);
    const bpd = parseFloat(r.bpd), ac = parseFloat(r.ac), fl = parseFloat(r.fl), efw = parseFloat(r.efw);
    if (bpd && ac && fl && efw) {
      const h = hadlock(bpd, ac, fl);
      if (efw / h < 0.75 || efw / h > 1.33) throw new Error(`${label}: EFW meleset ${r.id}`);
    }
  }
  for (const r of st.ivaRecords) {
    if (LEGACY.has(r.id)) continue;
    if (r.result === "Curiga Kanker" && r.action !== "Rujuk ke FKRTL / Dokter SpOG")
      throw new Error(`${label}: IVA curiga tidak dirujuk`);
    if (r.result === "Positif" && r.action === "Edukasi & Kontrol Ulang 1-5 Tahun")
      throw new Error(`${label}: IVA positif pulang edukasi`);
  }
  for (const r of st.sadanisRecords) {
    if (LEGACY.has(r.id)) continue;
    if (!r.result.startsWith("Normal") && !r.finding) throw new Error(`${label}: SADANIS abnormal tanpa temuan`);
  }
  if (st.pharmacyBatches[0].qty !== 10 || st.stockMovements.length !== 0)
    throw new Error(`${label}: stok berubah oleh lab/USG/IVA`);
}

describe("100x property lab + USG + IVA/SADANIS, 5000 kasus acak", () => {
  test("invarian pegang, rusak ditolak utuh, warisan tidak mengunci", async () => {
    const { env, store } = fakeEnv(baseState());
    const setup = await call(env, "setupFirstPin", { pin: "246810" });
    expect(setup.status).toBe(200);
    const token = setup.result.token as string;
    const rnd = mulberry32(20261227);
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
    const usedLab = new Set<string>();
    const labSah = (date: string) => {
      for (let t = 0; t < 30; t++) {
        const id = pick(Object.keys(LAB));
        const pat = pick(["ibuA", "ibuB"]);
        const k = `${pat}|${date}|${id}`;
        if (usedLab.has(k)) continue;
        usedLab.add(k);
        const test = LAB[id]!;
        const result = test.options ? pick(test.options)
          : id === "hb" ? (8 + rnd() * 7).toFixed(1) : String(int(70, 220));
        return labRec({
          id: `lab${++seq}`, patientId: pat, date, testId: id,
          testName: test.name, result, unit: test.unit, refValue: "", flag: flagOf(id, result),
        });
      }
      return null;
    };

    // Warisan lama: edit catatan saja tetap jalan.
    await pastiTerima("edit notes lab warisan", (s) => {
      s.labRecords.find((r: any) => r.id === "labLama").notes = "koreksi";
      s.ivaRecords.find((r: any) => r.id === "ivaLama").notes = "koreksi";
    });

    // --- Lab rusak ---
    await pastiTolak("lab pasien hantu", (s) => s.labRecords.unshift(labRec({ id: "labP1", patientId: "hantu" })));
    await pastiTolak("lab masa depan", (s) => s.labRecords.unshift(labRec({ id: "labP2", date: addDays(TODAY, 1) })));
    await pastiTolak("lab tanggal rusak", (s) => s.labRecords.unshift(labRec({ id: "labP3", date: "2026-02-30" })));
    await pastiTolak("lab sebelum lahir", (s) => s.labRecords.unshift(labRec({ id: "labP4", date: "1999-12-31" })));
    await pastiTolak("tes karangan", (s) => s.labRecords.unshift(labRec({ id: "labP5", testId: "ajaib", testName: "Tes Ajaib" })));
    await pastiTolak("nama tes tidak cocok id", (s) => s.labRecords.unshift(labRec({ id: "labP6", testName: "HIV" })));
    await pastiTolak("Hb negatif", (s) => s.labRecords.unshift(labRec({ id: "labP7", result: "-99", flag: "Abnormal / Perlu Perhatian" })));
    await pastiTolak("Hb bukan angka", (s) => s.labRecords.unshift(labRec({ id: "labP8", result: "bagus" })));
    await pastiTolak("Hb rendah disamarkan Normal", (s) => s.labRecords.unshift(labRec({ id: "labP9", result: "9.5", flag: "Normal" })));
    await pastiTolak("HIV reaktif disamarkan Normal", (s) => s.labRecords.unshift(labRec({
      id: "labP10", testId: "hiv", testName: "HIV", result: "Reaktif", unit: "", flag: "Normal",
    })));
    await pastiTolak("hasil pilihan karangan", (s) => s.labRecords.unshift(labRec({
      id: "labP11", testId: "hiv", testName: "HIV", result: "Mungkin", unit: "", flag: "Normal",
    })));
    await pastiTolak("satuan karangan", (s) => s.labRecords.unshift(labRec({ id: "labP12", unit: "kg" })));
    await pastiTolak("lab cepat HIV reaktif Normal", (s) => s.labRecords.unshift({
      id: "labP13", patientId: "ibuA", date: "2026-12-02", testName: "HIV", result: "Reaktif", flag: "Normal",
    }));
    await pastiTolak("lab ANC ringkasan tidak cocok", (s) => s.labRecords.unshift({
      id: "labP14", patientId: "ibuA", date: "2026-12-02", testName: "Lab ANC (Hb & Protein Urine)",
      hb: "10.0", proteinUrine: "+2", result: "Hb: 12.0 g/dL, Protein Urine: -",
    }));
    await pastiTolak("lab ANC kosong", (s) => s.labRecords.unshift({
      id: "labP15", patientId: "ibuA", date: "2026-12-02", testName: "Lab ANC (Hb & Protein Urine)",
      hb: "", proteinUrine: "-", result: "Hb: - g/dL, Protein Urine: -",
    }));
    // Batas persis + bentuk sah lain.
    await pastiTerima("Hb tepat 11 Normal", (s) => s.labRecords.unshift(labRec({ id: "labB1", date: "2026-11-01", result: "11.0", flag: "Normal" })));
    usedLab.add("ibuA|2026-11-01|hb");
    await pastiTerima("Hb 10.9 Abnormal", (s) => s.labRecords.unshift(labRec({ id: "labB2", date: "2026-11-02", result: "10.9", flag: "Abnormal / Perlu Perhatian" })));
    usedLab.add("ibuA|2026-11-02|hb");
    await pastiTerima("GDS tepat 140 Abnormal", (s) => s.labRecords.unshift(labRec({
      id: "labB3", date: "2026-11-03", testId: "gds", testName: "Gula Darah Sewaktu (GDS)",
      result: "140", unit: "mg/dL", flag: "Abnormal / Perlu Perhatian",
    })));
    usedLab.add("ibuA|2026-11-03|gds");
    await pastiTerima("lab cepat HIV reaktif Abnormal", (s) => s.labRecords.unshift({
      id: "labB4", patientId: "ibuA", date: "2026-11-04", testName: "HIV", result: "Reaktif", flag: "Abnormal / Perlu Perhatian",
    }));
    usedLab.add("ibuA|2026-11-04|hiv");
    await pastiTerima("lab ANC gabungan sah", (s) => s.labRecords.unshift({
      id: "labB5", patientId: "ibuA", date: "2026-11-05", testName: "Lab ANC (Hb & Protein Urine)",
      hb: "10.5", proteinUrine: "+1", flag: "Abnormal / Perlu Perhatian", result: "Hb: 10.5 g/dL, Protein Urine: +1",
    }));
    await pastiTolak("lab dobel pasien tes tanggal", (s) => s.labRecords.unshift(labRec({ id: "labB6", date: "2026-11-01", result: "12.0" })));
    await pastiTolak("lab cepat dobel pasien tes tanggal", (s) => s.labRecords.unshift({
      id: "labB6b", patientId: "ibuA", date: "2026-11-04", testName: "HIV", result: "Non-Reaktif", flag: "Normal",
    }));
    await pastiTolak("lab ANC gabungan dobel", (s) => s.labRecords.unshift({
      id: "labB6c", patientId: "ibuA", date: "2026-11-05", testName: "Lab ANC (Hb & Protein Urine)",
      hb: "11.0", proteinUrine: "-", flag: "Normal", result: "Hb: 11.0 g/dL, Protein Urine: -",
    }));
    await pastiTolak("Hb lab ANC lewat 25", (s) => s.labRecords.unshift({
      id: "labB6d", patientId: "ibuA", date: "2026-11-07", testName: "Lab ANC (Hb & Protein Urine)",
      hb: "25.5", proteinUrine: "-", result: "Hb: 25.5 g/dL, Protein Urine: -",
    }));
    await pastiTerima("lab tes sama tanggal beda", (s) => s.labRecords.unshift(labRec({ id: "labB7", date: "2026-11-06", result: "12.0" })));
    usedLab.add("ibuA|2026-11-06|hb");
    // Sapu 8 tes semua pilihan.
    for (const [id, t] of Object.entries(LAB)) {
      const results = t.options ?? (id === "hb" ? ["9.0", "11.0", "14.0"] : ["100", "140", "300"]);
      for (const [i, result] of results.entries()) {
        const date = addDays("2026-01-01", seq % 300);
        const k = `ibuB|${date}|${id}`;
        if (usedLab.has(k)) continue;
        usedLab.add(k);
        await pastiTerima(`sapu ${id} ${result}`, (s) => s.labRecords.unshift(labRec({
          id: `labS${++seq}`, patientId: "ibuB", date, testId: id, testName: t.name,
          result, unit: t.unit, refValue: "", flag: flagOf(id, result),
        })));
        void i;
      }
    }

    // --- USG rusak ---
    await pastiTolak("USG pasien hantu", (s) => s.usgRecords.unshift(usgRec({ id: "usgP1", patientId: "hantu" })));
    await pastiTolak("USG masa depan", (s) => s.usgRecords.unshift(usgRec({ id: "usgP2", date: addDays(TODAY, 1), eddUsg: "" })));
    await pastiTolak("janin karangan", (s) => s.usgRecords.unshift(usgRec({ id: "usgP3", fetusCount: "Kembar Lima" })));
    await pastiTolak("presentasi karangan", (s) => s.usgRecords.unshift(usgRec({ id: "usgP4", presentation: "Terbalik" })));
    await pastiTolak("plasenta karangan", (s) => s.usgRecords.unshift(usgRec({ id: "usgP5", placenta: "Di Bulan" })));
    await pastiTolak("UK ngawur", (s) => s.usgRecords.unshift(usgRec({ id: "usgP6", gaUsg: "tiga bulan" })));
    await pastiTolak("UK 60 minggu", (s) => s.usgRecords.unshift(usgRec({ id: "usgP7", gaUsg: "60 minggu 0 hari", eddUsg: "" })));
    await pastiTolak("UK hari 9", (s) => s.usgRecords.unshift(usgRec({ id: "usgP8", gaUsg: "28 minggu 9 hari" })));
    await pastiTolak("HPL USG meleset jauh", (s) => s.usgRecords.unshift(usgRec({ id: "usgP9", eddUsg: "2027-06-01" })));
    await pastiTolak("BPD mustahil", (s) => s.usgRecords.unshift(usgRec({ id: "usgP10", bpd: "999" })));
    await pastiTolak("BPD tidak cocok UK", (s) => s.usgRecords.unshift(usgRec({ id: "usgP11", bpd: "30", efw: "" })));
    await pastiTolak("EFW meleset Hadlock", (s) => s.usgRecords.unshift(usgRec({ id: "usgP12", efw: "3000" })));
    await pastiTolak("EFW mustahil", (s) => s.usgRecords.unshift(usgRec({ id: "usgP13", efw: "50", bpd: "", ac: "", fl: "" })));
    await pastiTolak("DJJ mustahil", (s) => s.usgRecords.unshift(usgRec({ id: "usgP14", djj: "999" })));
    await pastiTolak("SDP mustahil", (s) => s.usgRecords.unshift(usgRec({ id: "usgP15", sdp: "99 cm" })));
    await pastiTolak("kesimpulan kosong", (s) => s.usgRecords.unshift(usgRec({ id: "usgP16", conclusion: "  " })));
    await pastiTerima("USG sah persis", (s) => s.usgRecords.unshift(usgRec({ id: "usgB1" })));
    await pastiTolak("USG dobel persis", (s) => s.usgRecords.unshift(usgRec({ id: "usgB2" })));
    await pastiTerima("USG awal tanpa biometri", (s) => s.usgRecords.unshift(usgRec({
      id: "usgB3", date: "2026-10-01", fetusCount: "Intrauterine (Awal Kehamilan)",
      presentation: "Belum Terbentuk / Variabel", bpd: "", hc: "", ac: "", fl: "", efw: "",
      gaUsg: "8 minggu 2 hari", eddUsg: addDays("2026-10-01", 280 - 58), djj: "", sdp: "",
    })));
    await pastiTolak("edit tanggal USG saja ke masa depan", (s) => {
      s.usgRecords.find((r: any) => r.id === "usgB1").date = addDays(TODAY, 5);
    });
    await pastiTolak("edit jumlah janin USG saja karangan", (s) => {
      s.usgRecords.find((r: any) => r.id === "usgB1").fetusCount = "Kembar Lima";
    });
    await pastiTerima("USG EFW tanpa FL", (s) => s.usgRecords.unshift(usgRec({
      id: "usgB3b", date: "2026-11-10", eddUsg: addDays("2026-11-10", 280 - 196), fl: "",
    })));
    await pastiTerima("EFW manual beda wajar", (s) => s.usgRecords.unshift(usgRec({
      id: "usgB4", date: "2026-11-15", eddUsg: addDays("2026-11-15", 280 - 196),
      efw: String(Math.round(hadlock(66, 213, 45) * 1.2)),
    })));

    // --- IVA rusak ---
    await pastiTolak("IVA pasien hantu", (s) => s.ivaRecords.unshift(ivaRec({ id: "ivaP1", patientId: "hantu" })));
    await pastiTolak("IVA masa depan", (s) => s.ivaRecords.unshift(ivaRec({ id: "ivaP2", date: addDays(TODAY, 1) })));
    await pastiTolak("hasil IVA karangan", (s) => s.ivaRecords.unshift(ivaRec({ id: "ivaP3", result: "Mungkin" })));
    await pastiTolak("IVA positif pulang edukasi", (s) => s.ivaRecords.unshift(ivaRec({
      id: "ivaP4", result: "Positif", lesion: "Kuadran 12-3", cryoEligibility: "Layak Krioterapi",
    })));
    await pastiTolak("IVA positif tanpa lesi", (s) => s.ivaRecords.unshift(ivaRec({
      id: "ivaP5", result: "Positif", cryoEligibility: "Layak Krioterapi", action: "Dilakukan Krioterapi",
    })));
    await pastiTolak("IVA curiga tidak dirujuk", (s) => s.ivaRecords.unshift(ivaRec({
      id: "ivaP6", result: "Curiga Kanker", cryoEligibility: "Tidak Layak (Lesi >75% / Masuk Kanalis)",
      action: "Dilakukan Krioterapi",
    })));
    await pastiTolak("IVA negatif dikrioterapi", (s) => s.ivaRecords.unshift(ivaRec({
      id: "ivaP7", cryoEligibility: "Layak Krioterapi", action: "Dilakukan Krioterapi",
    })));
    await pastiTolak("IVA radang pulang edukasi", (s) => s.ivaRecords.unshift(ivaRec({
      id: "ivaP8", result: "Radang / Servisitis",
    })));
    await pastiTerima("IVA positif layak krioterapi", (s) => s.ivaRecords.unshift(ivaRec({
      id: "ivaB1", result: "Positif", lesion: "Kuadran 12-3, luas <75%",
      cryoEligibility: "Layak Krioterapi", action: "Dilakukan Krioterapi",
    })));
    await pastiTolak("IVA dobel pasien tanggal hasil", (s) => s.ivaRecords.unshift(ivaRec({
      id: "ivaB2", result: "Positif", lesion: "Lain", cryoEligibility: "Layak Krioterapi",
      action: "Rujuk ke FKRTL / Dokter SpOG",
    })));
    await pastiTerima("IVA curiga dirujuk", (s) => s.ivaRecords.unshift(ivaRec({
      id: "ivaB3", date: "2026-11-01", result: "Curiga Kanker",
      cryoEligibility: "Tidak Layak (Lesi >75% / Masuk Kanalis)",
      action: "Rujuk ke FKRTL / Dokter SpOG",
    })));

    // --- SADANIS rusak ---
    await pastiTolak("SADANIS pasien hantu", (s) => s.sadanisRecords.unshift(sadRec({ id: "sadP1", patientId: "hantu" })));
    await pastiTolak("hasil SADANIS karangan", (s) => s.sadanisRecords.unshift(sadRec({ id: "sadP2", result: "Agak Normal" })));
    await pastiTolak("SADARI bukan boolean", (s) => s.sadanisRecords.unshift(sadRec({ id: "sadP3", sadariEducated: "ya" })));
    await pastiTolak("benjolan tanpa temuan", (s) => s.sadanisRecords.unshift(sadRec({
      id: "sadP4", result: "Benjolan / Massa", finding: "", plan: "Rujuk dokter",
    })));
    await pastiTolak("benjolan rencana rutin", (s) => s.sadanisRecords.unshift(sadRec({
      id: "sadP5", result: "Benjolan / Massa", finding: "Kanan atas 2 cm keras",
    })));
    await pastiTerima("benjolan dirujuk", (s) => s.sadanisRecords.unshift(sadRec({
      id: "sadB1", result: "Benjolan / Massa", finding: "Kanan atas 2 cm keras",
      plan: "Rujuk ke dokter untuk USG payudara",
    })));
    await pastiTolak("SADANIS dobel", (s) => s.sadanisRecords.unshift(sadRec({
      id: "sadB2", result: "Benjolan / Massa", finding: "Lain", plan: "Rujuk dokter",
    })));

    await pastiTolak("edit SSK IVA saja karangan", (s) => {
      s.ivaRecords.find((r: any) => r.id === "ivaB1").ssk = "Mungkin";
    });
    await pastiTolak("edit tanggal SADANIS saja ke masa depan", (s) => {
      s.sadanisRecords.find((r: any) => r.id === "sadB1").date = addDays(TODAY, 5);
    });
    await pastiTolak("edit hasil SADANIS saja karangan", (s) => {
      s.sadanisRecords.find((r: any) => r.id === "sadB1").result = "Agak Normal";
    });

    // --- Acak 5.000 ---
    const cases = Number(process.env.PROPERTY_CASES ?? 5000);
    const ivaSah = (date: string) => {
      const result = pick(["Negatif", "Positif", "Radang / Servisitis", "Curiga Kanker"]);
      const base = { id: `iva${++seq}`, patientId: pick(["ibuA", "ibuB"]), date, result };
      if (result === "Negatif") return ivaRec(base);
      if (result === "Positif") return ivaRec({ ...base, lesion: "Kuadran 3-6",
        cryoEligibility: "Layak Krioterapi", action: pick(["Dilakukan Krioterapi", "Rujuk ke FKRTL / Dokter SpOG"]) });
      if (result === "Radang / Servisitis") return ivaRec({ ...base, action: "Terapi Radang / Antibiotik" });
      return ivaRec({ ...base, cryoEligibility: "Tidak Layak (Lesi >75% / Masuk Kanalis)", action: "Rujuk ke FKRTL / Dokter SpOG" });
    };
    const sadSah = (date: string) => {
      const result = pick(["Normal (Tidak ada kelainan)", "Benjolan / Massa", "Nyeri Tekan / Mastitis",
        "Perubahan Kulit / Retraksi Puting", "Cairan / Sekret Puting"]);
      return sadRec({ id: `sad${++seq}`, patientId: pick(["ibuA", "ibuB"]), date, result,
        finding: "Temuan samaran", sadariEducated: rnd() < 0.5,
        plan: result.startsWith("Normal") ? "Kontrol rutin & SADARI bulanan" : "Rujuk dokter, kontrol 1 minggu" });
    };
    const usgSah = (date: string) => {
      const ga = int(14, 40), hari = int(0, 6);
      const jit = (x: number) => Math.round(x * (0.92 + rnd() * 0.16));
      const bpd = jit(2.35 * ga), hc = jit(8.7 * ga), ac = jit(7.6 * ga), fl = jit(1.6 * ga);
      return usgRec({
        id: `usg${++seq}`, patientId: pick(["ibuA", "ibuB"]), date,
        fetusCount: pick(["Tunggal Hidup", "Kembar (Gemelli)"]),
        presentation: pick(["Kepala", "Sungsang", "Lintang"]),
        bpd: String(bpd), hc: String(hc), ac: String(ac), fl: String(fl),
        efw: String(Math.round(hadlock(bpd, ac, fl) * (0.95 + rnd() * 0.1))),
        gaUsg: `${ga} minggu ${hari} hari`,
        eddUsg: addDays(date, 280 - (ga * 7 + hari) + int(-7, 7)),
        placenta: pick(["Fundus", "Corpus Anterior", "Corpus Posterior", "Lateral"]),
        sdp: `${(2 + rnd() * 5).toFixed(1)} cm (Cukup)`, djj: String(int(120, 160)),
      });
    };
    const corrupt = (rec: any, kind: string) => {
      const c = { ...rec };
      const mode = int(0, 5);
      if (kind === "lab") {
        if (mode === 0) c.patientId = "hantu";
        else if (mode === 1) c.date = addDays(TODAY, int(1, 60));
        else if (mode === 2) c.flag = c.flag === "Normal" ? "Abnormal / Perlu Perhatian" : "Normal";
        else if (mode === 3) { c.testId = "ajaib"; c.testName = "Tes Ajaib"; }
        else if (mode === 4) c.result = c.testId === "hb" || c.testId === "gds" ? "-5" : "Mungkin";
        else c.date = "2026-02-30";
      } else if (kind === "usg") {
        if (mode === 0) c.patientId = "hantu";
        else if (mode === 1) c.gaUsg = "60 minggu 0 hari";
        else if (mode === 2) c.efw = String(Number(c.efw) * 3);
        else if (mode === 3) c.conclusion = "";
        else if (mode === 4) c.djj = "999";
        else c.eddUsg = addDays(c.date, 400);
      } else if (kind === "iva") {
        if (mode === 0) c.patientId = "hantu";
        else if (mode === 1) { c.result = "Curiga Kanker"; c.action = "Edukasi & Kontrol Ulang 1-5 Tahun"; }
        else if (mode === 2) c.result = "Mungkin";
        else if (mode === 3) c.date = addDays(TODAY, 30);
        else if (mode === 4) { c.result = "Negatif"; c.cryoEligibility = "Layak Krioterapi"; c.action = "Dilakukan Krioterapi"; }
        else c.ssk = "Mungkin";
      } else {
        if (mode === 0) c.patientId = "hantu";
        else if (mode === 1) { c.result = "Benjolan / Massa"; c.finding = ""; c.plan = "Rujuk dokter"; }
        else if (mode === 2) c.result = "Agak Normal";
        else if (mode === 3) c.sadariEducated = "ya";
        else if (mode === 4) { c.result = "Benjolan / Massa"; c.finding = "Ada"; c.plan = "Kontrol rutin & SADARI bulanan"; }
        else c.date = "2026-02-30";
      }
      return c;
    };
    const usedIva = new Set(st.ivaRecords.map((r: any) => `${r.patientId}|${r.date}|${r.result}`));
    const usedSad = new Set(st.sadanisRecords.map((r: any) => `${r.patientId}|${r.date}|${r.result}`));
    const usedUsg = new Set(st.usgRecords.map((r: any) => `${r.patientId}|${r.date}|${r.gaUsg.toLowerCase()}|${r.efw}`));
    for (let i = 0; i < cases; i++) {
      const kind = pick(["lab", "usg", "iva", "sadanis"]);
      const date = addDays("2024-01-01", int(0, 1000));
      if (date > TODAY) continue;
      let rec: any = kind === "lab" ? labSah(date)
        : kind === "usg" ? usgSah(date)
        : kind === "iva" ? ivaSah(date) : sadSah(date);
      if (!rec) continue;
      const keyOf = () => kind === "iva" ? `${rec.patientId}|${rec.date}|${rec.result}`
        : kind === "sadanis" ? `${rec.patientId}|${rec.date}|${rec.result}`
        : kind === "usg" ? `${rec.patientId}|${rec.date}|${rec.gaUsg.toLowerCase()}|${rec.efw}` : "";
      const used = kind === "iva" ? usedIva : kind === "sadanis" ? usedSad : kind === "usg" ? usedUsg : null;
      if (used?.has(keyOf())) continue;
      const rusak = rnd() < 0.5;
      if (rusak) rec = corrupt(rec, kind);
      const listKey = kind === "lab" ? "labRecords" : kind === "usg" ? "usgRecords"
        : kind === "iva" ? "ivaRecords" : "sadanisRecords";
      const r = await save((s) => s[listKey].unshift(rec));
      if (rusak && r.status === 200) throw new Error(`kasus acak rusak diterima: ${kind} ${JSON.stringify(rec)}`);
      if (!rusak && r.status !== 200) throw new Error(`kasus acak sah ditolak: ${kind} ${r.error} ${JSON.stringify(rec)}`);
      if (!rusak) used?.add(keyOf());
    }
    console.log(`property lab-usg-iva: terima ${accepted}, tolak ${rejected}`);
    expect(accepted).toBeGreaterThan(0);
    expect(rejected).toBeGreaterThan(0);
  }, 600_000);
});
