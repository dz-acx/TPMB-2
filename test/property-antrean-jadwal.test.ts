// 100x property-checker antrean + jadwal kontrol + opname +
// imunisasi (21 Des 2026, lanjutan kasir+stok).
// Jalankan: bun test test/property-antrean-jadwal.test.ts
// Invarian atas logika server ASLI (saveAppState + booking publik
// + display publik, D1 tiruan, data samaran):
// Antrean: nomor bulat >=1 tidak dobel per hari, tanggal sah,
//   status hanya menunggu/diperiksa/selesai/batal, pasien nyata,
//   display menunggu urut nomor dan hanya inisial.
// Jadwal: HPL = HPHT + 280 hari, HPHT tidak sesudah kunjungan,
//   kontrol berikutnya tidak sebelum kunjungan; model pengingat
//   jendela -7..+7 hari catatan terbaru tiap pasien+jenis.
// Opname: systemQty = stok nyata sebelum, physicalQty = stok
//   sesudah, selisih = mutasi, stok akhir tidak minus, audit
//   opname tercatat walau klien tidak mengirim entri audit.
// Imunisasi: dosis pasien+tanggal+vaksin tidak dobel, batch
//   kedaluwarsa tidak tercatat diberikan, batch nyata terpotong
//   persis satu vial per dosis di kartu stok.
// Booking publik: hanya daftar (tanpa layanan/biaya/jam), masuk
//   antrean sesudah konfirmasi dengan nomor berikutnya hari itu.
// 5.000 kasus acak berbenih tetap: operasi sah wajib diterima,
// rusak wajib ditolak tanpa mengubah isi tersimpan.
import { describe, expect, test } from "bun:test";
import worker from "../src/worker";

const TODAY = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Makassar" }).format(new Date());
const addDays = (iso: string, days: number) => {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
};
function baseState(): any {
  return {
    settings: {
      practiceName: "TPMB Samaran", bidanName: "Bidan Samaran",
      schedule: "Senin - Sabtu, 08:00 - 20:00", tariffs: [], satusehat: {}, vaccines: [{ id: "vSamaran", name: "Vaksin Samaran" }],
    },
    queueDisplay: { currentCall: null, history: [] },
    counters: { noRM: 2, invoice: 0, queueByDate: {} },
    patients: [
      { id: "pat1", name: "Siti Samaran", noRM: "RM-2026-0001", phone: "081200000001" },
      { id: "pat2", name: "Dewi Contoh", noRM: "RM-2026-0002", phone: "081200000002" },
    ],
    queues: [{
      id: "qAwal", date: TODAY, time: "08:00", number: 1, patientId: "pat1",
      room: "Ruang Bidan", serviceName: "", serviceCategory: "",
      servicePrice: 0, billed: false, status: "menunggu",
    }],
    ancRecords: [], kbRecords: [], immunizations: [], deliveries: [], invoices: [],
    pharmacyBatches: [
      { id: "batV1", name: "Vaksin Samaran", category: "Vaksin", batchNumber: "V-1", expiryDate: "2030-06-01", qty: 100000, unit: "vial", price: 0, minStock: 1 },
      { id: "batVExp", name: "Vaksin Samaran", category: "Vaksin", batchNumber: "V-EXP", expiryDate: "2020-01-01", qty: 5, unit: "vial", price: 0, minStock: 1 },
      { id: "batVExp0", name: "Vaksin Samaran", category: "Vaksin", batchNumber: "V-EXP0", expiryDate: "2020-01-01", qty: 0, unit: "vial", price: 0, minStock: 1 },
      { id: "batA", name: "Obat Samaran", category: "Obat", batchNumber: "A-1", expiryDate: "2030-01-01", qty: 500, unit: "tablet", price: 1000, minStock: 1 },
    ],
    stockMovements: [
      { id: "movV1", date: "2026-12-01", time: "08:00", itemName: "Vaksin Samaran", batchNumber: "V-1", batchId: "batV1", type: "masuk", qtyChange: 100000, balanceAfter: 100000, note: "Stok batch baru", ref: "" },
      { id: "movVExp", date: "2026-12-01", time: "08:00", itemName: "Vaksin Samaran", batchNumber: "V-EXP", batchId: "batVExp", type: "masuk", qtyChange: 5, balanceAfter: 5, note: "Stok batch baru", ref: "" },
      { id: "movA", date: "2026-12-01", time: "08:00", itemName: "Obat Samaran", batchNumber: "A-1", batchId: "batA", type: "masuk", qtyChange: 500, balanceAfter: 500, note: "Stok batch baru", ref: "" },
    ],
    stockOpnameLogs: [],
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
    headers: { "content-type": "application/json", origin: "https://uji.local", "cf-connecting-ip": `10.7.${Math.floor(++ipSeq / 250) % 250}.${ipSeq % 250}` },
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

const QUEUE_STATUSES = ["menunggu", "diperiksa", "selesai", "batal"];
function checkInvariants(st: any, label: string) {
  const patientIds = new Set(st.patients.map((p: any) => p.id));
  const seenQueue = new Set<string>();
  for (const q of st.queues) {
    if (!QUEUE_STATUSES.includes(q.status)) throw new Error(`${label}: status antrean asing ${q.status}`);
    if (!Number.isInteger(q.number) || q.number < 1) throw new Error(`${label}: nomor antrean mustahil ${q.number}`);
    if (!patientIds.has(q.patientId)) throw new Error(`${label}: antrean pasien hantu ${q.patientId}`);
    const k = `${q.date}#${q.number}`;
    if (seenQueue.has(k)) throw new Error(`${label}: nomor antrean dobel ${k}`);
    seenQueue.add(k);
  }
  for (const r of st.ancRecords) {
    if (r.hpht && r.hpl && r.hpl !== addDays(r.hpht, 280)) throw new Error(`${label}: HPL bukan HPHT+280 ${r.id}`);
    if (r.hpht && r.date && r.hpht > r.date) throw new Error(`${label}: HPHT sesudah kunjungan ${r.id}`);
    if (r.nextVisitDate && r.date && r.nextVisitDate < r.date) throw new Error(`${label}: kontrol ANC sebelum kunjungan ${r.id}`);
  }
  const seenDose = new Set<string>();
  for (const r of st.immunizations) {
    if (r.nextVisitDate && r.date && r.nextVisitDate < r.date) throw new Error(`${label}: kontrol imunisasi sebelum tanggal ${r.id}`);
    for (const v of r.vaccines) {
      const k = `${r.patientId}|${r.date}|${String(v.name).trim().toLowerCase()}`;
      if (seenDose.has(k)) throw new Error(`${label}: dosis dobel ${k}`);
      seenDose.add(k);
      const b = st.pharmacyBatches.find((x: any) => x.category === "Vaksin"
        && x.name.trim().toLowerCase() === String(v.name).trim().toLowerCase()
        && x.batchNumber === v.batch);
      if (b && b.expiryDate < TODAY) throw new Error(`${label}: vaksin kedaluwarsa tercatat ${v.batch}`);
    }
  }
  for (const b of st.pharmacyBatches) {
    if (!(b.qty >= 0)) throw new Error(`${label}: stok minus ${b.id}`);
    const sum = st.stockMovements.filter((m: any) => m.batchId === b.id)
      .reduce((s: number, m: any) => s + m.qtyChange, 0);
    if (sum !== b.qty) throw new Error(`${label}: kartu stok ${b.id} ${sum} != sisa ${b.qty}`);
  }
  // Potong imunisasi persis: mutasi keluar imunisasi per batch =
  // jumlah dosis tercatat yang menyebut batch itu.
  for (const b of st.pharmacyBatches.filter((x: any) => x.category === "Vaksin")) {
    const doses = st.immunizations.reduce((s: number, r: any) =>
      s + r.vaccines.filter((v: any) => v.batch === b.batchNumber
        && String(v.name).trim().toLowerCase() === b.name.trim().toLowerCase()).length, 0);
    const cuts = st.stockMovements.filter((m: any) => m.batchId === b.id
      && m.type === "keluar" && String(m.note).startsWith("Imunisasi "));
    if (cuts.length !== doses) throw new Error(`${label}: potong imunisasi ${b.id} ${cuts.length} != dosis ${doses}`);
    for (const m of cuts) if (m.qtyChange !== -1) throw new Error(`${label}: potong imunisasi bukan 1 vial ${m.id}`);
  }
  for (const l of st.stockOpnameLogs) {
    if (l.physicalQty - l.systemQty !== l.diff) throw new Error(`${label}: selisih opname tidak cocok ${l.id}`);
    if (l.physicalQty < 0) throw new Error(`${label}: fisik opname negatif ${l.id}`);
    const mov = st.stockMovements.find((m: any) => m.type === "opname"
      && (l.batchId ? m.batchId === l.batchId : m.batchNumber === l.batchNumber)
      && m.qtyChange === l.diff
      && m.balanceAfter === l.physicalQty);
    if (!mov) throw new Error(`${label}: opname tanpa mutasi seangka ${l.id}`);
  }
  // Model pengingat layar: jendela -7..+7, terbaru per pasien+jenis.
  const windowStart = addDays(TODAY, -7), windowEnd = addDays(TODAY, 7);
  for (const records of [st.ancRecords, st.kbRecords, st.immunizations]) {
    const latest = new Map<string, any>();
    for (const r of records) {
      const cur = latest.get(r.patientId);
      if (!cur || String(r.date || "") > String(cur.date || "")) latest.set(r.patientId, r);
    }
    for (const r of latest.values()) {
      if (!r.nextVisitDate) continue;
      const inWindow = r.nextVisitDate >= windowStart && r.nextVisitDate <= windowEnd;
      if (inWindow && r.nextVisitDate < addDays(r.date, 0)) throw new Error(`${label}: pengingat masa lalu mustahil`);
    }
  }
}

describe("100x property antrean + jadwal + opname + imunisasi, 5000 kasus acak", () => {
  test("invarian pegang, operasi rusak ditolak utuh, booking daftar saja", async () => {
    const { env, store } = fakeEnv(baseState());
    const setup = await call(env, "setupFirstPin", { pin: "246810" });
    expect(setup.status).toBe(200);
    const token = setup.result.token as string;
    const rnd = mulberry32(20261222);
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
    const opnameAuditCount = () => (JSON.parse(store.get("tpmb_audit_logs") || "[]") as any[])
      .filter((e) => e.module === "Farmasi" && e.action === "Stock Opname").length;

    // Kasus pasti: pelanggaran yang ditemukan probe 21 Des 2026.
    await pastiTolak("status karangan", (s) => { s.queues[0].status = "karangan"; });
    await pastiTolak("nomor 0", (s) => s.queues.push({ id: "qP0", date: TODAY, number: 0, patientId: "pat2", room: "R", status: "menunggu" }));
    await pastiTolak("nomor pecahan", (s) => s.queues.push({ id: "qP1", date: TODAY, number: 1.5, patientId: "pat2", room: "R", status: "menunggu" }));
    await pastiTolak("tanggal rusak", (s) => s.queues.push({ id: "qP2", date: "bukan-tanggal", number: 9, patientId: "pat2", room: "R", status: "menunggu" }));
    await pastiTolak("pasien hantu", (s) => s.queues.push({ id: "qP3", date: TODAY, number: 9, patientId: "hantu", room: "R", status: "menunggu" }));
    await pastiTolak("nomor dobel hari sama", (s) => s.queues.push({ id: "qP4", date: TODAY, number: 1, patientId: "pat2", room: "R", status: "menunggu" }));
    await pastiTolak("HPL salah", (s) => s.ancRecords.unshift({ id: "ancP1", patientId: "pat1", date: TODAY, hpht: "2026-06-01", hpl: "2026-06-11", nextVisitDate: "2027-01-04" }));
    await pastiTolak("HPHT sesudah kunjungan", (s) => s.ancRecords.unshift({ id: "ancP2", patientId: "pat1", date: TODAY, hpht: "2027-01-01", hpl: addDays("2027-01-01", 280), nextVisitDate: "2027-01-04" }));
    await pastiTolak("kontrol ANC sebelum kunjungan", (s) => s.ancRecords.unshift({ id: "ancP3", patientId: "pat1", date: TODAY, hpht: "2026-06-01", hpl: addDays("2026-06-01", 280), nextVisitDate: "2026-01-01" }));
    await pastiTolak("tanggal ANC rusak", (s) => s.ancRecords.unshift({ id: "ancP4", patientId: "pat1", date: "2026-02-30", hpht: "2026-06-01", hpl: addDays("2026-06-01", 280), nextVisitDate: "2027-01-04" }));
    await pastiTolak("jadwal ANC rusak", (s) => s.ancRecords.unshift({ id: "ancP5", patientId: "pat1", date: TODAY, hpht: "2026-06-01", hpl: addDays("2026-06-01", 280), nextVisitDate: "besok" }));
    await pastiTolak("kontrol KB sebelum kunjungan", (s) => s.kbRecords.unshift({ id: "kbP1", patientId: "pat1", date: TODAY, nextVisitDate: "2026-01-01", actionType: "Suntik Ulang", method: "Suntik 3 Bulan", mecCategory: 1, mecAnswers: {} }));
    await pastiTolak("tanggal KB rusak", (s) => s.kbRecords.unshift({ id: "kbP2", patientId: "pat1", date: "2026-02-30", nextVisitDate: "2027-01-04", actionType: "Suntik Ulang", method: "Suntik 3 Bulan", mecCategory: 1, mecAnswers: {} }));
    await pastiTolak("jadwal KB rusak", (s) => s.kbRecords.unshift({ id: "kbP3", patientId: "pat1", date: TODAY, nextVisitDate: "besok", actionType: "Suntik Ulang", method: "Suntik 3 Bulan", mecCategory: 1, mecAnswers: {} }));
    await pastiTolak("imunisasi tanpa vaksin", (s) => s.immunizations.unshift({ id: "imP0", patientId: "pat1", date: TODAY, nextVisitDate: "2027-01-21", vaccines: [] }));
    // Edit jadwal KB lama: hanya kolom jadwal yang berubah.
    const kbSah = await save((s) => s.kbRecords.unshift({ id: "kbSah", patientId: "pat1", date: TODAY, nextVisitDate: "2027-01-04", actionType: "Suntik Ulang", method: "Suntik 3 Bulan", mecCategory: 1, mecAnswers: {} }));
    if (kbSah.status !== 200) throw new Error(`KB sah ditolak: ${kbSah.error}`);
    await pastiTolak("edit jadwal KB rusak", (s) => { s.kbRecords.find((r: any) => r.id === "kbSah").nextVisitDate = "besok"; });
    await pastiTolak("edit tanggal KB rusak", (s) => { s.kbRecords.find((r: any) => r.id === "kbSah").date = "2026-02-30"; });
    await pastiTolak("imunisasi kedaluwarsa stok nol", (s) => s.immunizations.unshift({ id: "imPExp0", patientId: "pat1", date: TODAY, nextVisitDate: "2027-01-21", vaccines: [{ name: "Vaksin Samaran", batch: "V-EXP0" }] }));
    // Opname + penyerahan satu simpan: urutan kartu stok terbaru
    // dulu, angka opname cocok dengan stok sebelum opname.
    const opnameCampur = await save((s) => {
      const b = s.pharmacyBatches.find((x: any) => x.id === "batA");
      const sys = b.qty, phys = sys + 10;
      b.qty = phys - 2;
      s.stockMovements.unshift(
        { id: "movCampurKeluar", date: TODAY, time: "10:00", itemName: b.name, batchNumber: b.batchNumber, batchId: b.id, type: "keluar", qtyChange: -2, balanceAfter: phys - 2, note: "Penyerahan", ref: "" },
        { id: "movCampurOpname", date: TODAY, time: "09:00", itemName: b.name, batchNumber: b.batchNumber, batchId: b.id, type: "opname", qtyChange: 10, balanceAfter: phys, note: "Opname", ref: "" },
      );
      s.stockOpnameLogs.unshift({ id: "opnCampur", date: TODAY, itemName: b.name, batchNumber: b.batchNumber, batchId: b.id, systemQty: sys, physicalQty: phys, diff: 10, note: "Opname" });
    });
    if (opnameCampur.status !== 200) throw new Error(`opname campur sah ditolak: ${opnameCampur.error}`);
    // Catatan opname tanpa batchId: cocok lewat nama + nomor batch.
    const opnameTanpaId = await save((s) => {
      const b = s.pharmacyBatches.find((x: any) => x.id === "batA");
      const sys = b.qty, phys = sys - 3;
      b.qty = phys;
      s.stockMovements.unshift({ id: "movOpTanpaId", date: TODAY, time: "11:00", itemName: b.name, batchNumber: b.batchNumber, batchId: b.id, type: "opname", qtyChange: -3, balanceAfter: phys, note: "Opname", ref: "" });
      s.stockOpnameLogs.unshift({ id: "opnTanpaId", date: TODAY, itemName: b.name, batchNumber: b.batchNumber, systemQty: sys, physicalQty: phys, diff: -3, note: "Opname" });
    });
    if (opnameTanpaId.status !== 200) throw new Error(`opname tanpa batchId sah ditolak: ${opnameTanpaId.error}`);
    await pastiTolak("opname angka bohong", (s) => {
      const b = s.pharmacyBatches.find((x: any) => x.id === "batA");
      b.qty = 515;
      s.stockMovements.unshift({ id: "movOpP", date: TODAY, time: "09:00", itemName: b.name, batchNumber: b.batchNumber, batchId: b.id, type: "opname", qtyChange: 15, balanceAfter: 515, note: "Opname", ref: "" });
      s.stockOpnameLogs.unshift({ id: "opnP", date: TODAY, itemName: b.name, batchNumber: b.batchNumber, batchId: b.id, systemQty: 0, physicalQty: 15, diff: 15, note: "Opname" });
    });
    await pastiTolak("imunisasi kedaluwarsa", (s) => s.immunizations.unshift({ id: "imP1", patientId: "pat2", date: TODAY, nextVisitDate: "2027-01-21", vaccines: [{ name: "Vaksin Samaran", batch: "V-EXP" }] }));
    await pastiTolak("imunisasi tanpa potong", (s) => s.immunizations.unshift({ id: "imP2", patientId: "pat2", date: TODAY, nextVisitDate: "2027-01-21", vaccines: [{ name: "Vaksin Samaran", batch: "V-1" }] }));
    await pastiTolak("imunisasi potong 2 vial 1 dosis", (s) => {
      const b = s.pharmacyBatches.find((x: any) => x.id === "batV1");
      b.qty -= 2;
      s.stockMovements.unshift({ id: "movImP", date: TODAY, time: "09:00", itemName: b.name, batchNumber: b.batchNumber, batchId: b.id, type: "keluar", qtyChange: -2, balanceAfter: b.qty, note: "Imunisasi Vaksin Samaran untuk Dewi Contoh (RM-2026-0002)", ref: "pat2" });
      s.immunizations.unshift({ id: "imP3", patientId: "pat2", date: TODAY, nextVisitDate: "2027-01-21", vaccines: [{ name: "Vaksin Samaran", batch: "V-1" }] });
    });
    // Dosis sah lalu dobelnya wajib tolak.
    const dosisSah = await save((s) => {
      const b = s.pharmacyBatches.find((x: any) => x.id === "batV1");
      b.qty -= 1;
      s.stockMovements.unshift({ id: "movImSah", date: TODAY, time: "09:00", itemName: b.name, batchNumber: b.batchNumber, batchId: b.id, type: "keluar", qtyChange: -1, balanceAfter: b.qty, note: "Imunisasi Vaksin Samaran untuk Dewi Contoh (RM-2026-0002)", ref: "pat2" });
      s.immunizations.unshift({ id: "imSah", patientId: "pat2", date: TODAY, nextVisitDate: "2027-01-21", vaccines: [{ name: "Vaksin Samaran", batch: "V-1" }] });
    });
    if (dosisSah.status !== 200) throw new Error(`dosis sah ditolak: ${dosisSah.error}`);
    await pastiTolak("dosis dobel", (s) => {
      const b = s.pharmacyBatches.find((x: any) => x.id === "batV1");
      b.qty -= 1;
      s.stockMovements.unshift({ id: "movImDobel", date: TODAY, time: "10:00", itemName: b.name, batchNumber: b.batchNumber, batchId: b.id, type: "keluar", qtyChange: -1, balanceAfter: b.qty, note: "Imunisasi Vaksin Samaran untuk Dewi Contoh (RM-2026-0002)", ref: "pat2" });
      s.immunizations.unshift({ id: "imDobel", patientId: "pat2", date: TODAY, nextVisitDate: "2027-01-21", vaccines: [{ name: "Vaksin Samaran", batch: "V-1" }] });
    });

    const CASES = Number(process.env.PROPERTY_CASES ?? 5000);
    let bookingSeq = 0;
    for (let i = 0; i < CASES; i++) {
      const kind = int(0, 9);
      if (kind <= 2) {
        // Antrean baru sah nomor berikutnya, atau rusak satu sisi.
        const date = pick([TODAY, addDays(TODAY, 1), addDays(TODAY, -1)]);
        const maxNum = st.queues.filter((q: any) => q.date === date)
          .reduce((m: number, q: any) => Math.max(m, q.number), 0);
        const q: any = {
          id: `q${i}`, date, time: "09:00", number: maxNum + 1,
          patientId: pick(["pat1", "pat2"]), room: "Ruang Bidan",
          serviceName: "", serviceCategory: "", servicePrice: 0,
          billed: false, status: "menunggu",
        };
        const rusak = int(0, 5);
        let wajibTolak = false;
        if (rusak === 1 && maxNum >= 1) { q.number = maxNum; wajibTolak = true; }
        if (rusak === 2) { q.status = pick(["karangan", "", "MENUNGGU"]); wajibTolak = true; }
        if (rusak === 3) { q.number = pick([0, -1, 1.5]); wajibTolak = true; }
        if (rusak === 4) { q.patientId = "hantu"; wajibTolak = true; }
        if (rusak === 5) { q.date = pick(["2026-02-30", "besok", ""]); wajibTolak = true; }
        const r = await save((s) => s.queues.push(q));
        if (wajibTolak && r.status === 200) throw new Error(`kasus ${i}: antrean rusak ${rusak} diterima`);
        if (!wajibTolak && r.status !== 200) throw new Error(`kasus ${i}: antrean sah ditolak: ${r.error}`);
      } else if (kind === 3) {
        // Pindah status: antar empat status sah, karangan tolak.
        const target = pick(st.queues);
        const rusak = rnd() < 0.4;
        const r = await save((s) => {
          s.queues.find((x: any) => x.id === target.id).status =
            rusak ? "karangan" : pick(QUEUE_STATUSES);
        });
        if (rusak && r.status === 200) throw new Error(`kasus ${i}: status karangan diterima`);
        if (!rusak && r.status !== 200) throw new Error(`kasus ${i}: pindah status sah ditolak: ${r.error}`);
      } else if (kind <= 5) {
        // ANC: HPL Naegele sah, atau rusak satu sisi.
        const date = addDays(TODAY, -i - 1);
        const ukDays = int(0, 270);
        const hpht = addDays(date, -ukDays);
        const uk = Math.floor(ukDays / 7);
        const rec: any = {
          id: `anc${i}`, patientId: pick(["pat1", "pat2"]), date, time: "09:00",
          visitLabel: uk < 14 ? "K1" : uk < 28 ? "K3" : "K4",
          hpht, hpl: addDays(hpht, 280), ukWeeks: String(uk),
          checklist10T: [], ksprFactors: [], ksprScore: 2, ksprGroup: "KRR",
          icd10: [], nextVisitDate: addDays(date, int(0, 28)),
        };
        const rusak = int(0, 3);
        let wajibTolak = false;
        if (rusak === 1) { rec.hpl = addDays(rec.hpl, pick([-30, -1, 1, 30])); wajibTolak = true; }
        if (rusak === 2) { rec.nextVisitDate = addDays(date, -int(1, 60)); wajibTolak = true; }
        if (rusak === 3) { rec.hpht = addDays(date, int(1, 30)); rec.hpl = addDays(rec.hpht, 280); wajibTolak = true; }
        const r = await save((s) => s.ancRecords.unshift(rec));
        if (wajibTolak && r.status === 200) throw new Error(`kasus ${i}: ANC rusak ${rusak} diterima`);
        if (!wajibTolak && r.status !== 200) throw new Error(`kasus ${i}: ANC sah ditolak: ${r.error}`);
      } else if (kind === 6) {
        // Opname sah angka nyata, atau log bohong/tanpa pasangan.
        const b = st.pharmacyBatches.find((x: any) => x.id === "batA");
        const sysQty = b.qty;
        let phys = int(0, 600);
        if (phys === sysQty) phys = sysQty + 1;
        const rusak = int(0, 3);
        let wajibTolak = false;
        const auditBefore = opnameAuditCount();
        const r = await save((s) => {
          const bb = s.pharmacyBatches.find((x: any) => x.id === "batA");
          bb.qty = phys;
          if (rusak !== 2) s.stockMovements.unshift({
            id: `movOp${i}`, date: TODAY, time: "09:00", itemName: bb.name,
            batchNumber: bb.batchNumber, batchId: bb.id, type: "opname",
            qtyChange: phys - sysQty, balanceAfter: phys, note: "Opname", ref: "",
          });
          if (rusak !== 3) s.stockOpnameLogs.unshift({
            id: `opn${i}`, date: TODAY, itemName: bb.name, batchNumber: bb.batchNumber,
            batchId: bb.id,
            systemQty: rusak === 1 ? sysQty + 7 : sysQty,
            physicalQty: rusak === 1 ? phys + 7 : phys,
            diff: phys - sysQty, note: "Opname",
          });
        });
        if (rusak !== 0) wajibTolak = true;
        if (wajibTolak && r.status === 200) throw new Error(`kasus ${i}: opname rusak ${rusak} diterima`);
        if (!wajibTolak) {
          if (r.status !== 200) throw new Error(`kasus ${i}: opname sah ditolak: ${r.error}`);
          if (opnameAuditCount() !== auditBefore + 1) throw new Error(`kasus ${i}: opname sah tanpa audit tercatat`);
        }
      } else if (kind <= 8) {
        // Imunisasi sah potong 1 vial dosis unik, atau rusak.
        const date = addDays(TODAY, -(i + 1));
        // Dosis vaksin yang sama tidak boleh dobel selamanya
        // (100x imunisasi 21 Des 2026): tiap kasus pasien baru.
        const patientId = `patIm${i}`;
        const rusak = int(0, 4);
        let wajibTolak = false;
        const r = await save((s) => {
          const b = s.pharmacyBatches.find((x: any) => x.id === "batV1");
          const rec: any = {
            id: `im${i}`, patientId, date, nextVisitDate: addDays(date, 30),
            vaccines: [{ name: "Vaksin Samaran", batch: "V-1" }],
          };
          if (rusak === 1) { rec.vaccines[0].batch = "V-EXP"; wajibTolak = true; }
          if (rusak === 2) { wajibTolak = true; } // tanpa potong stok
          if (rusak === 3) { rec.nextVisitDate = addDays(date, -1); wajibTolak = true; }
          if (rusak === 4) {
            // Dosis dobel dari catatan sah pertama.
            rec.patientId = "pat2"; rec.date = TODAY;
            rec.nextVisitDate = "2027-01-21"; wajibTolak = true;
          }
          if (rusak !== 2 && rusak !== 1) {
            b.qty -= 1;
            s.stockMovements.unshift({
              id: `movIm${i}`, date: TODAY, time: "09:00", itemName: b.name,
              batchNumber: b.batchNumber, batchId: b.id, type: "keluar",
              qtyChange: -1, balanceAfter: b.qty,
              note: `Imunisasi Vaksin Samaran untuk pasien (${rec.patientId})`,
              ref: rec.patientId,
            });
          }
          s.patients.push({ id: patientId, name: `Pasien Imun ${i}`, noRM: `RM-2026-${String(s.patients.length + 3).padStart(4, "0")}`, phone: "081200000003" });
          s.immunizations.unshift(rec);
        });
        if (wajibTolak && r.status === 200) throw new Error(`kasus ${i}: imunisasi rusak ${rusak} diterima`);
        if (!wajibTolak && r.status !== 200) throw new Error(`kasus ${i}: imunisasi sah ditolak: ${r.error}`);
      } else if (bookingSeq >= 25) {
        // Batas anti-spam booking 30/jam memang menjaga jalur ini;
        // 25 booking nyata cukup membuktikan, sisanya antrean sah.
        const maxNum = st.queues.filter((q: any) => q.date === TODAY)
          .reduce((m: number, q: any) => Math.max(m, q.number), 0);
        const r = await save((s) => s.queues.push({
          id: `qS${i}`, date: TODAY, time: "09:00", number: maxNum + 1,
          patientId: "pat2", room: "Ruang Bidan", serviceName: "",
          serviceCategory: "", servicePrice: 0, billed: false, status: "menunggu",
        }));
        if (r.status !== 200) throw new Error(`kasus ${i}: antrean sah ditolak: ${r.error}`);
      } else {
        // Booking publik daftar saja, lalu konfirmasi jadi antrean.
        bookingSeq++;
        const phone = `0813${String(10000000 + bookingSeq)}`;
        const date = addDays(TODAY, int(0, 30));
        const pub = await call(env, "getPublicBooking", { date });
        if (pub.status !== 200) throw new Error(`kasus ${i}: booking publik gagal dimuat`);
        for (const k of ["services", "slots", "occupied", "servicePrice", "price"]) {
          if (k in pub.result) throw new Error(`kasus ${i}: booking publik membocorkan ${k}`);
        }
        const sub = await call(env, "submitPublicBooking", {
          name: "Pasien Booking Samaran", phone, date,
          note: "Kontrol rutin", website: "",
          serviceName: "Karangan", servicePrice: 999999, time: "08:00",
        });
        if (sub.status !== 200) throw new Error(`kasus ${i}: booking publik ditolak: ${sub.error}`);
        st = await refresh();
        const booking = st.bookings.find((b: any) => b.phone === phone && b.status === "menunggu");
        if (!booking) throw new Error(`kasus ${i}: booking tidak tersimpan menunggu`);
        if (booking.serviceName !== "" || booking.servicePrice !== 0 || booking.time !== "") {
          throw new Error(`kasus ${i}: booking menyimpan layanan/biaya/jam karangan`);
        }
        const maxNum = st.queues.filter((q: any) => q.date === date)
          .reduce((m: number, q: any) => Math.max(m, q.number), 0);
        const r = await save((s) => {
          s.queues.push({
            id: `qB${i}`, date, time: "", number: maxNum + 1,
            patientId: "pat1", room: "Ruang Bidan", serviceName: "",
            serviceCategory: "", servicePrice: 0, billed: false, status: "menunggu",
          });
          s.bookings.find((b: any) => b.id === booking.id).status = "dikonfirmasi";
        });
        if (r.status !== 200) throw new Error(`kasus ${i}: konfirmasi booking ditolak: ${r.error}`);
        const after = st.bookings.find((b: any) => b.id === booking.id);
        if (!after || after.status !== "dikonfirmasi") throw new Error(`kasus ${i}: booking tidak terkonfirmasi`);
      }
    }

    // Display publik: menunggu urut nomor, hanya inisial.
    const disp = await call(env, "getPublicDisplay", { date: TODAY });
    expect(disp.status).toBe(200);
    const nums = disp.result.waiting.map((w: any) => w.number);
    expect(nums).toEqual([...nums].sort((a: number, b: number) => a - b));
    for (const w of disp.result.waiting) {
      if (!/^([A-Z]\. )*[A-Z]\.$/.test(w.initials)) throw new Error(`display bukan inisial: ${w.initials}`);
    }
    console.log(`property antrean+jadwal: terima=${accepted} tolak=${rejected} antrean=${st.queues.length} anc=${st.ancRecords.length} imunisasi=${st.immunizations.length} opname=${st.stockOpnameLogs.length} booking=${bookingSeq}`);
    expect(accepted).toBeGreaterThan(CASES / 10);
    expect(rejected).toBeGreaterThan(CASES / 10);
  }, 300000);
});
