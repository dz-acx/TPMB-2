// 100x property-checker Workstation SOAP + e-resep + Baby Spa &
// Home Care (21 Des 2026, lanjutan lab/USG/IVA).
// Jalankan: bun test test/property-soap-wellness.test.ts
// Invarian atas logika server ASLI (saveAppState, D1 tiruan, data
// samaran), catatan baru/berubah saja; warisan lama tak berubah
// dan edit teks bebas O/A/P/notes tidak dikunci:
//   soap: pasien nyata, tanggal sah tidak masa depan/sebelum
//   lahir, keluhan S wajib, TTV masuk akal (TD sys>dia, SpO2
//   50-100, suhu 30-45), IMT cocok BB/TB + kategori, ICD-10
//   daftar 164 nama cocok tepat satu utama bila diisi, item
//   resep nama+dosis wajib qty bulat 1-1000 harga tak negatif,
//   resep bukan luar wajib e-resep farmasi item sama, resep
//   luar tanpa e-resep, tidak dobel pasien+tanggal+keluhan.
//   e-resep: pasien+kunjungan SOAP sama, status menunggu/
//   diserahkan, diserahkan wajib rincian cocok item, batch
//   nyata belum kedaluwarsa saat diserahkan, mutasi stok keluar
//   ber-ref e-resep total persis jumlah resep.
//   wellness: pasien nyata, tanggal sah, layanan daftar tarif
//   Wellness/Home Care, lokasi pilihan layar, tarif tidak di
//   atas daftar (diskon boleh), durasi 5-480, terapis wajib,
//   layanan bayi umur <10 tahun, pijat laktasi >=10 tahun,
//   kunjungan rumah alamat pasien tercatat, tidak dobel
//   pasien+tanggal+layanan+lokasi.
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
const ICD: Record<string, string> = {
  "Z00.0": "Pemeriksaan medis umum",
  "Z34.9": "Pengawasan kehamilan normal, tidak spesifik",
  "J06.9": "Infeksi saluran pernapasan akut atas, tidak spesifik",
  "R50.9": "Demam, tidak spesifik",
  "D50.9": "Anemia defisiensi besi, tidak spesifik",
};
const SERVICES: Record<string, number> = {
  "Baby Spa": 120000, "Pijat Bayi": 75000,
  "Pijat Laktasi / Oksitosin": 100000, "Cukur Bayi": 60000,
  "Tindik Telinga Bayi": 75000, "Home Care Ibu / Bayi": 150000,
};
const imtOf = (bb: number, tb: number) => {
  const imt = bb / Math.pow(tb / 100, 2);
  const cat = imt < 18.5 ? "Kurus" : imt < 25 ? "Normal" : imt < 30 ? "Gemuk" : "Obesitas";
  return `${imt.toFixed(1)} (${cat})`;
};
function visitRec(over: any = {}): any {
  return {
    id: "visX", patientId: "ibuA", date: "2026-12-01", time: "09:00",
    ttv: { sys: "120", dia: "80", hr: "80", rr: "20", temp: "36.5", spo2: "98", bb: "55", tb: "158", imt: imtOf(55, 158), lila: "24.5" },
    subjective: "Pusing sejak kemarin", objective: "Keadaan umum baik",
    icd10: [{ code: "Z00.0", name: ICD["Z00.0"], primary: true }],
    assessment: "", plan: "Kontrol bila keluhan menetap",
    isExternalRx: false, rxItems: [], ...over,
  };
}
function erxRec(over: any = {}): any {
  return {
    id: "erxX", visitId: "visX", patientId: "ibuA", date: "2026-12-01",
    time: "09:00",
    items: [{ name: "Paracetamol 500 mg", dose: "3x1 sesudah makan", qty: 10, price: 500 }],
    status: "menunggu", dispensedAt: null, dispensedDetail: [], ...over,
  };
}
function wlRec(over: any = {}): any {
  return {
    id: "wlX", patientId: "bayiA", date: "2026-12-01",
    serviceName: "Baby Spa", location: "Di Praktik (Ruang Baby Spa)",
    price: 120000, duration: 45, therapist: "Bidan Samaran", notes: "",
    ...over,
  };
}
function baseState(): any {
  return {
    settings: {
      practiceName: "TPMB Samaran", bidanName: "Bidan Samaran",
      schedule: "Senin - Sabtu, 08:00 - 20:00",
      tariffs: Object.entries(SERVICES).map(([name, price], i) => ({
        id: `t${12 + i}`, name, category: "Wellness / Home Care", price,
      })),
      satusehat: {}, vaccines: [],
    },
    queueDisplay: { currentCall: null, history: [] },
    counters: { noRM: 1000, invoice: 0, queueByDate: {} },
    patients: [
      { id: "ibuA", name: "Ibu A Samaran", noRM: "RM-2026-0001", phone: "081200000001", sex: "P", dob: "2000-01-01", address: "Jl. Samaran 1" },
      { id: "ibuB", name: "Ibu B Samaran", noRM: "RM-2026-0002", phone: "081200000002", sex: "P", dob: "1998-05-05", address: "" },
      { id: "bayiA", name: "Bayi A Samaran", noRM: "RM-2026-0003", phone: "081200000003", sex: "L", dob: "2026-06-01", address: "Jl. Samaran 3" },
      { id: "anakA", name: "Anak A Samaran", noRM: "RM-2026-0004", phone: "081200000004", sex: "P", dob: "2020-01-01", address: "Jl. Samaran 4" },
    ],
    queues: [], invoices: [],
    visits: [visitRec({ id: "visLama", patientId: "hantu", date: "2025-02-30", subjective: "", ttv: { sys: "999" }, icd10: [{ code: "X99", name: "Karangan", primary: true }] })],
    ePrescriptions: [erxRec({ id: "erxLama", visitId: "tidakada", patientId: "hantu", date: "2025-02-30", status: "diserahkan" })],
    wellnessRecords: [wlRec({ id: "wlLama", patientId: "hantu", date: "2025-02-30", serviceName: "Spa Ajaib", price: 999999999, duration: -30 })],
    pharmacyBatches: [
      { id: "batchPcm", name: "Paracetamol 500 mg", category: "Obat", batchNumber: "PCM-1", expiryDate: "2027-06-01", qty: 100, unit: "tablet", price: 500 },
      { id: "batchExp", name: "Paracetamol 500 mg", category: "Obat", batchNumber: "PCM-EXP", expiryDate: "2026-01-01", qty: 50, unit: "tablet", price: 500 },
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
    headers: { "content-type": "application/json", origin: "https://uji.local", "cf-connecting-ip": `10.17.${Math.floor(++ipSeq / 250) % 250}.${ipSeq % 250}` },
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
const LEGACY = new Set(["visLama", "erxLama", "wlLama"]);
function checkInvariants(st: any, label: string) {
  const patients = new Map(st.patients.map((p: any) => [p.id, p]));
  const visitSeen = new Set<string>();
  for (const r of st.visits) {
    if (LEGACY.has(r.id)) continue;
    if (!patients.has(r.patientId)) throw new Error(`${label}: SOAP pasien hantu ${r.id}`);
    if (!(r.date <= TODAY)) throw new Error(`${label}: SOAP masa depan ${r.id}`);
    if (!String(r.subjective || "").trim()) throw new Error(`${label}: SOAP tanpa keluhan ${r.id}`);
    const k = `${r.patientId}|${r.date}|${String(r.subjective).trim().toLowerCase()}`;
    if (visitSeen.has(k)) throw new Error(`${label}: SOAP dobel ${k}`);
    visitSeen.add(k);
    const primaries = (r.icd10 || []).filter((c: any) => c.primary).length;
    if ((r.icd10 || []).length && primaries !== 1) throw new Error(`${label}: ICD utama ${r.id}`);
    for (const it of r.rxItems || []) {
      if (!Number.isInteger(it.qty) || it.qty < 1 || it.qty > 1000 || it.price < 0)
        throw new Error(`${label}: item resep mustahil ${r.id}`);
    }
  }
  for (const rx of st.ePrescriptions) {
    if (LEGACY.has(rx.id)) continue;
    if (!["menunggu", "diserahkan"].includes(rx.status))
      throw new Error(`${label}: status e-resep ${rx.id}`);
    if (rx.status === "diserahkan") {
      const moved = st.stockMovements
        .filter((m: any) => m.ref === rx.id && m.type === "keluar")
        .reduce((s: number, m: any) => s - m.qtyChange, 0);
      const need = rx.items.reduce((s: number, i: any) => s + i.qty, 0);
      if (moved !== need) throw new Error(`${label}: e-resep diserahkan potongan ${moved} != ${need}`);
    }
  }
  const wlSeen = new Set<string>();
  for (const r of st.wellnessRecords) {
    if (LEGACY.has(r.id)) continue;
    if (!patients.has(r.patientId)) throw new Error(`${label}: wellness pasien hantu ${r.id}`);
    if (!(r.serviceName in SERVICES)) throw new Error(`${label}: layanan karangan ${r.id}`);
    if (r.price > SERVICES[r.serviceName]) throw new Error(`${label}: tarif di atas daftar ${r.id}`);
    const k = `${r.patientId}|${r.date}|${r.serviceName.toLowerCase()}|${r.location.toLowerCase()}`;
    if (wlSeen.has(k)) throw new Error(`${label}: wellness dobel ${k}`);
    wlSeen.add(k);
    if (String(r.location).startsWith("Home Care") && !patients.get(r.patientId).address)
      throw new Error(`${label}: home care tanpa alamat ${r.id}`);
  }
}

describe("100x property SOAP + e-resep + baby spa/home care, 5000 kasus acak", () => {
  test("invarian pegang, rusak ditolak utuh, warisan tidak mengunci", async () => {
    const { env, store } = fakeEnv(baseState());
    const setup = await call(env, "setupFirstPin", { pin: "246810" });
    expect(setup.status).toBe(200);
    const token = setup.result.token as string;
    const rnd = mulberry32(20261228);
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

    // Warisan lama: edit teks bebas saja tetap jalan.
    await pastiTerima("edit plan SOAP warisan", (s) => {
      s.visits.find((r: any) => r.id === "visLama").plan = "koreksi";
      s.wellnessRecords.find((r: any) => r.id === "wlLama").notes = "koreksi";
    });

    // --- SOAP rusak ---
    await pastiTolak("SOAP pasien hantu", (s) => s.visits.unshift(visitRec({ id: "visP1", patientId: "hantu" })));
    await pastiTolak("SOAP masa depan", (s) => s.visits.unshift(visitRec({ id: "visP2", date: addDays(TODAY, 1) })));
    await pastiTolak("SOAP tanggal rusak", (s) => s.visits.unshift(visitRec({ id: "visP3", date: "2026-02-30" })));
    await pastiTolak("SOAP sebelum lahir", (s) => s.visits.unshift(visitRec({ id: "visP4", patientId: "bayiA", date: "2026-05-31" })));
    await pastiTolak("SOAP keluhan kosong", (s) => s.visits.unshift(visitRec({ id: "visP5", subjective: "  " })));
    await pastiTolak("TD terbalik", (s) => s.visits.unshift(visitRec({ id: "visP6", subjective: "Lain 6", ttv: { sys: "80", dia: "120" } })));
    await pastiTolak("suhu mustahil", (s) => s.visits.unshift(visitRec({ id: "visP7", subjective: "Lain 7", ttv: { temp: "99" } })));
    await pastiTolak("SpO2 mustahil", (s) => s.visits.unshift(visitRec({ id: "visP8", subjective: "Lain 8", ttv: { spo2: "300" } })));
    await pastiTolak("laju napas mustahil", (s) => s.visits.unshift(visitRec({ id: "visP7b", subjective: "Lain 7b", ttv: { rr: "999" } })));
    await pastiTolak("LILA mustahil", (s) => s.visits.unshift(visitRec({ id: "visP7c", subjective: "Lain 7c", ttv: { lila: "999" } })));
    await pastiTolak("penanda resep luar bukan boolean", (s) => s.visits.unshift(visitRec({
      id: "visP7d", subjective: "Lain 7d", isExternalRx: "ya",
    })));
    await pastiTolak("IMT disamarkan", (s) => s.visits.unshift(visitRec({
      id: "visP9", subjective: "Lain 9",
      ttv: { bb: "90", tb: "150", imt: "22.0 (Normal)" },
    })));
    await pastiTolak("ICD karangan", (s) => s.visits.unshift(visitRec({
      id: "visP10", subjective: "Lain 10",
      icd10: [{ code: "X99", name: "Karangan", primary: true }],
    })));
    await pastiTolak("ICD nama tidak cocok", (s) => s.visits.unshift(visitRec({
      id: "visP11", subjective: "Lain 11",
      icd10: [{ code: "Z00.0", name: "Demam", primary: true }],
    })));
    await pastiTolak("ICD dua utama", (s) => s.visits.unshift(visitRec({
      id: "visP12", subjective: "Lain 12",
      icd10: [
        { code: "Z00.0", name: ICD["Z00.0"], primary: true },
        { code: "R50.9", name: ICD["R50.9"], primary: true },
      ],
    })));
    await pastiTolak("ICD tanpa utama", (s) => s.visits.unshift(visitRec({
      id: "visP13", subjective: "Lain 13",
      icd10: [{ code: "Z00.0", name: ICD["Z00.0"], primary: false }],
    })));
    await pastiTolak("resep qty negatif", (s) => s.visits.unshift(visitRec({
      id: "visP14", subjective: "Lain 14", isExternalRx: true,
      rxItems: [{ name: "Paracetamol 500 mg", dose: "3x1", qty: -5, price: 500 }],
    })));
    await pastiTolak("resep tanpa dosis", (s) => s.visits.unshift(visitRec({
      id: "visP15", subjective: "Lain 15", isExternalRx: true,
      rxItems: [{ name: "Paracetamol 500 mg", dose: "", qty: 10, price: 500 }],
    })));
    await pastiTolak("resep harga negatif", (s) => s.visits.unshift(visitRec({
      id: "visP16", subjective: "Lain 16", isExternalRx: true,
      rxItems: [{ name: "Paracetamol 500 mg", dose: "3x1", qty: 10, price: -1 }],
    })));
    await pastiTolak("resep dalam tanpa e-resep", (s) => s.visits.unshift(visitRec({
      id: "visP17", subjective: "Lain 17",
      rxItems: [{ name: "Paracetamol 500 mg", dose: "3x1", qty: 10, price: 500 }],
    })));
    await pastiTerima("SOAP sah tanpa resep", (s) => s.visits.unshift(visitRec({ id: "visB1" })));
    await pastiTolak("SOAP dobel pasien tanggal keluhan", (s) => s.visits.unshift(visitRec({ id: "visB2" })));
    await pastiTerima("SOAP keluhan sama tanggal beda", (s) => s.visits.unshift(visitRec({ id: "visB3", date: "2026-12-02" })));
    await pastiTerima("SOAP resep luar sah", (s) => s.visits.unshift(visitRec({
      id: "visB4", date: "2026-12-03", subjective: "Minta resep luar", isExternalRx: true,
      rxItems: [{ name: "Obat Luar Samaran", dose: "2x1", qty: 5, price: 0 }],
    })));
    await pastiTolak("resep luar punya e-resep", (s) => {
      s.ePrescriptions.unshift(erxRec({ id: "erxP1", visitId: "visB4", date: "2026-12-03" }));
    });

    // --- E-resep: alur sah menunggu lalu diserahkan terpotong ---
    await pastiTerima("SOAP + e-resep menunggu", (s) => {
      s.visits.unshift(visitRec({
        id: "visB5", date: "2026-12-04", subjective: "Demam",
        rxItems: [{ name: "Paracetamol 500 mg", dose: "3x1 sesudah makan", qty: 10, price: 500 }],
      }));
      s.ePrescriptions.unshift(erxRec({ id: "erxB1", visitId: "visB5", date: "2026-12-04" }));
    });
    await pastiTolak("e-resep diserahkan tanpa potong stok", (s) => {
      const rx = s.ePrescriptions.find((r: any) => r.id === "erxB1");
      rx.status = "diserahkan";
      rx.dispensedAt = "2026-12-04T10:00:00.000Z";
      rx.dispensedDetail = [{ name: "Paracetamol 500 mg", qty: 10, deducted: 10, batches: [{ batchNumber: "PCM-1", expiryDate: "2027-06-01", qty: 10 }] }];
    });
    await pastiTolak("e-resep diserahkan batch kedaluwarsa", (s) => {
      const rx = s.ePrescriptions.find((r: any) => r.id === "erxB1");
      rx.status = "diserahkan";
      rx.dispensedAt = "2026-12-04T10:00:00.000Z";
      rx.dispensedDetail = [{ name: "Paracetamol 500 mg", qty: 10, deducted: 10, batches: [{ batchNumber: "PCM-EXP", expiryDate: "2026-01-01", qty: 10 }] }];
      const batch = s.pharmacyBatches.find((b: any) => b.id === "batchExp");
      batch.qty -= 10;
      s.stockMovements.unshift({
        id: "movExp", date: "2026-12-04", time: "10:00", itemName: "Paracetamol 500 mg",
        batchNumber: "PCM-EXP", batchId: "batchExp", type: "keluar", qtyChange: -10,
        balanceAfter: batch.qty, note: "E-Resep Ibu A Samaran", ref: "erxB1",
      });
    });
    await pastiTerima("e-resep diserahkan terpotong persis", (s) => {
      const rx = s.ePrescriptions.find((r: any) => r.id === "erxB1");
      rx.status = "diserahkan";
      rx.dispensedAt = "2026-12-04T10:00:00.000Z";
      rx.dispensedDetail = [{ name: "Paracetamol 500 mg", qty: 10, deducted: 10, batches: [{ batchNumber: "PCM-1", expiryDate: "2027-06-01", qty: 10 }] }];
      const batch = s.pharmacyBatches.find((b: any) => b.id === "batchPcm");
      batch.qty -= 10;
      s.stockMovements.unshift({
        id: "movB1", date: "2026-12-04", time: "10:00", itemName: "Paracetamol 500 mg",
        batchNumber: "PCM-1", batchId: "batchPcm", type: "keluar", qtyChange: -10,
        balanceAfter: batch.qty, note: "E-Resep Ibu A Samaran", ref: "erxB1",
      });
    });
    await pastiTolak("edit rincian penyerahan saja batch karangan", (s) => {
      const rx = s.ePrescriptions.find((r: any) => r.id === "erxB1");
      rx.dispensedDetail = [{ name: "Paracetamol 500 mg", qty: 10, deducted: 10, batches: [{ batchNumber: "PCM-XXX", expiryDate: "2027-06-01", qty: 10 }] }];
    });
    await pastiTolak("edit tanggal penyerahan saja sebelum resep", (s) => {
      s.ePrescriptions.find((r: any) => r.id === "erxB1").dispensedAt = "2026-12-01T10:00:00.000Z";
    });
    await pastiTolak("e-resep menunggu tapi tanggal penyerahan terisi", (s) => {
      s.visits.unshift(visitRec({
        id: "visP18", date: "2026-12-05", subjective: "Lain 18",
        rxItems: [{ name: "Paracetamol 500 mg", dose: "3x1", qty: 10, price: 500 }],
      }));
      s.ePrescriptions.unshift(erxRec({
        id: "erxP4", visitId: "visP18", date: "2026-12-05",
        dispensedAt: "2026-12-05T10:00:00.000Z",
      }));
    });
    await pastiTolak("e-resep menunggu tapi rincian penyerahan terisi", (s) => {
      s.visits.unshift(visitRec({
        id: "visP19", date: "2026-12-06", subjective: "Lain 19",
        rxItems: [{ name: "Paracetamol 500 mg", dose: "3x1", qty: 10, price: 500 }],
      }));
      s.ePrescriptions.unshift(erxRec({
        id: "erxP5", visitId: "visP19", date: "2026-12-06",
        dispensedDetail: [{ name: "Paracetamol 500 mg", qty: 10, deducted: 10, batches: [{ batchNumber: "PCM-1", expiryDate: "2027-06-01", qty: 10 }] }],
      }));
    });
    await pastiTolak("e-resep kunjungan pasien lain", (s) => {
      s.ePrescriptions.unshift(erxRec({ id: "erxP2", visitId: "visB5", patientId: "ibuB", date: "2026-12-04" }));
    });
    await pastiTolak("e-resep status karangan", (s) => {
      s.ePrescriptions.unshift(erxRec({ id: "erxP3", visitId: "visB5", date: "2026-12-04", status: "selesai" }));
    });

    // --- Wellness rusak + sah ---
    await pastiTolak("wellness pasien hantu", (s) => s.wellnessRecords.unshift(wlRec({ id: "wlP1", patientId: "hantu" })));
    await pastiTolak("wellness masa depan", (s) => s.wellnessRecords.unshift(wlRec({ id: "wlP2", date: addDays(TODAY, 1) })));
    await pastiTolak("wellness sebelum lahir", (s) => s.wellnessRecords.unshift(wlRec({ id: "wlP3", date: "2026-05-31" })));
    await pastiTolak("layanan karangan", (s) => s.wellnessRecords.unshift(wlRec({ id: "wlP4", serviceName: "Spa Ajaib" })));
    await pastiTolak("lokasi karangan", (s) => s.wellnessRecords.unshift(wlRec({ id: "wlP5", location: "Di Bulan" })));
    await pastiTolak("tarif di atas daftar", (s) => s.wellnessRecords.unshift(wlRec({ id: "wlP6", price: 120001 })));
    await pastiTolak("tarif negatif", (s) => s.wellnessRecords.unshift(wlRec({ id: "wlP7", price: -1 })));
    await pastiTolak("durasi mustahil", (s) => s.wellnessRecords.unshift(wlRec({ id: "wlP8", duration: -30 })));
    await pastiTolak("terapis kosong", (s) => s.wellnessRecords.unshift(wlRec({ id: "wlP9", therapist: " " })));
    await pastiTolak("baby spa untuk ibu dewasa", (s) => s.wellnessRecords.unshift(wlRec({ id: "wlP10", patientId: "ibuA" })));
    await pastiTolak("pijat laktasi untuk bayi", (s) => s.wellnessRecords.unshift(wlRec({
      id: "wlP11", serviceName: "Pijat Laktasi / Oksitosin", price: 100000,
    })));
    await pastiTolak("home care tanpa alamat", (s) => s.wellnessRecords.unshift(wlRec({
      id: "wlP12", patientId: "ibuB", serviceName: "Home Care Ibu / Bayi",
      location: "Home Care (Kunjungan Rumah)", price: 150000,
    })));
    await pastiTerima("baby spa sah tarif persis", (s) => s.wellnessRecords.unshift(wlRec({ id: "wlB1" })));
    await pastiTolak("wellness dobel persis", (s) => s.wellnessRecords.unshift(wlRec({ id: "wlB2" })));
    await pastiTerima("baby spa diskon di bawah tarif", (s) => s.wellnessRecords.unshift(wlRec({
      id: "wlB3", date: "2026-12-02", price: 100000,
    })));
    await pastiTerima("home care bayi beralamat", (s) => s.wellnessRecords.unshift(wlRec({
      id: "wlB4", date: "2026-12-03", location: "Home Care (Kunjungan Rumah)",
    })));
    await pastiTerima("pijat laktasi ibu sah", (s) => s.wellnessRecords.unshift(wlRec({
      id: "wlB5", patientId: "ibuA", serviceName: "Pijat Laktasi / Oksitosin", price: 100000,
    })));
    await pastiTerima("pijat bayi anak 6 tahun", (s) => s.wellnessRecords.unshift(wlRec({
      id: "wlB6", patientId: "anakA", serviceName: "Pijat Bayi", price: 75000,
    })));
    // Edit satu kolom catatan sah jadi rusak tetap ditolak.
    await pastiTolak("edit tarif wellness saja ke atas daftar", (s) => {
      s.wellnessRecords.find((r: any) => r.id === "wlB1").price = 999999;
    });
    await pastiTolak("edit keluhan SOAP saja kosong", (s) => {
      s.visits.find((r: any) => r.id === "visB1").subjective = "";
    });
    await pastiTolak("edit TTV SOAP saja mustahil", (s) => {
      s.visits.find((r: any) => r.id === "visB1").ttv = { sys: "999", dia: "80" };
    });
    await pastiTolak("edit tanggal wellness saja masa depan", (s) => {
      s.wellnessRecords.find((r: any) => r.id === "wlB1").date = addDays(TODAY, 5);
    });
    await pastiTolak("edit lokasi wellness saja karangan", (s) => {
      s.wellnessRecords.find((r: any) => r.id === "wlB1").location = "Di Bulan";
    });
    await pastiTolak("edit terapis wellness saja kosong", (s) => {
      s.wellnessRecords.find((r: any) => r.id === "wlB1").therapist = "";
    });
    await pastiTerima("di praktik tanpa alamat tetap sah", (s) => s.wellnessRecords.unshift(wlRec({
      id: "wlB7", patientId: "ibuB", date: "2026-12-07",
      serviceName: "Pijat Laktasi / Oksitosin", price: 100000,
    })));

    // --- Acak 5.000 ---
    const cases = Number(process.env.PROPERTY_CASES ?? 5000);
    const usedWl = new Set(st.wellnessRecords.map((r: any) =>
      `${r.patientId}|${r.date}|${String(r.serviceName).toLowerCase()}|${String(r.location).toLowerCase()}`));
    const soapSah = () => {
      const bb = int(40, 90), tb = int(145, 175);
      const sys = int(90, 160), dia = int(50, sys - 10);
      const codes = Object.keys(ICD);
      const nIcd = int(0, 2);
      const shuffled = [...codes].sort(() => rnd() - 0.5).slice(0, nIcd);
      const rxMode = int(0, 2); // 0 tanpa resep, 1 luar, 2 dalam+e-resep
      const qty = int(1, 30);
      const visit = visitRec({
        id: `vis${++seq}`,
        patientId: pick(["ibuA", "ibuB"]),
        date: addDays("2024-01-01", int(0, 1000)),
        subjective: `Keluhan samaran ${seq}`,
        ttv: {
          sys: String(sys), dia: String(dia), hr: String(int(55, 110)),
          rr: String(int(12, 28)), temp: (36 + rnd() * 2.5).toFixed(1),
          spo2: String(int(94, 100)), bb: String(bb), tb: String(tb),
          imt: imtOf(bb, tb), lila: String(int(20, 35)),
        },
        icd10: shuffled.map((code, i) => ({ code, name: ICD[code], primary: i === 0 })),
        isExternalRx: rxMode === 1,
        rxItems: rxMode === 0 ? [] : [{
          name: "Paracetamol 500 mg", dose: pick(["3x1", "2x1 sesudah makan", "1x1 malam"]),
          qty, price: 500,
        }],
      });
      if (visit.date > TODAY) visit.date = TODAY;
      const erx = rxMode === 2 ? erxRec({
        id: `erx${seq}`, visitId: visit.id, patientId: visit.patientId,
        date: visit.date, items: visit.rxItems.map((i: any) => ({ ...i })),
      }) : null;
      return { visit, erx };
    };
    const wlSah = () => {
      const baby = rnd() < 0.7;
      const service = baby
        ? pick(["Baby Spa", "Pijat Bayi", "Cukur Bayi", "Tindik Telinga Bayi", "Home Care Ibu / Bayi"])
        : pick(["Pijat Laktasi / Oksitosin", "Home Care Ibu / Bayi"]);
      const location = pick(["Di Praktik (Ruang Baby Spa)", "Home Care (Kunjungan Rumah)"]);
      return wlRec({
        id: `wl${++seq}`,
        patientId: baby ? pick(["bayiA", "anakA"]) : "ibuA",
        date: baby ? addDays("2026-06-01", int(0, 200)) : addDays("2024-01-01", int(0, 1000)),
        serviceName: service, location,
        price: int(0, SERVICES[service]!),
        duration: int(15, 120),
      });
    };
    const corruptSoap = (visit: any) => {
      const c = JSON.parse(JSON.stringify(visit));
      const mode = int(0, 7);
      if (mode === 0) c.patientId = "hantu";
      else if (mode === 1) c.date = addDays(TODAY, int(1, 60));
      else if (mode === 2) c.subjective = "";
      else if (mode === 3) c.ttv = { ...c.ttv, sys: "999" };
      else if (mode === 4) c.ttv = { ...c.ttv, imt: "22.0 (Normal)", bb: "90", tb: "150" };
      else if (mode === 5) c.icd10 = [{ code: "X99", name: "Karangan", primary: true }];
      else if (mode === 6) {
        c.isExternalRx = true;
        c.rxItems = [{ name: "Paracetamol 500 mg", dose: "3x1", qty: -3, price: 500 }];
      } else c.date = "2026-02-30";
      return c;
    };
    const corruptWl = (rec: any) => {
      const c = { ...rec };
      const mode = int(0, 7);
      if (mode === 0) c.patientId = "hantu";
      else if (mode === 1) c.date = addDays(TODAY, int(1, 60));
      else if (mode === 2) c.serviceName = "Spa Ajaib";
      else if (mode === 3) c.price = (SERVICES[c.serviceName] ?? 0) + int(1, 500000);
      else if (mode === 4) c.duration = pick([-30, 0, 9999]);
      else if (mode === 5) c.location = "Di Bulan";
      else if (mode === 6) { c.patientId = "ibuA"; c.serviceName = "Baby Spa"; c.price = 120000; }
      else c.therapist = "";
      return c;
    };
    for (let i = 0; i < cases; i++) {
      const kind = pick(["soap", "wellness"]);
      const rusak = rnd() < 0.5;
      if (kind === "soap") {
        let { visit, erx } = soapSah();
        if (rusak) {
          visit = corruptSoap(visit);
          if (erx) {
            erx = { ...erx, visitId: visit.id, patientId: visit.patientId, date: visit.date <= TODAY ? visit.date : TODAY, items: visit.rxItems.length ? visit.rxItems : erx.items };
            if (visit.isExternalRx) erx = null;
          }
        }
        const r = await save((s) => {
          s.visits.unshift(visit);
          if (erx) s.ePrescriptions.unshift(erx);
        });
        if (rusak && r.status === 200) throw new Error(`kasus acak rusak diterima: soap ${JSON.stringify(visit)}`);
        if (!rusak && r.status !== 200) throw new Error(`kasus acak sah ditolak: soap ${r.error} ${JSON.stringify(visit)}`);
      } else {
        let rec = wlSah();
        if (rec.date > TODAY) continue;
        const key = `${rec.patientId}|${rec.date}|${rec.serviceName.toLowerCase()}|${rec.location.toLowerCase()}`;
        if (!rusak && usedWl.has(key)) continue;
        if (rusak) rec = corruptWl(rec);
        const r = await save((s) => s.wellnessRecords.unshift(rec));
        if (rusak && r.status === 200) throw new Error(`kasus acak rusak diterima: wellness ${JSON.stringify(rec)}`);
        if (!rusak && r.status !== 200) throw new Error(`kasus acak sah ditolak: wellness ${r.error} ${JSON.stringify(rec)}`);
        if (!rusak) usedWl.add(key);
      }
    }
    console.log(`property soap-wellness: terima ${accepted}, tolak ${rejected}`);
    expect(accepted).toBeGreaterThan(0);
    expect(rejected).toBeGreaterThan(0);
  }, 600_000);
});
