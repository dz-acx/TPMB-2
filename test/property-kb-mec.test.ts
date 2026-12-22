// 100x property-checker KB WHO MEC (21 Des 2026, lanjutan
// kasir+stok, antrean+jadwal, persalinan+nifas).
// Jalankan: bun test test/property-kb-mec.test.ts
// Invarian atas logika server ASLI (saveAppState, D1 tiruan,
// data samaran), catatan baru/berubah saja; warisan lama tak
// berubah tidak dikunci:
//   pasien nyata, metode dari daftar layar, tindakan dari layar,
//   kategori MEC sama hasil hitung ulang jawaban skrining yang
//   tersimpan, MEC 4 pemberian (pasang/suntik/ganti) diblokir,
//   MEC 3 pemberian hanya dengan alasan tertulis, cabut dan
//   penanganan komplikasi tidak pernah diblokir kategori,
//   tanggal sah tidak masa depan, jam sah, TD/BB masuk akal,
//   jadwal kembali tidak sebelum pelayanan dan tidak lewat masa
//   proteksi metode suntik/pil/implan, tidak dobel
//   pasien+tanggal+tindakan+metode, stok farmasi tidak berubah
//   oleh catatan KB (layar KB tidak terhubung farmasi).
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
const METHODS: Record<string, number> = {
  "Suntik 1 Bulan": 28, "Suntik 3 Bulan": 84, "Pil Kombinasi": 28,
  "Pil Progestin": 28, "IUD / AKDR": 365 * 8, "Implan": 365 * 3, "Kondom": 30,
};
const GIVING = ["Pasang Baru", "Suntik Ulang", "Ganti Cara"];
const ACTIONS = [...GIVING, "Cabut", "Penanganan Komplikasi"];
const QUESTIONS = [
  "hipertensi_berat", "hipertensi_sedang", "menyusui_6mgg", "menyusui_6bln",
  "kanker_payudara", "dvt_stroke", "migrain_aura", "perokok_35",
  "perdarahan_abnormal", "pid_infeksi", "hamil_dicurigai",
];
// Hitung ulang mandiri, cermin evaluateWhoMec layar (data-ref.ts).
function evaluate(method: string, ans: Record<string, boolean>): number {
  let cat = 1;
  const set = (c: number) => { if (c > cat) cat = c; };
  if (ans.hamil_dicurigai && method !== "Kondom") set(4);
  if (method === "Pil Kombinasi" || method === "Suntik 1 Bulan") {
    if (ans.menyusui_6mgg) set(4); else if (ans.menyusui_6bln) set(3);
    if (ans.hipertensi_berat) set(4); else if (ans.hipertensi_sedang) set(3);
    if (ans.dvt_stroke) set(4);
    if (ans.migrain_aura) set(4);
    if (ans.perokok_35) set(3);
    if (ans.kanker_payudara) set(4);
  } else if (method === "Suntik 3 Bulan" || method === "Pil Progestin" || method === "Implan") {
    if (ans.kanker_payudara) set(4);
    if (ans.dvt_stroke && method === "Suntik 3 Bulan") set(3);
    if (ans.hipertensi_berat && method === "Suntik 3 Bulan") set(3);
    if (ans.perdarahan_abnormal) set(3);
    if (ans.menyusui_6mgg && method === "Suntik 3 Bulan") set(3);
  } else if (method === "IUD / AKDR") {
    if (ans.pid_infeksi) set(4);
    if (ans.perdarahan_abnormal) set(4);
  }
  return cat;
}
function kb(over: any = {}): any {
  const method = over.method ?? "Suntik 3 Bulan";
  const date = over.date ?? TODAY;
  const ans = over.mecAnswers ?? {};
  return {
    id: "kbX", patientId: "pat1", date, time: "09:00",
    acceptorStatus: "Baru", actionType: "Pasang Baru", method,
    td: "120/80", bb: "55", protectionLabel: "",
    nextVisitDate: addDays(date, METHODS[method] ?? 28),
    mecCategory: evaluate(method, ans), mecReasons: [],
    mecOverrideReason: "", note: "", ...over,
    mecAnswers: ans,
  };
}
function baseState(): any {
  const patients: any[] = [
    { id: "pat1", name: "Siti Samaran", noRM: "RM-2026-0001", phone: "081200000001" },
    { id: "pat2", name: "Dewi Contoh", noRM: "RM-2026-0002", phone: "081200000002" },
  ];
  for (let i = 3; i <= 62; i++) {
    patients.push({ id: `ibu${i}`, name: `Ibu Samaran ${i}`, noRM: `RM-2026-${String(i).padStart(4, "0")}`, phone: `0812000000${String(i).padStart(2, "0")}` });
  }
  return {
    settings: {
      practiceName: "TPMB Samaran", bidanName: "Bidan Samaran",
      schedule: "Senin - Sabtu, 08:00 - 20:00", tariffs: [], satusehat: {},
    },
    queueDisplay: { currentCall: null, history: [] },
    counters: { noRM: 62, invoice: 0, queueByDate: {} },
    patients, queues: [], ancRecords: [], immunizations: [], invoices: [],
    deliveries: [], nifasRecords: [],
    kbRecords: [
      // Warisan lama mustahil, tak berubah: tidak boleh mengunci.
      kb({ id: "kbLama", patientId: "hantu", date: "2025-02-30", method: "Karangan", mecCategory: 4, mecAnswers: { kanker_payudara: true } }),
      kb({ id: "kbLama4", patientId: "pat2", date: "2025-06-01", method: "Pil Kombinasi", mecCategory: 4, mecAnswers: { hipertensi_berat: true }, nextVisitDate: "2025-06-29" }),
    ],
    pharmacyBatches: [{
      id: "batchKb", name: "Suntik KB 3 Bulan", batchNumber: "B1",
      expiryDate: "2028-01-01", qty: 10, unit: "vial",
    }],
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
    headers: { "content-type": "application/json", origin: "https://uji.local", "cf-connecting-ip": `10.12.${Math.floor(++ipSeq / 250) % 250}.${ipSeq % 250}` },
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
const LEGACY = new Set(["kbLama", "kbLama4"]);
function checkInvariants(st: any, label: string) {
  const patientIds = new Set(st.patients.map((p: any) => p.id));
  const seen = new Set<string>();
  for (const r of st.kbRecords) {
    if (LEGACY.has(r.id)) continue;
    if (!patientIds.has(r.patientId)) throw new Error(`${label}: KB pasien hantu ${r.id}`);
    if (!(r.method in METHODS)) throw new Error(`${label}: metode karangan ${r.id} ${r.method}`);
    if (!ACTIONS.includes(r.actionType)) throw new Error(`${label}: tindakan karangan ${r.id}`);
    if (!(r.date <= TODAY)) throw new Error(`${label}: KB masa depan ${r.id} ${r.date}`);
    const cat = evaluate(r.method, r.mecAnswers ?? {});
    if (r.mecCategory !== cat) throw new Error(`${label}: kategori MEC ${r.mecCategory} != hitung ulang ${cat} ${r.id}`);
    if (GIVING.includes(r.actionType) && cat >= 4) throw new Error(`${label}: MEC4 diberikan ${r.id}`);
    if (GIVING.includes(r.actionType) && cat === 3 && String(r.mecOverrideReason ?? "").trim().length < 4) {
      throw new Error(`${label}: MEC3 tanpa alasan ${r.id}`);
    }
    if (r.nextVisitDate && r.nextVisitDate < r.date) throw new Error(`${label}: kembali sebelum pelayanan ${r.id}`);
    if (GIVING.includes(r.actionType) && !["IUD / AKDR", "Kondom"].includes(r.method)
      && r.nextVisitDate && r.nextVisitDate > addDays(r.date, METHODS[r.method])) {
      throw new Error(`${label}: kembali lewat masa proteksi ${r.id} ${r.method} ${r.date} -> ${r.nextVisitDate}`);
    }
    const k = `${r.patientId}|${r.date}|${r.actionType}|${r.method}`;
    if (seen.has(k)) throw new Error(`${label}: KB dobel ${k}`);
    seen.add(k);
  }
  const batch = st.pharmacyBatches.find((b: any) => b.id === "batchKb");
  if (!batch || batch.qty !== 10) throw new Error(`${label}: stok farmasi berubah oleh KB`);
}

describe("100x property KB WHO MEC, 5000 kasus acak", () => {
  test("invarian pegang, operasi rusak ditolak utuh, warisan lama tidak mengunci", async () => {
    const { env, store } = fakeEnv(baseState());
    const setup = await call(env, "setupFirstPin", { pin: "246810" });
    expect(setup.status).toBe(200);
    const token = setup.result.token as string;
    const rnd = mulberry32(20261224);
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

    // Warisan lama: edit catatan saja tetap jalan.
    await pastiTerima("edit note warisan MEC4", (s) => {
      s.kbRecords.find((r: any) => r.id === "kbLama4").note = "koreksi catatan";
    });
    // Rusak satu sisi.
    await pastiTolak("pasien hantu", (s) => s.kbRecords.unshift(kb({ id: "kP1", patientId: "hantu" })));
    await pastiTolak("metode karangan", (s) => s.kbRecords.unshift(kb({ id: "kP2", method: "Suntik Karangan", mecCategory: 1 })));
    await pastiTolak("tindakan karangan", (s) => s.kbRecords.unshift(kb({ id: "kP3", actionType: "Pasang Paksa" })));
    await pastiTolak("status akseptor karangan", (s) => s.kbRecords.unshift(kb({ id: "kP4", acceptorStatus: "Entah" })));
    await pastiTolak("tanggal masa depan", (s) => s.kbRecords.unshift(kb({ id: "kP5", date: addDays(TODAY, 1) })));
    await pastiTolak("tanggal rusak", (s) => s.kbRecords.unshift(kb({ id: "kP6", date: "2026-02-30", nextVisitDate: "2026-05-01" })));
    await pastiTolak("jam rusak", (s) => s.kbRecords.unshift(kb({ id: "kP7", time: "25:99" })));
    await pastiTolak("TD terbalik", (s) => s.kbRecords.unshift(kb({ id: "kP8", td: "80/120" })));
    await pastiTolak("BB mustahil", (s) => s.kbRecords.unshift(kb({ id: "kP9", bb: "-5" })));
    // Kategori diturunkan dari hasil skrining sebenarnya.
    await pastiTolak("MEC4 disamarkan jadi 1", (s) => s.kbRecords.unshift(kb({
      id: "kP10", method: "Pil Kombinasi", mecAnswers: { hipertensi_berat: true }, mecCategory: 1,
    })));
    await pastiTolak("MEC4 jujur tetap diblokir pasang", (s) => s.kbRecords.unshift(kb({
      id: "kP11", method: "Pil Kombinasi", mecAnswers: { hipertensi_berat: true },
    })));
    await pastiTolak("MEC4 suntik ulang hamil", (s) => s.kbRecords.unshift(kb({
      id: "kP12", actionType: "Suntik Ulang", mecAnswers: { hamil_dicurigai: true },
    })));
    await pastiTolak("MEC3 tanpa alasan", (s) => s.kbRecords.unshift(kb({
      id: "kP13", method: "Pil Kombinasi", mecAnswers: { hipertensi_sedang: true },
    })));
    await pastiTolak("MEC3 alasan terlalu pendek", (s) => s.kbRecords.unshift(kb({
      id: "kP14", method: "Pil Kombinasi", mecAnswers: { hipertensi_sedang: true }, mecOverrideReason: "ok",
    })));
    await pastiTolak("jawaban skrining karangan", (s) => s.kbRecords.unshift(kb({
      id: "kP15", mecAnswers: { penyakit_karangan: true },
    })));
    await pastiTolak("tanpa jawaban skrining catatan baru", (s) => {
      const r = kb({ id: "kP16" }); delete r.mecAnswers; s.kbRecords.unshift(r);
    });
    await pastiTolak("kembali sebelum pelayanan", (s) => s.kbRecords.unshift(kb({
      id: "kP17", nextVisitDate: addDays(TODAY, -1),
    })));
    await pastiTolak("kembali suntik 3 bulan lewat proteksi", (s) => s.kbRecords.unshift(kb({
      id: "kP18", nextVisitDate: addDays(TODAY, 200),
    })));
    await pastiTolak("kembali implan lewat 3 tahun", (s) => s.kbRecords.unshift(kb({
      id: "kP19", method: "Implan", nextVisitDate: addDays(TODAY, 365 * 3 + 30),
    })));
    // Sah: MEC3 beralasan, cabut MEC4, komplikasi MEC4, kondom hamil.
    await pastiTerima("MEC3 beralasan", (s) => s.kbRecords.unshift(kb({
      id: "kS1", patientId: "pat2", method: "Pil Kombinasi",
      mecAnswers: { hipertensi_sedang: true },
      mecOverrideReason: "Metode lain ditolak ibu sesudah konseling, kontrol diperketat.",
    })));
    await pastiTerima("cabut IUD MEC4", (s) => s.kbRecords.unshift(kb({
      id: "kS2", actionType: "Cabut", method: "IUD / AKDR",
      mecAnswers: { pid_infeksi: true }, nextVisitDate: addDays(TODAY, 30),
    })));
    await pastiTerima("komplikasi MEC4", (s) => s.kbRecords.unshift(kb({
      id: "kS3", patientId: "pat2", actionType: "Penanganan Komplikasi", method: "Implan",
      mecAnswers: { kanker_payudara: true }, nextVisitDate: addDays(TODAY, 7),
    })));
    await pastiTerima("kondom saat diduga hamil", (s) => s.kbRecords.unshift(kb({
      id: "kS4", method: "Kondom", mecAnswers: { hamil_dicurigai: true },
    })));
    await pastiTolak("KB dobel persis", (s) => s.kbRecords.unshift(kb({
      id: "kP20", patientId: "pat2", method: "Pil Kombinasi",
      mecAnswers: { hipertensi_sedang: true },
      mecOverrideReason: "Alasan lain yang cukup panjang.",
    })));
    // Edit catatan sah jadi rusak satu kolom.
    await pastiTolak("edit metode saja jadi MEC4", (s) => {
      const r = s.kbRecords.find((x: any) => x.id === "kS4");
      r.method = "Pil Kombinasi"; r.mecCategory = 4;
    });
    await pastiTolak("edit kategori saja diturunkan", (s) => {
      s.kbRecords.find((x: any) => x.id === "kS1").mecCategory = 1;
    });
    await pastiTolak("edit tanggal saja masa depan", (s) => {
      s.kbRecords.find((x: any) => x.id === "kS1").date = addDays(TODAY, 3);
    });
    await pastiTolak("edit jadwal saja lewat proteksi", (s) => {
      s.kbRecords.find((x: any) => x.id === "kS1").nextVisitDate = addDays(TODAY, 90);
    });
    await pastiTerima("batas proteksi persis suntik 1 bulan", (s) => s.kbRecords.unshift(kb({
      id: "kS5", patientId: "ibu3", method: "Suntik 1 Bulan", date: addDays(TODAY, -28),
    })));
    await pastiTolak("satu hari lewat proteksi suntik 1 bulan", (s) => s.kbRecords.unshift(kb({
      id: "kP21", patientId: "ibu4", method: "Suntik 1 Bulan", date: addDays(TODAY, -28),
      nextVisitDate: addDays(TODAY, 1),
    })));

    // Sapu tabel: tiap metode x tiap pertanyaan tunggal.
    // Kategori hasil hitung menentukan terima/tolak pemberian.
    {
      let n = 0;
      for (const method of Object.keys(METHODS)) {
        for (const q of QUESTIONS) {
          n++;
          const ans = { [q]: true };
          const cat = evaluate(method, ans);
          const rec = kb({
            id: `kT${n}`, patientId: `ibu${3 + (n % 60)}`, method,
            date: addDays(TODAY, -400 - n), mecAnswers: ans,
            mecOverrideReason: cat === 3 ? "Alasan klinis tertulis sesudah konseling." : "",
          });
          if (cat >= 4) await pastiTolak(`tabel ${method} ${q} MEC4`, (s) => s.kbRecords.unshift(rec));
          else await pastiTerima(`tabel ${method} ${q} MEC${cat}`, (s) => s.kbRecords.unshift(rec));
        }
      }
    }
    // Kategori disamarkan jadi 1 padahal skriningnya lebih tinggi:
    // hitung ulang wajib menolak, bukan menerima kategori kiriman.
    {
      let n = 0;
      for (const method of Object.keys(METHODS)) {
        for (const q of QUESTIONS) {
          if (evaluate(method, { [q]: true }) <= 1) continue;
          n++;
          const rec = kb({
            id: `kU${n}`, patientId: `ibu${3 + (n % 60)}`, method,
            date: addDays(TODAY, -600 - n), mecAnswers: { [q]: true }, mecCategory: 1,
          });
          await pastiTolak(`samarkan ${method} ${q} jadi MEC1`, (s) => s.kbRecords.unshift(rec));
        }
      }
    }
    await pastiTerima("BB batas bawah persis 20", (s) => s.kbRecords.unshift(kb({
      id: "kS6", patientId: "ibu5", bb: "20", td: "50/30", date: addDays(TODAY, -10),
    })));
    await pastiTolak("BB di bawah batas 19", (s) => s.kbRecords.unshift(kb({
      id: "kP22", patientId: "ibu6", bb: "19", date: addDays(TODAY, -10),
    })));
    await pastiTolak("kategori 0", (s) => s.kbRecords.unshift(kb({
      id: "kP23", patientId: "ibu7", mecCategory: 0, date: addDays(TODAY, -10),
    })));
    await pastiTerima("pasien tindakan metode sama tanggal beda bukan dobel", (s) => s.kbRecords.unshift(kb({
      id: "kS7", patientId: "pat2", method: "Pil Kombinasi", date: addDays(TODAY, -28),
      mecAnswers: { hipertensi_sedang: true },
      mecOverrideReason: "Alasan klinis tertulis sesudah konseling.",
    })));
    await pastiTerima("kembali kondom jauh bebas", (s) => s.kbRecords.unshift(kb({
      id: "kS8", patientId: "ibu8", method: "Kondom", nextVisitDate: addDays(TODAY, 365),
    })));
    await pastiTerima("kembali IUD kontrol jauh bebas", (s) => s.kbRecords.unshift(kb({
      id: "kS9", patientId: "ibu9", method: "IUD / AKDR", nextVisitDate: addDays(TODAY, 365 * 8),
    })));

    const CASES = Number(process.env.PROPERTY_CASES ?? 5000);
    const used = new Set<string>(st.kbRecords.filter((r: any) => !LEGACY.has(r.id))
      .map((r: any) => `${r.patientId}|${r.date}|${r.actionType}|${r.method}`));
    for (let i = 0; i < CASES; i++) {
      const kind = int(0, 9);
      if (kind <= 6) {
        const method = pick(Object.keys(METHODS));
        const actionType = pick(ACTIONS);
        const ans: Record<string, boolean> = {};
        for (const q of QUESTIONS) if (rnd() < 0.12) ans[q] = true;
        const cat = evaluate(method, ans);
        const patientId = pick(["pat1", "pat2", `ibu${int(3, 62)}`]);
        let date = addDays(TODAY, -int(0, 700));
        let guard = 0;
        while (used.has(`${patientId}|${date}|${actionType}|${method}`) && guard++ < 60) {
          date = addDays(TODAY, -int(0, 700));
        }
        if (used.has(`${patientId}|${date}|${actionType}|${method}`)) continue;
        const rec = kb({
          id: `kb${i}`, patientId, date, method, actionType, mecAnswers: ans,
          acceptorStatus: pick(["Baru", "Lama"]),
          td: (() => { const sys = int(100, 150); return `${sys}/${int(60, sys - 20)}`; })(),
          bb: String(int(40, 90)),
          nextVisitDate: addDays(date, int(1, METHODS[method])),
          mecOverrideReason: cat === 3 && GIVING.includes(actionType)
            ? "Alasan klinis tertulis sesudah konseling." : "",
        });
        const rusak = int(0, 11);
        let wajibTolak = GIVING.includes(actionType) && cat >= 4;
        if (rusak === 1) { rec.mecCategory = cat === 1 ? 2 : 1; wajibTolak = true; }
        if (rusak === 2) { rec.patientId = "hantu"; wajibTolak = true; }
        if (rusak === 3) { rec.date = addDays(TODAY, int(1, 60)); wajibTolak = true; }
        if (rusak === 4 && GIVING.includes(actionType) && !["IUD / AKDR", "Kondom"].includes(method)) {
          rec.nextVisitDate = addDays(rec.date, METHODS[method] + int(1, 90)); wajibTolak = true;
        }
        if (rusak === 5) { rec.method = "Metode Karangan"; wajibTolak = true; }
        if (rusak === 6 && cat === 3 && GIVING.includes(actionType)) { rec.mecOverrideReason = ""; wajibTolak = true; }
        if (rusak === 7) { rec.td = "80/120"; wajibTolak = true; }
        if (rusak === 8) { delete rec.mecAnswers; wajibTolak = true; }
        const r = await save((s) => s.kbRecords.unshift(rec));
        if (wajibTolak && r.status === 200) throw new Error(`kasus ${i}: KB rusak ${rusak} cat${cat} diterima`);
        if (!wajibTolak) {
          if (r.status !== 200) throw new Error(`kasus ${i}: KB sah ditolak: ${r.error}`);
          used.add(`${rec.patientId}|${rec.date}|${rec.actionType}|${rec.method}`);
        }
      } else if (kind === 7) {
        // Dobel catatan sah yang ada.
        const target = pick(st.kbRecords.filter((r: any) => !LEGACY.has(r.id)));
        const r = await save((s) => s.kbRecords.unshift({ ...JSON.parse(JSON.stringify(target)), id: `kbDup${i}` }));
        if (r.status === 200) throw new Error(`kasus ${i}: KB dobel diterima`);
      } else if (kind === 8) {
        // Edit catatan sah: ubah BB sah terima, BB mustahil tolak.
        const target = pick(st.kbRecords.filter((r: any) => !LEGACY.has(r.id)));
        const rusak = rnd() < 0.5;
        const r = await save((s) => {
          s.kbRecords.find((x: any) => x.id === target.id).bb = rusak ? "-1" : String(int(45, 85));
        });
        if (rusak && r.status === 200) throw new Error(`kasus ${i}: edit BB mustahil diterima`);
        if (!rusak && r.status !== 200) throw new Error(`kasus ${i}: edit BB sah ditolak: ${r.error}`);
      } else {
        // Edit note warisan/sah: selalu jalan.
        const target = pick(st.kbRecords);
        const r = await save((s) => {
          s.kbRecords.find((x: any) => x.id === target.id).note = `catatan ${i}`;
        });
        if (r.status !== 200) throw new Error(`kasus ${i}: edit note ditolak: ${r.error}`);
      }
    }
    console.log(`property KB MEC: terima=${accepted} tolak=${rejected} kb=${st.kbRecords.length}`);
    expect(accepted).toBeGreaterThan(CASES / 10);
    expect(rejected).toBeGreaterThan(CASES / 10);
  }, 300000);
});
