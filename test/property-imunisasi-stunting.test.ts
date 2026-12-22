// 100x property-checker imunisasi + stunting/KPSP (21 Des 2026,
// lanjutan kasir+stok, antrean+jadwal, persalinan+nifas, KB, ANC).
// Jalankan: bun test test/property-imunisasi-stunting.test.ts
// Invarian atas logika server ASLI (saveAppState, D1 tiruan, data
// samaran), catatan baru/berubah saja; warisan lama tak berubah
// tidak dikunci:
//   imunisasi: pasien nyata, tanggal sah tidak masa depan dan
//   tidak sebelum lahir, jam sah, vaksin dari daftar Data Induk,
//   umur anak tidak mustahil untuk vaksinnya (lantai longgar:
//   DPT/PCV mulai 4 minggu, OPV 2 minggu, IPV 8 minggu, MR 6
//   bulan, lanjutan 12 bulan, Hb0 tidak lewat 12 bulan, vaksin
//   anak tidak lewat 18 tahun, TT/Td tidak di bawah 10 tahun),
//   dosis sekeluarga berurutan jarak minimal 28 hari (lanjutan
//   minimal 90 hari sesudah dosis dasar terakhir tercatat),
//   tidak dobel pasien+vaksin yang sama selamanya kecuali TT/Td,
//   batch kedaluwarsa tidak tercatat diberikan dan batch nyata
//   terpotong persis satu vial (dijaga aturan stok), kontrol
//   berikutnya tidak sebelum imunisasi, ICD-10 daftar layar.
//   cold chain: tanggal sah tidak masa depan, waktu Pagi/Sore,
//   suhu angka masuk akal lemari (-30..40); di luar 2-8 tetap
//   tercatat apa adanya supaya waspada tampil, bukan ditolak.
//   KIPI: pasien nyata, tanggal sah tidak masa depan/sebelum
//   lahir, vaksin daftar Data Induk, gejala+tindakan wajib,
//   tidak dobel pasien+tanggal+vaksin+gejala.
//   stunting: anak nyata, tanggal sah tidak masa depan/sebelum
//   lahir, jenis kelamin L/P tersimpan, usia 0-60 bulan cocok
//   tanggal lahir, BB/TB masuk akal, Z-score BB/U TB/U BB/TB
//   sama hitung ulang tabel layar, status gizi/stunting sesuai
//   Z, tidak dobel anak+tanggal.
//   KPSP: anak nyata, tanggal sah, kelompok umur layar, jawaban
//   10 boolean tersimpan, skor sama jumlah Ya, kesimpulan sesuai
//   skor, kelompok tidak jauh dari umur anak, tidak dobel
//   anak+tanggal+kelompok.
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
const VACCINES = [
  "Hb0 (0-7 hari)", "BCG", "Polio Tetes 1 (OPV 1)", "Polio Tetes 2 (OPV 2)",
  "Polio Tetes 3 (OPV 3)", "Polio Tetes 4 (OPV 4)", "DPT-HB-Hib 1",
  "DPT-HB-Hib 2", "DPT-HB-Hib 3", "DPT-HB-Hib Lanjutan", "PCV 1", "PCV 2",
  "PCV 3", "IPV 1", "IPV 2", "MR (Campak Rubela)", "MR Lanjutan",
  "TT / Td Ibu Hamil",
];
// Cermin tabel WHO layar (data-ref.ts calcZScore).
const WHO_AGE = [
  [0, 3.3, 0.45, 3.2, 0.42, 49.9, 1.9, 49.1, 1.9],
  [1, 4.5, 0.55, 4.2, 0.52, 54.7, 2.0, 53.7, 2.0],
  [2, 5.6, 0.65, 5.1, 0.60, 58.4, 2.1, 57.1, 2.1],
  [3, 6.4, 0.72, 5.8, 0.68, 61.4, 2.2, 59.8, 2.2],
  [6, 7.9, 0.85, 7.3, 0.82, 67.6, 2.4, 65.7, 2.4],
  [9, 8.9, 0.92, 8.2, 0.90, 72.0, 2.5, 70.1, 2.5],
  [12, 9.6, 1.00, 8.9, 0.98, 75.7, 2.6, 74.0, 2.6],
  [18, 10.9, 1.15, 10.2, 1.12, 82.3, 2.9, 80.7, 2.9],
  [24, 12.2, 1.28, 11.5, 1.25, 87.8, 3.2, 86.4, 3.2],
  [36, 14.3, 1.55, 13.9, 1.52, 96.1, 3.7, 95.1, 3.7],
  [48, 16.3, 1.85, 16.1, 1.85, 103.3, 4.2, 102.7, 4.2],
  [60, 18.3, 2.15, 18.2, 2.20, 110.0, 4.6, 109.4, 4.7],
];
const WHO_WH = [
  [45, 2.4, 0.25, 2.5, 0.25], [50, 3.3, 0.32, 3.4, 0.32],
  [55, 4.5, 0.42, 4.5, 0.42], [60, 5.9, 0.52, 5.8, 0.52],
  [65, 7.2, 0.62, 7.0, 0.62], [70, 8.4, 0.72, 8.2, 0.72],
  [75, 9.5, 0.80, 9.2, 0.80], [80, 10.5, 0.88, 10.2, 0.88],
  [85, 11.6, 0.96, 11.3, 0.96], [90, 12.8, 1.05, 12.5, 1.05],
  [95, 14.0, 1.15, 13.7, 1.15], [100, 15.3, 1.25, 15.0, 1.25],
  [105, 16.7, 1.40, 16.5, 1.40], [110, 18.3, 1.55, 18.2, 1.55],
];
function interp(table: number[][], key: number): number[] {
  if (key <= table[0]![0]!) return table[0]!;
  if (key >= table[table.length - 1]![0]!) return table[table.length - 1]!;
  for (let i = 0; i < table.length - 1; i++) {
    const a = table[i]!, b = table[i + 1]!;
    if (key >= a[0]! && key <= b[0]!) {
      const t = (key - a[0]!) / (b[0]! - a[0]!);
      return a.map((v, idx) => v + t * (b[idx]! - v));
    }
  }
  return table[0]!;
}
function calcZ(sex: string, ageMonths: number, bb: number, tb: number) {
  const row = interp(WHO_AGE, Math.max(0, Math.min(60, ageMonths)));
  const boy = sex === "L";
  const zBBU = (bb - (boy ? row[1]! : row[3]!)) / (boy ? row[2]! : row[4]!);
  const zTBU = (tb - (boy ? row[5]! : row[7]!)) / (boy ? row[6]! : row[8]!);
  const wh = interp(WHO_WH, Math.max(45, Math.min(110, tb)));
  const zBBTB = (bb - (boy ? wh[1]! : wh[3]!)) / (boy ? wh[2]! : wh[4]!);
  return {
    zBBU: Number(zBBU.toFixed(2)), zTBU: Number(zTBU.toFixed(2)),
    zBBTB: Number(zBBTB.toFixed(2)),
    statusTBU: zTBU < -3 ? "Sangat Pendek (Severely Stunted)" : zTBU < -2 ? "Pendek (Stunted)" : zTBU <= 3 ? "Normal" : "Tinggi",
    statusBBU: zBBU < -3 ? "Berat Badan Sangat Kurang" : zBBU < -2 ? "Berat Badan Kurang" : zBBU <= 1 ? "Berat Badan Normal" : "Risiko Berat Badan Lebih",
    statusBBTB: zBBTB < -3 ? "Gizi Buruk (Severely Wasted)" : zBBTB < -2 ? "Gizi Kurang (Wasted)" : zBBTB <= 1 ? "Gizi Baik (Normal)" : zBBTB <= 2 ? "Berisiko Gizi Lebih" : zBBTB <= 3 ? "Gizi Lebih (Overweight)" : "Obesitas",
  };
}
const kpspStatus = (score: number) =>
  score >= 9 ? "Sesuai Umur (S)" : score >= 7
    ? "Meragukan (M), ulangi 2 minggu lagi" : "Penyimpangan (P), rujuk/intervensi";

let childSeq = 0;
function child(over: any = {}): any {
  childSeq++;
  return {
    id: `anak${childSeq}`, name: `Anak Samaran ${childSeq}`,
    noRM: `RM-2026-${String(1000 + childSeq)}`, phone: "081200000099",
    sex: childSeq % 2 ? "L" : "P", dob: "2025-06-01", ...over,
  };
}
function imun(over: any = {}): any {
  return {
    id: "imX", patientId: "anakA", date: "2026-12-01", time: "09:00",
    nextVisitDate: "", vaccines: [{ name: "BCG", batch: "" }], note: "",
    icd10: [{ code: "Z23", name: "Kebutuhan imunisasi terhadap penyakit tunggal", primary: true }],
    ...over,
  };
}
function stunting(over: any = {}): any {
  const r: any = {
    id: "stX", patientId: "anakA", date: TODAY, sex: "L",
    ageMonths: 18, bb: 10.9, tb: 82.3, ...over,
  };
  return { ...r, ...calcZ(r.sex === "P" ? "P" : "L", r.ageMonths, r.bb, r.tb), ...over.zOver };
}
function kpsp(over: any = {}): any {
  const answers = over.answers ?? Array.from({ length: 10 }, (_, i) => i < 9);
  const score = answers.filter(Boolean).length;
  return {
    id: "kpX", patientId: "anakA", date: TODAY, ageGroup: 18,
    answers, score, status: kpspStatus(score), ...over,
  };
}
function baseState(): any {
  const anakA = { id: "anakA", name: "Anak A Samaran", noRM: "RM-2026-0001", phone: "081200000001", sex: "L", dob: "2025-06-01" };
  const ibu = { id: "ibuA", name: "Ibu A Samaran", noRM: "RM-2026-0002", phone: "081200000002", sex: "P", dob: "2000-01-01" };
  return {
    settings: {
      practiceName: "TPMB Samaran", bidanName: "Bidan Samaran",
      schedule: "Senin - Sabtu, 08:00 - 20:00", tariffs: [], satusehat: {},
      vaccines: VACCINES.map((name, i) => ({ id: `v${i + 1}`, name })),
    },
    queueDisplay: { currentCall: null, history: [] },
    counters: { noRM: 1000, invoice: 0, queueByDate: {} },
    patients: [anakA, ibu], queues: [], invoices: [], deliveries: [],
    nifasRecords: [], kbRecords: [], ancRecords: [],
    immunizations: [
      // Warisan mustahil tak berubah: tidak boleh mengunci.
      imun({ id: "imLama", patientId: "hantu", date: "2025-02-30", vaccines: [{ name: "Vaksin Karangan", batch: "" }] }),
    ],
    coldChainLogs: [{ id: "ccLama", date: "2025-02-30", shift: "Tengah Malam", temp: 99 }],
    kipiRecords: [{ id: "kipiLama", patientId: "hantu", date: "2025-02-30", vaccine: "Karangan", symptoms: "", action: "" }],
    stuntingRecords: [{ id: "stLama", patientId: "hantu", date: "2025-02-30", ageMonths: 99, bb: -1, tb: 999, zBBU: 99, zTBU: 99, zBBTB: 99, statusBBU: "Normal", statusTBU: "Normal", statusBBTB: "Gizi Baik (Normal)" }],
    kpspRecords: [{ id: "kpspLama", patientId: "hantu", date: "2025-02-30", ageGroup: 99, answers: [true], score: 99, status: "Sesuai Umur (S)" }],
    pharmacyBatches: [
      { id: "batchBcg", name: "BCG", category: "Vaksin", batchNumber: "BCG-1", expiryDate: "2027-06-01", qty: 5, unit: "vial", price: 0 },
      { id: "batchExp", name: "MR (Campak Rubela)", category: "Vaksin", batchNumber: "MR-EXP", expiryDate: "2026-01-01", qty: 5, unit: "vial", price: 0 },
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
    headers: { "content-type": "application/json", origin: "https://uji.local", "cf-connecting-ip": `10.14.${Math.floor(++ipSeq / 250) % 250}.${ipSeq % 250}` },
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
const LEGACY = new Set(["imLama", "ccLama", "kipiLama", "stLama", "kpspLama"]);
function checkInvariants(st: any, label: string) {
  const patients = new Map(st.patients.map((p: any) => [p.id, p]));
  const doseSeen = new Set<string>();
  for (const r of st.immunizations) {
    if (LEGACY.has(r.id)) continue;
    if (!patients.has(r.patientId)) throw new Error(`${label}: imunisasi pasien hantu ${r.id}`);
    if (!(r.date <= TODAY)) throw new Error(`${label}: imunisasi masa depan ${r.id}`);
    for (const v of r.vaccines) {
      if (!VACCINES.includes(v.name)) throw new Error(`${label}: vaksin karangan ${v.name}`);
      if (v.name !== "TT / Td Ibu Hamil") {
        const k = `${r.patientId}|${v.name}`;
        if (doseSeen.has(k)) throw new Error(`${label}: dosis dobel ${k}`);
        doseSeen.add(k);
      }
    }
    if (r.nextVisitDate && r.nextVisitDate < r.date) throw new Error(`${label}: kontrol sebelum imunisasi ${r.id}`);
  }
  for (const c of st.coldChainLogs) {
    if (LEGACY.has(c.id)) continue;
    if (!["Pagi", "Sore"].includes(c.shift)) throw new Error(`${label}: shift cold chain ${c.shift}`);
    if (!(c.temp >= -30 && c.temp <= 40)) throw new Error(`${label}: suhu cold chain mustahil ${c.temp}`);
    if (!(c.date <= TODAY)) throw new Error(`${label}: cold chain masa depan`);
  }
  for (const k of st.kipiRecords) {
    if (LEGACY.has(k.id)) continue;
    if (!patients.has(k.patientId)) throw new Error(`${label}: KIPI pasien hantu`);
    if (!VACCINES.includes(k.vaccine)) throw new Error(`${label}: KIPI vaksin karangan`);
    if (!k.symptoms || !k.action) throw new Error(`${label}: KIPI kosong`);
  }
  const stSeen = new Set<string>();
  for (const r of st.stuntingRecords) {
    if (LEGACY.has(r.id)) continue;
    if (!patients.has(r.patientId)) throw new Error(`${label}: stunting anak hantu`);
    const z = calcZ(r.sex, r.ageMonths, r.bb, r.tb);
    for (const f of ["zBBU", "zTBU", "zBBTB", "statusBBU", "statusTBU", "statusBBTB"] as const) {
      if (r[f] !== z[f]) throw new Error(`${label}: stunting ${f} ${r[f]} != ${z[f]} ${r.id}`);
    }
    const k = `${r.patientId}|${r.date}`;
    if (stSeen.has(k)) throw new Error(`${label}: stunting dobel ${k}`);
    stSeen.add(k);
  }
  for (const r of st.kpspRecords ?? []) {
    if (LEGACY.has(r.id)) continue;
    if (!patients.has(r.patientId)) throw new Error(`${label}: KPSP anak hantu`);
    if (!Array.isArray(r.answers) || r.answers.length !== 10) throw new Error(`${label}: KPSP jawaban bukan 10`);
    const score = r.answers.filter(Boolean).length;
    if (r.score !== score) throw new Error(`${label}: KPSP skor ${r.score} != ${score}`);
    if (r.status !== kpspStatus(score)) throw new Error(`${label}: KPSP status ${r.status}`);
  }
}

describe("100x property imunisasi + stunting/KPSP, 5000 kasus acak", () => {
  test("invarian pegang, rusak ditolak utuh, warisan tidak mengunci", async () => {
    const { env, store } = fakeEnv(baseState());
    const setup = await call(env, "setupFirstPin", { pin: "246810" });
    expect(setup.status).toBe(200);
    const token = setup.result.token as string;
    const rnd = mulberry32(20261226);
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
    const newChild = (dob: string, sex = "L") => child({ dob, sex });
    // Anak baru + satu catatan imunisasi sah.
    const imunSah = async (label: string, dob: string, date: string, names: string[]) => {
      const c = newChild(dob);
      await pastiTerima(label, (s) => {
        s.patients.push(c);
        s.immunizations.unshift(imun({
          id: `im${++seq}`, patientId: c.id, date,
          vaccines: names.map((name) => ({ name, batch: "" })),
        }));
      });
      return c;
    };

    // Warisan lama: edit catatan saja tetap jalan.
    await pastiTerima("edit note imunisasi warisan", (s) => {
      s.immunizations.find((r: any) => r.id === "imLama").note = "koreksi";
    });

    // --- Imunisasi rusak ---
    await pastiTolak("imunisasi pasien hantu", (s) => s.immunizations.unshift(imun({ id: "imP1", patientId: "hantu" })));
    await pastiTolak("imunisasi masa depan", (s) => s.immunizations.unshift(imun({ id: "imP2", date: addDays(TODAY, 1) })));
    await pastiTolak("imunisasi tanggal rusak", (s) => s.immunizations.unshift(imun({ id: "imP3", date: "2026-02-30" })));
    await pastiTolak("imunisasi jam rusak", (s) => s.immunizations.unshift(imun({ id: "imP4", time: "25:99" })));
    await pastiTolak("imunisasi sebelum lahir", (s) => s.immunizations.unshift(imun({ id: "imP5", date: "2025-05-31" })));
    await pastiTolak("vaksin karangan", (s) => s.immunizations.unshift(imun({ id: "imP6", vaccines: [{ name: "Vaksin Ajaib", batch: "" }] })));
    await pastiTolak("vaksin kosong", (s) => s.immunizations.unshift(imun({ id: "imP7", vaccines: [] })));
    await pastiTolak("kontrol sebelum imunisasi", (s) => s.immunizations.unshift(imun({ id: "imP8", nextVisitDate: "2026-11-01" })));
    await pastiTolak("ICD imunisasi karangan", (s) => s.immunizations.unshift(imun({
      id: "imP9", icd10: [{ code: "X99.9", name: "Karangan", primary: true }],
    })));
    // Umur mustahil per vaksin (lantai longgar).
    const umurTolak = async (label: string, dob: string, date: string, name: string) => {
      const c = newChild(dob);
      await pastiTolak(label, (s) => {
        s.patients.push(c);
        s.immunizations.unshift(imun({ id: `imU${++seq}`, patientId: c.id, date, vaccines: [{ name, batch: "" }] }));
      });
    };
    await umurTolak("MR umur 5 bulan", "2026-07-01", "2026-12-01", "MR (Campak Rubela)");
    await umurTolak("DPT umur 2 minggu", "2026-11-15", "2026-11-29", "DPT-HB-Hib 1");
    await umurTolak("IPV umur 1 bulan", "2026-11-01", "2026-12-01", "IPV 1");
    await umurTolak("MR lanjutan umur 10 bulan", "2026-02-01", "2026-12-01", "MR Lanjutan");
    await umurTolak("Hb0 umur 2 tahun", "2024-12-01", "2026-12-01", "Hb0 (0-7 hari)");
    await umurTolak("BCG umur 30 tahun", "1996-12-01", "2026-12-01", "BCG");
    await umurTolak("TT umur 5 tahun", "2021-12-01", "2026-12-01", "TT / Td Ibu Hamil");
    // Batas persis diterima.
    await imunSah("MR tepat 6 bulan", "2026-06-01", "2026-12-01", ["MR (Campak Rubela)"]);
    await imunSah("DPT tepat 4 minggu", "2026-11-03", "2026-12-01", ["DPT-HB-Hib 1"]);
    await imunSah("Hb0 hari lahir", "2026-12-01", "2026-12-01", ["Hb0 (0-7 hari)", "BCG", "Polio Tetes 1 (OPV 1)"].slice(0, 2));
    await imunSah("TT ibu dewasa", "2000-01-01", "2026-12-01", ["TT / Td Ibu Hamil"]);
    // Dobel dosis selamanya + jarak sekeluarga.
    const cDpt = await imunSah("DPT1 pertama", "2026-09-01", "2026-11-01", ["DPT-HB-Hib 1"]);
    await pastiTolak("DPT1 dobel tanggal lain", (s) => s.immunizations.unshift(imun({
      id: "imDup1", patientId: cDpt.id, date: "2026-12-01", vaccines: [{ name: "DPT-HB-Hib 1", batch: "" }],
    })));
    await pastiTolak("DPT2 jarak 20 hari", (s) => s.immunizations.unshift(imun({
      id: "imDup2", patientId: cDpt.id, date: "2026-11-21", vaccines: [{ name: "DPT-HB-Hib 2", batch: "" }],
    })));
    await pastiTolak("DPT2 sebelum DPT1", (s) => s.immunizations.unshift(imun({
      id: "imDup3", patientId: cDpt.id, date: "2026-10-01", vaccines: [{ name: "DPT-HB-Hib 2", batch: "" }],
    })));
    await pastiTerima("DPT2 jarak tepat 28 hari", (s) => s.immunizations.unshift(imun({
      id: "imDpt2", patientId: cDpt.id, date: "2026-11-29", vaccines: [{ name: "DPT-HB-Hib 2", batch: "" }],
    })));
    await pastiTolak("DPT lanjutan 30 hari sesudah DPT2 tanpa DPT3 tercatat jarak rapat", (s) => s.immunizations.unshift(imun({
      id: "imDup4", patientId: cDpt.id, date: "2026-12-20", vaccines: [{ name: "DPT-HB-Hib Lanjutan", batch: "" }],
    })));
    // TT boleh berulang.
    await pastiTerima("TT ibuA pertama", (s) => s.immunizations.unshift(imun({
      id: "imTt1", patientId: "ibuA", date: "2026-11-01", vaccines: [{ name: "TT / Td Ibu Hamil", batch: "" }],
    })));
    await pastiTerima("TT ibuA kedua", (s) => s.immunizations.unshift(imun({
      id: "imTt2", patientId: "ibuA", date: "2026-12-01", vaccines: [{ name: "TT / Td Ibu Hamil", batch: "" }],
    })));
    // Batch nyata terpotong persis; kedaluwarsa ditolak.
    const cBcg = newChild("2026-11-01");
    await pastiTerima("BCG batch nyata terpotong", (s) => {
      s.patients.push(cBcg);
      const b = s.pharmacyBatches.find((x: any) => x.id === "batchBcg");
      b.qty = 4;
      s.stockMovements.unshift({
        id: "movBcg1", itemName: "BCG", batchNumber: "BCG-1", batchId: "batchBcg",
        type: "keluar", qtyChange: -1, balanceAfter: 4,
        note: `Imunisasi BCG untuk ${cBcg.name} (${cBcg.noRM})`, ref: cBcg.id,
        date: "2026-12-01",
      });
      s.immunizations.unshift(imun({
        id: "imBcgBatch", patientId: cBcg.id, date: "2026-12-01",
        vaccines: [{ name: "BCG", batch: "BCG-1" }],
      }));
    });
    const cMr = newChild("2026-01-01");
    await pastiTolak("MR batch kedaluwarsa", (s) => {
      s.patients.push(cMr);
      s.immunizations.unshift(imun({
        id: "imMrExp", patientId: cMr.id, date: "2026-12-01",
        vaccines: [{ name: "MR (Campak Rubela)", batch: "MR-EXP" }],
      }));
    });

    // --- Cold chain ---
    await pastiTerima("cold chain normal", (s) => s.coldChainLogs.unshift(
      { id: "cc1", date: TODAY, shift: "Pagi", temp: 4.5 }));
    await pastiTerima("cold chain waspada tetap tercatat", (s) => s.coldChainLogs.unshift(
      { id: "cc2", date: TODAY, shift: "Sore", temp: 12 }));
    await pastiTerima("cold chain batas 2 dan 8", (s) => {
      s.coldChainLogs.unshift({ id: "cc3", date: addDays(TODAY, -1), shift: "Pagi", temp: 2 });
      s.coldChainLogs.unshift({ id: "cc4", date: addDays(TODAY, -1), shift: "Sore", temp: 8 });
    });
    await pastiTolak("cold chain suhu mustahil", (s) => s.coldChainLogs.unshift(
      { id: "ccP1", date: TODAY, shift: "Pagi", temp: 99 }));
    await pastiTolak("cold chain shift karangan", (s) => s.coldChainLogs.unshift(
      { id: "ccP2", date: TODAY, shift: "Tengah Malam", temp: 4 }));
    await pastiTolak("cold chain masa depan", (s) => s.coldChainLogs.unshift(
      { id: "ccP3", date: addDays(TODAY, 1), shift: "Pagi", temp: 4 }));
    await pastiTolak("cold chain suhu teks", (s) => s.coldChainLogs.unshift(
      { id: "ccP4", date: TODAY, shift: "Pagi", temp: "dingin" }));

    // --- KIPI ---
    await pastiTerima("KIPI sah", (s) => s.kipiRecords.unshift({
      id: "kipi1", patientId: "anakA", date: "2026-12-02", vaccine: "BCG",
      symptoms: "Bengkak lokal", action: "Ringan - kompres",
    }));
    await pastiTolak("KIPI pasien hantu", (s) => s.kipiRecords.unshift({
      id: "kipiP1", patientId: "hantu", date: TODAY, vaccine: "BCG", symptoms: "Demam", action: "Parasetamol",
    }));
    await pastiTolak("KIPI masa depan", (s) => s.kipiRecords.unshift({
      id: "kipiP2", patientId: "anakA", date: addDays(TODAY, 1), vaccine: "BCG", symptoms: "Demam", action: "Parasetamol",
    }));
    await pastiTolak("KIPI vaksin karangan", (s) => s.kipiRecords.unshift({
      id: "kipiP3", patientId: "anakA", date: TODAY, vaccine: "Ajaib", symptoms: "Demam", action: "Parasetamol",
    }));
    await pastiTolak("KIPI gejala kosong", (s) => s.kipiRecords.unshift({
      id: "kipiP4", patientId: "anakA", date: TODAY, vaccine: "BCG", symptoms: "  ", action: "Parasetamol",
    }));
    await pastiTolak("KIPI dobel persis", (s) => s.kipiRecords.unshift({
      id: "kipiP5", patientId: "anakA", date: "2026-12-02", vaccine: "BCG",
      symptoms: "Bengkak lokal", action: "Ringan - kompres",
    }));

    // --- Stunting ---
    await pastiTerima("stunting sah anakA", (s) => s.stuntingRecords.unshift(stunting({ id: "st1" })));
    await pastiTolak("stunting dobel anak tanggal", (s) => s.stuntingRecords.unshift(stunting({ id: "stDup" })));
    await pastiTolak("stunting anak hantu", (s) => s.stuntingRecords.unshift(stunting({ id: "stP1", patientId: "hantu" })));
    await pastiTolak("stunting masa depan", (s) => s.stuntingRecords.unshift(stunting({
      id: "stP2", date: addDays(TODAY, 1),
    })));
    await pastiTolak("stunting Z disamarkan normal", (s) => {
      const r = stunting({ id: "stP3", date: addDays(TODAY, -30), ageMonths: 17, bb: 7, tb: 70 });
      r.zTBU = 0; r.statusTBU = "Normal";
      s.stuntingRecords.unshift(r);
    });
    await pastiTolak("stunting status disamarkan", (s) => {
      const r = stunting({ id: "stP4", date: addDays(TODAY, -31), ageMonths: 17, bb: 7, tb: 70 });
      r.statusTBU = "Normal";
      s.stuntingRecords.unshift(r);
    });
    await pastiTolak("stunting BB mustahil", (s) => s.stuntingRecords.unshift(stunting({
      id: "stP5", date: addDays(TODAY, -32), bb: -1,
    })));
    await pastiTolak("stunting TB mustahil", (s) => s.stuntingRecords.unshift(stunting({
      id: "stP6", date: addDays(TODAY, -33), tb: 300,
    })));
    await pastiTolak("stunting usia lewat 60", (s) => s.stuntingRecords.unshift(stunting({
      id: "stP7", date: addDays(TODAY, -34), ageMonths: 61,
    })));
    await pastiTolak("stunting usia tidak cocok lahir", (s) => s.stuntingRecords.unshift(stunting({
      id: "stP8", date: addDays(TODAY, -35), ageMonths: 3,
    })));
    await pastiTolak("stunting jenis kelamin karangan", (s) => {
      const r = stunting({ id: "stP9", date: addDays(TODAY, -36) });
      r.sex = "X";
      s.stuntingRecords.unshift(r);
    });
    // Sapu Z: tiap kelompok umur tabel, dua jenis kelamin, nilai median.
    for (const row of WHO_AGE) {
      for (const sex of ["L", "P"] as const) {
        const c = newChild(addDays(TODAY, -Math.round(row[0]! * 30.44)), sex);
        const bb = sex === "L" ? row[1]! : row[3]!;
        const tb = sex === "L" ? row[5]! : row[7]!;
        await pastiTerima(`Z median ${sex} ${row[0]}bln`, (s) => {
          s.patients.push(c);
          s.stuntingRecords.unshift(stunting({
            id: `stZ${++seq}`, patientId: c.id, sex, ageMonths: row[0], bb, tb,
          }));
        });
      }
    }

    // Median + 1 SD: Z wajib tepat 1, menangkap tabel SD berubah.
    for (const row of WHO_AGE) {
      for (const sex of ["L", "P"] as const) {
        const c = newChild(addDays(TODAY, -Math.round(row[0]! * 30.44)), sex);
        const bb = (sex === "L" ? row[1]! + row[2]! : row[3]! + row[4]!);
        const tb = (sex === "L" ? row[5]! + row[6]! : row[7]! + row[8]!);
        await pastiTerima(`Z median+SD ${sex} ${row[0]}bln`, (s) => {
          s.patients.push(c);
          s.stuntingRecords.unshift(stunting({
            id: `stZS${++seq}`, patientId: c.id, sex, ageMonths: row[0],
            bb: Math.round(bb * 100) / 100, tb: Math.round(tb * 100) / 100,
          }));
        });
      }
    }
    // Batas status Z persis (umur 12 bulan L: BB med 9,6 SD 1;
    // TB med 75,7 SD 2,6).
    for (const [bb, tb] of [
      [6.6, 67.9], [7.6, 70.5], [10.6, 83.5], [9.6, 86.1], [5.6, 65.3],
    ] as const) {
      const c = newChild(addDays(TODAY, -365), "L");
      await pastiTerima(`Z batas bb${bb} tb${tb}`, (s) => {
        s.patients.push(c);
        s.stuntingRecords.unshift(stunting({
          id: `stZB${++seq}`, patientId: c.id, sex: "L", ageMonths: 12, bb, tb,
        }));
      });
    }

    // --- KPSP ---
    await pastiTerima("KPSP sah skor 9", (s) => s.kpspRecords.unshift(kpsp({ id: "kpsp1" })));
    await pastiTolak("KPSP dobel anak tanggal kelompok", (s) => s.kpspRecords.unshift(kpsp({ id: "kpspDup" })));
    await pastiTolak("KPSP skor disamarkan", (s) => {
      const r = kpsp({ id: "kpspP1", date: addDays(TODAY, -10), answers: Array.from({ length: 10 }, (_, i) => i < 4) });
      r.score = 10; r.status = "Sesuai Umur (S)";
      s.kpspRecords.unshift(r);
    });
    await pastiTolak("KPSP status disamarkan", (s) => {
      const r = kpsp({ id: "kpspP2", date: addDays(TODAY, -11), answers: Array.from({ length: 10 }, (_, i) => i < 4) });
      r.status = "Sesuai Umur (S)";
      s.kpspRecords.unshift(r);
    });
    await pastiTolak("KPSP jawaban bukan 10", (s) => s.kpspRecords.unshift(kpsp({
      id: "kpspP3", date: addDays(TODAY, -12), answers: [true, true, true],
    })));
    await pastiTolak("KPSP belum dinilai skor 0", (s) => s.kpspRecords.unshift(kpsp({
      id: "kpspP4", date: addDays(TODAY, -13), answers: Array(10).fill(false),
    })));
    await pastiTolak("KPSP kelompok karangan", (s) => s.kpspRecords.unshift(kpsp({
      id: "kpspP5", date: addDays(TODAY, -14), ageGroup: 15,
    })));
    await pastiTolak("KPSP kelompok jauh dari umur", (s) => s.kpspRecords.unshift(kpsp({
      id: "kpspP6", date: addDays(TODAY, -15), ageGroup: 60,
    })));
    await pastiTolak("KPSP anak hantu", (s) => s.kpspRecords.unshift(kpsp({
      id: "kpspP7", patientId: "hantu", date: addDays(TODAY, -16),
    })));
    for (const score of [1, 6, 7, 8, 9, 10]) {
      const c = newChild("2025-06-01");
      await pastiTerima(`KPSP skor ${score}`, (s) => {
        s.patients.push(c);
        s.kpspRecords.unshift(kpsp({
          id: `kpspS${score}`, patientId: c.id,
          answers: Array.from({ length: 10 }, (_, i) => i < score),
        }));
      });
    }

    // Edit satu kolom catatan sah jadi rusak.
    await pastiTolak("edit tanggal imunisasi masa depan", (s) => {
      s.immunizations.find((x: any) => x.id === "imTt1").date = addDays(TODAY, 3);
    });
    await pastiTolak("edit jam imunisasi saja rusak", (s) => {
      s.immunizations.find((x: any) => x.id === "imTt1").time = "25:99";
    });
    await pastiTolak("edit kontrol imunisasi saja sebelum tanggal", (s) => {
      s.immunizations.find((x: any) => x.id === "imTt1").nextVisitDate = "2026-10-01";
    });
    await pastiTolak("edit vaksin jadi karangan", (s) => {
      s.immunizations.find((x: any) => x.id === "imTt1").vaccines = [{ name: "Ajaib", batch: "" }];
    });
    await pastiTolak("edit Z stunting saja", (s) => {
      s.stuntingRecords.find((x: any) => x.id === "st1").zTBU = 5;
    });
    await pastiTolak("edit tanggal stunting saja masa depan", (s) => {
      s.stuntingRecords.find((x: any) => x.id === "st1").date = addDays(TODAY, 3);
    });
    await pastiTolak("edit zBBTB stunting saja", (s) => {
      s.stuntingRecords.find((x: any) => x.id === "st1").zBBTB = 5;
    });
    await pastiTolak("edit BB stunting tanpa Z", (s) => {
      s.stuntingRecords.find((x: any) => x.id === "st1").bb = 20;
    });
    await pastiTolak("edit skor KPSP saja", (s) => {
      s.kpspRecords.find((x: any) => x.id === "kpsp1").score = 10;
    });
    await pastiTolak("edit suhu cold chain mustahil", (s) => {
      s.coldChainLogs.find((x: any) => x.id === "cc1").temp = 99;
    });
    await pastiTerima("edit note imunisasi sah", (s) => {
      s.immunizations.find((x: any) => x.id === "imTt1").note = "lengan kiri";
    });

    // --- Kasus acak ---
    const CASES = Number(process.env.PROPERTY_CASES ?? 5000);
    const childVaccines: [string, number, number][] = [
      // nama, umur minimal hari, umur maksimal hari
      ["Hb0 (0-7 hari)", 0, 365], ["BCG", 0, 6570],
      ["Polio Tetes 1 (OPV 1)", 14, 6570], ["DPT-HB-Hib 1", 28, 6570],
      ["PCV 1", 28, 6570], ["IPV 1", 56, 6570],
      ["MR (Campak Rubela)", 183, 6570], ["MR Lanjutan", 365, 6570],
      ["DPT-HB-Hib Lanjutan", 365, 6570],
    ];
    const usedCold = new Set([
      `${TODAY}|Pagi`, `${TODAY}|Sore`,
      `${addDays(TODAY, -1)}|Pagi`, `${addDays(TODAY, -1)}|Sore`,
    ]);
    for (let i = 0; i < CASES; i++) {
      const kind = int(0, 9);
      const rusak = int(0, 9);
      let wajibTolak = rusak >= 7;
      if (kind <= 3) {
        const [name, minAge, maxAge] = pick(childVaccines);
        const ageDays = int(minAge, Math.min(maxAge, 2000));
        const date = addDays(TODAY, -int(0, 300));
        const c = newChild(addDays(date, -ageDays), pick(["L", "P"]));
        const rec = imun({
          id: `imR${i}`, patientId: c.id, date,
          vaccines: [{ name, batch: "" }],
          nextVisitDate: addDays(date, int(0, 60)),
        });
        if (rusak === 7) rec.patientId = "hantu";
        if (rusak === 8) rec.vaccines = [{ name: "Vaksin Karangan", batch: "" }];
        if (rusak === 9) rec.date = addDays(TODAY, int(1, 30));
        const r = await save((s) => { s.patients.push(c); s.immunizations.unshift(rec); });
        if (wajibTolak && r.status === 200) throw new Error(`kasus ${i}: imunisasi rusak ${rusak} diterima`);
        if (!wajibTolak && r.status !== 200) throw new Error(`kasus ${i}: imunisasi sah ditolak: ${r.error}`);
      } else if (kind <= 5) {
        const ageMonths = int(0, 60);
        const date = addDays(TODAY, -int(0, 60));
        const sex = pick(["L", "P"]);
        const c = newChild(addDays(date, -Math.round(ageMonths * 30.44)), sex);
        const row = interp(WHO_AGE, ageMonths);
        const bb = Math.round(((sex === "L" ? row[1]! : row[3]!) + (rnd() - 0.5) * 2) * 10) / 10;
        const tb = Math.round(((sex === "L" ? row[5]! : row[7]!) + (rnd() - 0.5) * 6) * 10) / 10;
        const rec = stunting({ id: `stR${i}`, patientId: c.id, date, sex, ageMonths, bb, tb });
        if (rusak === 7) { if (rec.zTBU === 0) wajibTolak = false; rec.zTBU = 0; }
        if (rusak === 8) { if (rec.statusTBU === "Normal") wajibTolak = false; rec.statusTBU = "Normal"; }
        if (rusak === 9) rec.bb = -5;
        const r = await save((s) => { s.patients.push(c); s.stuntingRecords.unshift(rec); });
        if (wajibTolak && r.status === 200) throw new Error(`kasus ${i}: stunting rusak ${rusak} diterima`);
        if (!wajibTolak && r.status !== 200) throw new Error(`kasus ${i}: stunting sah ditolak: ${r.error}`);
      } else if (kind <= 7) {
        const group = pick([3, 6, 9, 12, 18, 24, 36, 48, 60]);
        const date = addDays(TODAY, -int(0, 30));
        const c = newChild(addDays(date, -Math.round(group * 30.44)));
        const score = int(1, 10);
        const rec = kpsp({
          id: `kpspR${i}`, patientId: c.id, date, ageGroup: group,
          answers: Array.from({ length: 10 }, (_, j) => j < score),
        });
        if (rusak === 7) rec.score = 10;
        if (rusak === 8) rec.status = "Sesuai Umur (S)";
        if (rusak === 9) rec.ageGroup = 15;
        // Skor 10/status S yang memang benar bukan rusak.
        if ((rusak === 7 && score === 10) || (rusak === 8 && score >= 9)) wajibTolak = false;
        const r = await save((s) => { s.patients.push(c); s.kpspRecords.unshift(rec); });
        if (wajibTolak && r.status === 200) throw new Error(`kasus ${i}: KPSP rusak ${rusak} diterima`);
        if (!wajibTolak && r.status !== 200) throw new Error(`kasus ${i}: KPSP sah ditolak: ${r.error}`);
      } else if (kind === 8) {
        const rec = {
          id: `ccR${i}`, date: addDays(TODAY, -int(0, 365)),
          shift: pick(["Pagi", "Sore"]), temp: Math.round((rnd() * 14 - 2) * 10) / 10,
        };
        if (rusak === 7) rec.temp = 99;
        if (rusak === 8) rec.shift = "Malam";
        if (rusak === 9) rec.date = addDays(TODAY, 5);
        // Satu log per tanggal+waktu: tabrakan kunci wajib ditolak.
        if (usedCold.has(`${rec.date}|${rec.shift}`)) wajibTolak = true;
        const r = await save((s) => s.coldChainLogs.unshift(rec));
        if (r.status === 200) usedCold.add(`${rec.date}|${rec.shift}`);
        if (wajibTolak && r.status === 200) throw new Error(`kasus ${i}: cold chain rusak ${rusak} diterima`);
        if (!wajibTolak && r.status !== 200) throw new Error(`kasus ${i}: cold chain sah ditolak: ${r.error}`);
      } else {
        const c = newChild(addDays(TODAY, -int(30, 1000)));
        const rec = {
          id: `kipiR${i}`, patientId: c.id, date: addDays(TODAY, -int(0, 30)),
          vaccine: pick(VACCINES.slice(0, 17)), symptoms: `Gejala ${i}`,
          action: "Ringan - observasi",
        };
        if (rusak === 7) rec.patientId = "hantu";
        if (rusak === 8) rec.vaccine = "Karangan";
        if (rusak === 9) rec.symptoms = "";
        const r = await save((s) => { s.patients.push(c); s.kipiRecords.unshift(rec); });
        if (wajibTolak && r.status === 200) throw new Error(`kasus ${i}: KIPI rusak ${rusak} diterima`);
        if (!wajibTolak && r.status !== 200) throw new Error(`kasus ${i}: KIPI sah ditolak: ${r.error}`);
      }
    }
    console.log(`property imunisasi stunting: terima=${accepted} tolak=${rejected}`);
    expect(accepted).toBeGreaterThan(CASES / 10);
    expect(rejected).toBeGreaterThan(CASES / 10);
    // 5.000 kasus state membesar di CPU bersama bisa melewati
    // 300 detik tanpa kegagalan invarian (22 Des 2026).
  }, 900000);
});
