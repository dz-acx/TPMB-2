// 100x property-checker persalinan/partograf + nifas/BBL
// (21 Des 2026, lanjutan kasir+stok dan antrean+jadwal).
// Jalankan: bun test test/property-persalinan-nifas.test.ts
// Invarian atas logika server ASLI (saveAppState, D1 tiruan,
// data samaran), catatan baru/berubah saja; warisan lama tak
// berubah tidak dikunci:
// Persalinan: ibu nyata, tanggal sah tidak masa depan, jam sah,
//   jenis persalinan salah satu layar, bayi L/P, berat lahir
//   300-8000 g, panjang 25-65 cm, APGAR tiap angka 0-10,
//   usia kehamilan dari HPHT ANC tidak mustahil (<20 minggu),
//   tidak dobel ibu+tanggal+jam+kelamin+berat.
// Partograf: kala I-IV urut tidak mundur, pembukaan 0-10 cm
//   tidak mundur, DJJ 50-240, waktu observasi urut (boleh
//   lewat tengah malam sekali), TD ibu masuk akal.
// Nifas/BBL: ibu nyata, tanggal sah tidak masa depan, tahap
//   KF1-KF4 sesuai jendela hari sejak persalinan tercatat
//   (KF1 0-2, KF2 3-7, KF3 8-28, KF4 29-42, lewat 42 hanya
//   KF4), tidak sebelum bayi lahir, tahap tidak mundur antar
//   kunjungan, tidak dobel ibu+tanggal+tahap, suhu ibu
//   30-45, TD masuk akal, berat bayi 300-12000 g, panjang
//   25-70 cm, suhu bayi 30-42, jadwal kontrol tidak sebelum
//   kunjungan bila kolomnya ada.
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
const daysBetween = (a: string, b: string) =>
  Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86400000);
const HPHT = addDays(TODAY, -280); // HPL = TODAY, UK lahir 280 hari

function delivery(over: any = {}): any {
  return {
    id: "delX", patientId: "pat1", date: TODAY, time: "08:30",
    deliveryType: "Spontan Normal (APN)", babySex: "L",
    babyName: "By Samaran", bb: 3200, pb: 49, apgar: "8 / 9",
    imd: true, vitK1: true, hb0: true, note: "",
    partograf: [
      { kala: "Kala I", time: "06:00", djj: "140", kontraksi: "3x / 35 dtk", pembukaan: "4", penurunan: "4/5", td: "120/80" },
      { kala: "Kala II", time: "08:00", djj: "138", kontraksi: "4x / 45 dtk", pembukaan: "10", penurunan: "0/5", td: "120/80" },
      { kala: "Kala IV", time: "09:00", djj: "", kontraksi: "", pembukaan: "", penurunan: "", td: "110/70" },
    ],
    ...over,
  };
}
function nifas(over: any = {}): any {
  return {
    id: "nfX", patientId: "pat1", date: TODAY, time: "09:00",
    stage: "KF1", td: "110/70", temp: "36.6", tfu: "2 jari bawah pusat",
    lochea: "Rubra", perineum: "Utuh / Tidak ada luka",
    asi: "Lancar / ASI Eksklusif", vitA: false, note: "",
    bbl: {
      name: "By Samaran", bb: "3200", pb: "49", temp: "36.7",
      cord: "Bersih, kering", ikterus: "Tidak ada", menyusu: "Menyusu kuat",
    },
    ...over,
  };
}
const stageForDiff = (diff: number) =>
  diff <= 2 ? "KF1" : diff <= 7 ? "KF2" : diff <= 28 ? "KF3" : "KF4";

function baseState(): any {
  const patients: any[] = [
    { id: "pat1", name: "Siti Samaran", noRM: "RM-2026-0001", phone: "081200000001" },
    { id: "pat2", name: "Dewi Contoh", noRM: "RM-2026-0002", phone: "081200000002" },
    { id: "patKhusus", name: "Khusus Samaran", noRM: "RM-2026-0099", phone: "081200000099" },
  ];
  const deliveries: any[] = [
    delivery({ id: "delPat1" }),
    delivery({ id: "delKhusus", patientId: "patKhusus", time: "10:00", bb: 3300 }),
    delivery({ id: "delPat2", patientId: "pat2", date: addDays(TODAY, -40), time: "07:15", babySex: "P", bb: 3100 }),
    // Warisan lama mustahil, tak berubah: tidak boleh mengunci simpan.
    delivery({ id: "delLama", patientId: "pat2", date: "2025-01-01", time: "99:99", bb: -1, pb: 0, apgar: "99", babySex: "?", partograf: [{ kala: "Kala IX", time: "x", djj: "999", pembukaan: "15" }] }),
  ];
  for (let i = 3; i <= 62; i++) {
    patients.push({ id: `ibu${i}`, name: `Ibu Samaran ${i}`, noRM: `RM-2026-${String(i).padStart(4, "0")}`, phone: `0812000000${String(i).padStart(2, "0")}` });
    deliveries.push(delivery({
      id: `delIbu${i}`, patientId: `ibu${i}`,
      date: addDays(TODAY, -(i % 43)), time: "06:45",
      babySex: i % 2 ? "L" : "P", bb: 2900 + i,
    }));
  }
  return {
    settings: {
      practiceName: "TPMB Samaran", bidanName: "Bidan Samaran",
      schedule: "Senin - Sabtu, 08:00 - 20:00", tariffs: [], satusehat: {},
    },
    queueDisplay: { currentCall: null, history: [] },
    counters: { noRM: 62, invoice: 0, queueByDate: {} },
    patients, queues: [],
    ancRecords: [{ id: "ancLama", patientId: "pat1", date: "2025-09-01", hpht: "2025-06-01", hpl: "2026-03-08", nextVisitDate: "2025-09-29" }, { id: "ancPat1", patientId: "pat1", date: addDays(TODAY, -7), hpht: HPHT, hpl: TODAY, nextVisitDate: TODAY }],
    kbRecords: [], immunizations: [], invoices: [],
    deliveries,
    nifasRecords: [
      nifas({ id: "nfLama", patientId: "pat2", date: "2025-01-02", stage: "KF9", temp: "99", bbl: { name: "By", bb: "-5", pb: "0", temp: "99", cord: "", ikterus: "", menyusu: "" } }),
      nifas({ id: "nfHantu", patientId: "hantu", date: "2025-01-03", stage: "KF9", temp: "36.6" }),
      nifas({ id: "nfTanggalRusak", patientId: "pat2", date: "2025-02-30", stage: "KF9", temp: "36.6" }),
    ],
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
  return { env: { DB } as never, store };
}

let ipSeq = 0;
async function call(env: never, action: string, args: Record<string, unknown> = {}) {
  const res = await worker.fetch(new Request("https://uji.local/actions", {
    method: "POST",
    headers: { "content-type": "application/json", origin: "https://uji.local", "cf-connecting-ip": `10.11.${Math.floor(++ipSeq / 250) % 250}.${ipSeq % 250}` },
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

const KALA = ["Kala I", "Kala II", "Kala III", "Kala IV"];
const LEGACY = new Set(["delLama", "nfLama", "nfHantu", "nfTanggalRusak"]);
function checkInvariants(st: any, label: string) {
  const patientIds = new Set(st.patients.map((p: any) => p.id));
  const seenDel = new Set<string>();
  for (const r of st.deliveries) {
    if (LEGACY.has(r.id)) continue;
    if (!patientIds.has(r.patientId)) throw new Error(`${label}: persalinan ibu hantu ${r.id}`);
    if (!(r.date <= TODAY)) throw new Error(`${label}: persalinan masa depan ${r.id} ${r.date}`);
    if (!(r.bb >= 300 && r.bb <= 8000)) throw new Error(`${label}: berat lahir mustahil ${r.id} ${r.bb}`);
    if (!(r.pb >= 25 && r.pb <= 65)) throw new Error(`${label}: panjang lahir mustahil ${r.id} ${r.pb}`);
    for (const n of String(r.apgar ?? "").match(/\d+/g) ?? []) {
      if (Number(n) > 10) throw new Error(`${label}: APGAR mustahil ${r.id} ${r.apgar}`);
    }
    const k = `${r.patientId}|${r.date}|${r.time}|${r.babySex}|${r.bb}`;
    if (seenDel.has(k)) throw new Error(`${label}: persalinan dobel ${k}`);
    seenDel.add(k);
    let kalaIdx = -1, pemb = -1;
    for (const row of r.partograf ?? []) {
      if (row.kala) {
        const idx = KALA.indexOf(row.kala);
        if (idx < 0 || idx < kalaIdx) throw new Error(`${label}: kala mundur/asing ${r.id} ${row.kala}`);
        kalaIdx = idx;
      }
      if (row.pembukaan !== "" && row.pembukaan != null) {
        const p = Number(row.pembukaan);
        if (!(p >= 0 && p <= 10) || p < pemb) throw new Error(`${label}: pembukaan mustahil/mundur ${r.id} ${p}`);
        pemb = p;
      }
      if (row.djj !== "" && row.djj != null) {
        const d = Number(row.djj);
        if (!(d >= 50 && d <= 240)) throw new Error(`${label}: DJJ mustahil ${r.id} ${d}`);
      }
    }
  }
  const seenNf = new Set<string>();
  for (const r of st.nifasRecords) {
    if (LEGACY.has(r.id)) continue;
    if (!patientIds.has(r.patientId)) throw new Error(`${label}: nifas ibu hantu ${r.id}`);
    if (!(r.date <= TODAY)) throw new Error(`${label}: nifas masa depan ${r.id}`);
    if (!["KF1", "KF2", "KF3", "KF4"].includes(r.stage)) throw new Error(`${label}: tahap nifas asing ${r.id} ${r.stage}`);
    const k = `${r.patientId}|${r.date}|${r.stage}`;
    if (seenNf.has(k)) throw new Error(`${label}: nifas dobel ${k}`);
    seenNf.add(k);
    if (r.temp !== "" && r.temp != null && !(Number(r.temp) >= 30 && Number(r.temp) <= 45)) {
      throw new Error(`${label}: suhu ibu mustahil ${r.id} ${r.temp}`);
    }
    const bbl = r.bbl ?? {};
    if (bbl.bb !== "" && bbl.bb != null && !(Number(bbl.bb) >= 300 && Number(bbl.bb) <= 12000)) {
      throw new Error(`${label}: berat bayi mustahil ${r.id} ${bbl.bb}`);
    }
    // Jendela KF: ada persalinan tercatat yang jendelanya cocok.
    // (Persalinan susulan yang dimasukkan belakangan tidak
    // mengunci kunjungan lama yang tak berubah.)
    const priors = st.deliveries.filter((d: any) =>
      d.patientId === r.patientId && !LEGACY.has(d.id) && d.date <= r.date
      && daysBetween(d.date, r.date) <= 60);
    if (priors.length && !priors.some((d: any) =>
      r.stage === stageForDiff(daysBetween(d.date, r.date)))) {
      throw new Error(`${label}: tahap ${r.stage} di luar jendela persalinan tercatat ${r.id}`);
    }
  }
}

describe("100x property persalinan + nifas, 5000 kasus acak", () => {
  test("invarian pegang, operasi rusak ditolak utuh, warisan lama tidak mengunci", async () => {
    const { env, store } = fakeEnv(baseState());
    const setup = await call(env, "setupFirstPin", { pin: "246810" });
    expect(setup.status).toBe(200);
    const token = setup.result.token as string;
    const rnd = mulberry32(20261223);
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

    // Warisan lama tak berubah + edit catatan saja: tetap jalan.
    await pastiTerima("edit note warisan lama", (s) => {
      s.deliveries.find((r: any) => r.id === "delLama").note = "koreksi catatan";
      s.nifasRecords.find((r: any) => r.id === "nfLama").note = "koreksi catatan";
    });
    // Persalinan rusak satu sisi.
    await pastiTolak("lahir masa depan", (s) => s.deliveries.unshift(delivery({ id: "dP1", date: addDays(TODAY, 1) })));
    await pastiTolak("tanggal lahir rusak", (s) => s.deliveries.unshift(delivery({ id: "dP2", date: "2026-02-30" })));
    await pastiTolak("jam lahir rusak", (s) => s.deliveries.unshift(delivery({ id: "dP3", time: "25:99" })));
    await pastiTolak("ibu hantu", (s) => s.deliveries.unshift(delivery({ id: "dP4", patientId: "hantu" })));
    await pastiTolak("jenis persalinan karangan", (s) => s.deliveries.unshift(delivery({ id: "dP5", deliveryType: "Karangan", time: "11:05", bb: 3205 })));
    await pastiTolak("kelamin bayi karangan", (s) => s.deliveries.unshift(delivery({ id: "dP6", babySex: "X" })));
    await pastiTolak("berat lahir negatif", (s) => s.deliveries.unshift(delivery({ id: "dP7", bb: -500 })));
    await pastiTolak("berat lahir raksasa", (s) => s.deliveries.unshift(delivery({ id: "dP8", bb: 50000 })));
    await pastiTolak("panjang lahir mustahil", (s) => s.deliveries.unshift(delivery({ id: "dP9", pb: 200, time: "11:09", bb: 3209 })));
    await pastiTolak("APGAR 99", (s) => s.deliveries.unshift(delivery({ id: "dP10", apgar: "99 / 99", time: "11:10", bb: 3210 })));
    await pastiTolak("APGAR huruf", (s) => s.deliveries.unshift(delivery({ id: "dP11", apgar: "bagus", time: "11:11", bb: 3211 })));
    await pastiTolak("UK mustahil dari HPHT", (s) => s.deliveries.unshift(delivery({ id: "dP12", date: addDays(HPHT, 100) })));
    await pastiTolak("persalinan dobel persis", (s) => s.deliveries.unshift(delivery({ id: "dP13" })));
    await pastiTolak("pembukaan 15", (s) => s.deliveries.unshift(delivery({ id: "dP14", patientId: "pat2", date: addDays(TODAY, -1), partograf: [{ kala: "Kala I", time: "06:00", djj: "140", pembukaan: "15" }] })));
    await pastiTolak("pembukaan mundur", (s) => s.deliveries.unshift(delivery({ id: "dP15", patientId: "pat2", date: addDays(TODAY, -1), partograf: [
      { kala: "Kala I", time: "06:00", djj: "140", pembukaan: "8" },
      { kala: "Kala I", time: "07:00", djj: "140", pembukaan: "4" },
    ] })));
    await pastiTolak("kala mundur", (s) => s.deliveries.unshift(delivery({ id: "dP16", patientId: "pat2", date: addDays(TODAY, -1), partograf: [
      { kala: "Kala II", time: "06:00", djj: "140", pembukaan: "10" },
      { kala: "Kala I", time: "07:00", djj: "140", pembukaan: "10" },
    ] })));
    await pastiTolak("kala karangan", (s) => s.deliveries.unshift(delivery({ id: "dP17", patientId: "pat2", date: addDays(TODAY, -1), partograf: [{ kala: "Kala IX", time: "06:00", djj: "140", pembukaan: "4" }] })));
    await pastiTolak("DJJ 999", (s) => s.deliveries.unshift(delivery({ id: "dP18", patientId: "pat2", date: addDays(TODAY, -1), partograf: [{ kala: "Kala I", time: "06:00", djj: "999", pembukaan: "4" }] })));
    await pastiTolak("waktu partograf mundur dua kali", (s) => s.deliveries.unshift(delivery({ id: "dP19", patientId: "pat2", date: addDays(TODAY, -1), partograf: [
      { kala: "Kala I", time: "08:00", djj: "140", pembukaan: "4" },
      { kala: "Kala I", time: "07:00", djj: "140", pembukaan: "6" },
      { kala: "Kala II", time: "06:00", djj: "140", pembukaan: "10" },
    ] })));
    await pastiTolak("TD partograf terbalik", (s) => s.deliveries.unshift(delivery({ id: "dP20", patientId: "pat2", date: addDays(TODAY, -1), partograf: [{ kala: "Kala I", time: "06:00", djj: "140", pembukaan: "4", td: "80/120" }] })));
    // Lewat tengah malam sekali: sah.
    await pastiTerima("partograf lewat tengah malam", (s) => s.deliveries.unshift(delivery({ id: "dS1", patientId: "pat2", date: addDays(TODAY, -2), time: "01:10", bb: 3001, partograf: [
      { kala: "Kala I", time: "23:00", djj: "140", pembukaan: "6" },
      { kala: "Kala II", time: "00:40", djj: "138", pembukaan: "10" },
    ] })));
    await pastiTerima("batas persis sah", (s) => s.deliveries.unshift(delivery({ id: "dS2", patientId: "pat2", date: addDays(TODAY, -3), time: "12:00", bb: 300, pb: 65, apgar: "0 / 10", partograf: [{ kala: "Kala I", time: "10:00", djj: "240", pembukaan: "0", td: "300/200" }] })));
    await pastiTerima("batas atas sah", (s) => s.deliveries.unshift(delivery({ id: "dS3", patientId: "pat2", date: addDays(TODAY, -4), time: "12:30", bb: 8000, pb: 25, apgar: "10 / 10", partograf: [{ kala: "Kala I", time: "10:00", djj: "50", pembukaan: "10", td: "50/30" }] })));
    await pastiTolak("edit kelamin bayi saja jadi karangan", (s) => { s.deliveries.find((r: any) => r.id === "delPat2").babySex = "X"; });
    await pastiTolak("kala karangan tanpa jam", (s) => s.deliveries.unshift(delivery({ id: "dP21", patientId: "pat2", date: addDays(TODAY, -1), time: "13:00", bb: 3221, partograf: [{ kala: "Kala IX", time: "", djj: "140", pembukaan: "4" }] })));
    // Edit persalinan lama jadi rusak: tolak; edit sah: terima.
    await pastiTolak("edit berat lahir jadi negatif", (s) => { s.deliveries.find((r: any) => r.id === "delPat2").bb = -1; });
    await pastiTerima("edit berat lahir sah", (s) => { s.deliveries.find((r: any) => r.id === "delPat2").bb = 3150; });

    // Nifas rusak satu sisi. pat1 lahir TODAY, pat2 lahir 40 hari lalu.
    await pastiTolak("tahap karangan", (s) => s.nifasRecords.unshift(nifas({ id: "nP1", stage: "KF9" })));
    await pastiTolak("KF4 hari lahir", (s) => s.nifasRecords.unshift(nifas({ id: "nP2", stage: "KF4" })));
    // pat2 persalinan tercatat terakhir 2 hari lalu (dS1): KF1.
    await pastiTolak("KF2 hari ke-2", (s) => s.nifasRecords.unshift(nifas({ id: "nP3", patientId: "pat2", stage: "KF2" })));
    await pastiTolak("nifas sebelum lahir", (s) => s.nifasRecords.unshift(nifas({ id: "nP4", date: addDays(TODAY, -1) })));
    await pastiTolak("nifas masa depan", (s) => s.nifasRecords.unshift(nifas({ id: "nP5", date: addDays(TODAY, 3) })));
    await pastiTolak("nifas ibu hantu", (s) => s.nifasRecords.unshift(nifas({ id: "nP6", patientId: "hantu" })));
    await pastiTolak("suhu ibu 99", (s) => s.nifasRecords.unshift(nifas({ id: "nP7", temp: "99" })));
    await pastiTolak("TD ibu terbalik", (s) => s.nifasRecords.unshift(nifas({ id: "nP8", td: "80/120" })));
    await pastiTolak("berat bayi negatif", (s) => s.nifasRecords.unshift(nifas({ id: "nP9", bbl: { name: "By", bb: "-100", pb: "49", temp: "36.7", cord: "", ikterus: "", menyusu: "" } })));
    await pastiTolak("suhu bayi 20", (s) => s.nifasRecords.unshift(nifas({ id: "nP10", bbl: { name: "By", bb: "3200", pb: "49", temp: "20", cord: "", ikterus: "", menyusu: "" } })));
    await pastiTolak("panjang bayi mustahil", (s) => s.nifasRecords.unshift(nifas({ id: "nP11", bbl: { name: "By", bb: "3200", pb: "200", temp: "36.7", cord: "", ikterus: "", menyusu: "" } })));
    await pastiTolak("kontrol sebelum kunjungan", (s) => s.nifasRecords.unshift(nifas({ id: "nP12", nextVisitDate: addDays(TODAY, -7) })));
    await pastiTerima("KF1 hari lahir sah", (s) => s.nifasRecords.unshift(nifas({ id: "nS1" })));
    await pastiTolak("nifas dobel ibu+tanggal+tahap", (s) => s.nifasRecords.unshift(nifas({ id: "nP13" })));
    await pastiTerima("KF4 hari ke-40 sah", (s) => s.nifasRecords.unshift(nifas({ id: "nS2", patientId: "ibu40", stage: "KF4", bbl: { name: "By", bb: "4500", pb: "55", temp: "36.8", cord: "Sudah puput", ikterus: "Tidak ada", menyusu: "Menyusu kuat" } })));
    // Tahap mundur sesudah KF4 tercatat untuk ibu40 pada
    // tanggal lebih awal dari KF4 tetapi jendelanya sendiri sah
    // tidak ada (hari ke-5 = 35 hari lalu, sebelum KF4 hari ini
    // sebenarnya urut). Yang mundur: KF3 bertanggal sesudah KF4.
    await pastiTolak("tahap mundur sesudah KF4", (s) => s.nifasRecords.unshift(nifas({ id: "nP14", patientId: "ibu40", stage: "KF3", date: TODAY })));

    await pastiTolak("edit tanggal nifas saja jadi masa depan", (s) => { s.nifasRecords.find((r: any) => r.id === "nS1").date = addDays(TODAY, 5); });
    await pastiTolak("edit jam nifas saja jadi rusak", (s) => { s.nifasRecords.find((r: any) => r.id === "nS1").time = "25:99"; });
    await pastiTolak("edit jadwal kontrol saja jadi sebelum kunjungan", (s) => { s.nifasRecords.find((r: any) => r.id === "nS1").nextVisitDate = addDays(TODAY, -7); });
    await pastiTerima("edit suhu warisan ibu hantu tidak terkunci", (s) => { s.nifasRecords.find((r: any) => r.id === "nfHantu").temp = "36.8"; });
    await pastiTerima("batas bawah nifas persis sah", (s) => s.nifasRecords.unshift(nifas({ id: "nS3", patientId: "ibu40", date: addDays(TODAY, -1), stage: "KF4", temp: "30", bbl: { name: "By", bb: "300", pb: "25", temp: "30", cord: "", ikterus: "", menyusu: "" } })));

    await pastiTerima("edit suhu warisan tanggal rusak tidak terkunci", (s) => { s.nifasRecords.find((r: any) => r.id === "nfTanggalRusak").temp = "36.8"; });
    await pastiTerima("jadwal kontrol sah sesudah kunjungan", (s) => s.nifasRecords.unshift(nifas({ id: "nS4", patientId: "ibu40", date: addDays(TODAY, -2), stage: "KF4", nextVisitDate: addDays(TODAY, 7) })));

    const CASES = Number(process.env.PROPERTY_CASES ?? 5000);
    const usedNifas = new Set<string>([
      "pat1|" + TODAY + "|KF1", "ibu40|" + TODAY + "|KF4",
      "ibu40|" + addDays(TODAY, -1) + "|KF4", "ibu40|" + addDays(TODAY, -2) + "|KF4",
    ]);
    for (let i = 0; i < CASES; i++) {
      const kind = int(0, 9);
      if (kind <= 3) {
        // Persalinan baru sah, atau rusak satu sisi. pat2/ibu*
        // tanpa ANC; pat1 hanya tanggal UK wajar.
        const patientId = pick(["pat1", "pat2", `ibu${int(3, 62)}`]);
        const date = patientId === "pat1"
          ? addDays(HPHT, int(200, 280))
          : addDays(TODAY, -int(0, 300));
        const mins = i % 1440;
        const rec = delivery({
          id: `del${i}`, patientId, date,
          time: `${String(Math.floor(mins / 60)).padStart(2, "0")}:${String(mins % 60).padStart(2, "0")}`,
          babySex: pick(["L", "P"]), bb: 2000 + (i % 5000), pb: int(40, 58),
          apgar: `${int(5, 10)} / ${int(5, 10)}`,
          deliveryType: pick(["Spontan Normal (APN)", "Sungsang", "Rujuk"]),
          partograf: [
            { kala: "Kala I", time: "05:00", djj: String(int(110, 160)), kontraksi: "3x", pembukaan: String(int(0, 6)), penurunan: "4/5", td: "120/80" },
            { kala: "Kala II", time: "07:00", djj: String(int(110, 160)), kontraksi: "4x", pembukaan: "10", penurunan: "0/5", td: "120/80" },
          ],
        });
        const rusak = int(0, 12);
        let wajibTolak = false;
        if (rusak === 1) { rec.date = addDays(TODAY, int(1, 60)); wajibTolak = true; }
        if (rusak === 2) { rec.bb = pick([-100, 0, 100, 20000]); wajibTolak = true; }
        if (rusak === 3) { rec.pb = pick([0, 10, 100]); wajibTolak = true; }
        if (rusak === 4) { rec.apgar = `${int(11, 99)} / 9`; wajibTolak = true; }
        if (rusak === 5) { rec.patientId = "hantu"; wajibTolak = true; }
        if (rusak === 6) { rec.partograf[1].pembukaan = "15"; wajibTolak = true; }
        if (rusak === 7) { rec.partograf[0].pembukaan = "9"; rec.partograf[1].pembukaan = "4"; wajibTolak = true; }
        if (rusak === 8) { rec.partograf[0].djj = pick(["10", "999"]); wajibTolak = true; }
        if (rusak === 9) { rec.babySex = "X"; wajibTolak = true; }
        const r = await save((s) => s.deliveries.unshift(rec));
        if (wajibTolak && r.status === 200) throw new Error(`kasus ${i}: persalinan rusak ${rusak} diterima`);
        if (!wajibTolak && r.status !== 200) throw new Error(`kasus ${i}: persalinan sah ditolak: ${r.error}`);
      } else if (kind === 4) {
        // Edit persalinan acak yang sah: berat sah terima,
        // berat mustahil tolak.
        const target = pick(st.deliveries.filter((r: any) => !LEGACY.has(r.id)));
        const rusak = rnd() < 0.5;
        const r = await save((s) => {
          s.deliveries.find((x: any) => x.id === target.id).bb =
            rusak ? pick([-1, 0, 99999]) : int(2500, 4000);
        });
        if (rusak && r.status === 200) throw new Error(`kasus ${i}: edit berat mustahil diterima`);
        if (!rusak && r.status !== 200) throw new Error(`kasus ${i}: edit berat sah ditolak: ${r.error}`);
      } else if (kind <= 7) {
        // Nifas untuk ibu dengan persalinan tercatat: tanggal di
        // jendela tahap sah, atau rusak satu sisi.
        const mother = pick(st.deliveries.filter((d: any) =>
          !LEGACY.has(d.id) && daysBetween(d.date, TODAY) <= 42 && daysBetween(d.date, TODAY) >= 0));
        const maxDiff = daysBetween(mother.date, TODAY);
        // Tahap dari persalinan tercatat terakhir sebelum tanggal
        // kunjungan (aturan server), bukan hanya ibu terpilih.
        const stageAt = (date: string) => {
          const prior = st.deliveries
            .filter((d: any) => d.patientId === mother.patientId && !LEGACY.has(d.id) && d.date <= date)
            .sort((a: any, b: any) => b.date.localeCompare(a.date))[0];
          return stageForDiff(daysBetween(prior.date, date));
        };
        let date = addDays(mother.date, int(0, maxDiff));
        let stage = stageAt(date);
        // Hindari dobel ibu+tanggal+tahap dari kasus sah lain.
        let guard = 0;
        while (usedNifas.has(`${mother.patientId}|${date}|${stage}`) && guard++ < 50) {
          date = addDays(mother.date, int(0, maxDiff)); stage = stageAt(date);
        }
        if (usedNifas.has(`${mother.patientId}|${date}|${stage}`)) {
          // Semua tanggal jendela ibu ini sudah terisi: edit suhu
          // kunjungan sah yang ada saja.
          const target = st.nifasRecords.find((r: any) => !LEGACY.has(r.id));
          const r = await save((s) => {
            s.nifasRecords.find((x: any) => x.id === target.id).temp = (36 + rnd()).toFixed(1);
          });
          if (r.status !== 200) throw new Error(`kasus ${i}: edit suhu sah ditolak: ${r.error}`);
          continue;
        }
        const rec = nifas({
          id: `nf${i}`, patientId: mother.patientId, date, stage,
          temp: (36 + rnd()).toFixed(1),
          bbl: { name: "By Samaran", bb: String(int(2600, 5200)), pb: String(int(45, 58)), temp: (36.5 + rnd() * 0.8).toFixed(1), cord: "Bersih, kering", ikterus: "Tidak ada", menyusu: "Menyusu kuat" },
        });
        const rusak = int(0, 10);
        let wajibTolak = false;
        if (rusak === 1) { rec.stage = stage === "KF4" ? "KF1" : "KF4"; wajibTolak = true; }
        if (rusak === 2) { rec.temp = pick(["20", "99"]); wajibTolak = true; }
        if (rusak === 3) { rec.bbl.bb = pick(["-100", "0", "99999"]); wajibTolak = true; }
        if (rusak === 4) { rec.date = addDays(TODAY, int(1, 30)); wajibTolak = true; }
        if (rusak === 5) { rec.patientId = "hantu"; wajibTolak = true; }
        if (rusak === 6) { rec.td = "80/120"; wajibTolak = true; }
        if (rusak === 7) { rec.bbl.temp = pick(["20", "45"]); wajibTolak = true; }
        const r = await save((s) => s.nifasRecords.unshift(rec));
        if (wajibTolak && r.status === 200) throw new Error(`kasus ${i}: nifas rusak ${rusak} diterima`);
        if (!wajibTolak) {
          if (r.status !== 200) throw new Error(`kasus ${i}: nifas sah ditolak: ${r.error}`);
          usedNifas.add(`${rec.patientId}|${rec.date}|${rec.stage}`);
        }
      } else if (kind === 8) {
        // Nifas sebelum lahir: patKhusus hanya lahir TODAY.
        const r = await save((s) => s.nifasRecords.unshift(nifas({
          id: `nfB${i}`, patientId: "patKhusus", date: addDays(TODAY, -int(1, 30)),
        })));
        if (r.status === 200) throw new Error(`kasus ${i}: nifas sebelum lahir diterima`);
      } else {
        // Edit suhu nifas sah / mustahil.
        const target = pick(st.nifasRecords.filter((r: any) => !LEGACY.has(r.id)));
        const rusak = rnd() < 0.5;
        const r = await save((s) => {
          s.nifasRecords.find((x: any) => x.id === target.id).temp =
            rusak ? "99" : (36 + rnd()).toFixed(1);
        });
        if (rusak && r.status === 200) throw new Error(`kasus ${i}: edit suhu mustahil diterima`);
        if (!rusak && r.status !== 200) throw new Error(`kasus ${i}: edit suhu sah ditolak: ${r.error}`);
      }
    }
    console.log(`property persalinan+nifas: terima=${accepted} tolak=${rejected} persalinan=${st.deliveries.length} nifas=${st.nifasRecords.length}`);
    expect(accepted).toBeGreaterThan(CASES / 10);
    expect(rejected).toBeGreaterThan(CASES / 10);
  }, 300000);
});
