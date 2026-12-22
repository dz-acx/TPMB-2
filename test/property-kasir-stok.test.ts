// 100x property-checker kasir + stok obat/vaksin (21 Des 2026).
// Jalankan: bun test test/property-kasir-stok.test.ts
// Invarian yang dikunci atas logika server ASLI (jalur saveAppState
// Worker + D1 tiruan, data samaran):
// Kasir: total = jumlah item, tidak negatif, lunas wajib metode sah
//   dan paidAmount = total, belum lunas paidAmount 0, nomor tagihan
//   tidak dobel, tagihan lunas tidak berubah tanpa koreksi teraudit.
// Stok: qty batch tidak pernah minus, keluar terikat batch nyata,
//   FEFO batch berlaku kedaluwarsa terdekat habis dulu, batch
//   kedaluwarsa tidak pernah keluar sebagai penyerahan, kartu stok
//   konsisten: sisa batch = mutasi masuk awal + semua mutasinya.
// 5.000 kasus acak berbenih tetap (mulberry32, seed 20261221):
// operasi sah wajib diterima (liveness), operasi rusak wajib
// ditolak tanpa mengubah isi tersimpan, dan sesudah tiap terima
// seluruh invarian diperiksa ulang pada keadaan tersimpan.
import { describe, expect, test } from "bun:test";
import worker from "../src/worker";

const TODAY = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Makassar" }).format(new Date());
function baseState(): any {
  return {
    settings: {
      practiceName: "TPMB Samaran", bidanName: "Bidan Samaran",
      tariffs: [{ id: "anc", name: "ANC Samaran", category: "Kehamilan", price: 75000 }],
      satusehat: {},
    },
    queueDisplay: { marker: "awal" },
    counters: { noRM: 2, invoice: 3, queueByDate: {} },
    patients: [
      { id: "pat1", name: "Siti Samaran", noRM: "RM-2026-0001" },
      { id: "pat2", name: "Dewi Contoh", noRM: "RM-2026-0002" },
    ],
    queues: [], kbRecords: [], immunizations: [], stockOpnameLogs: [],
    pharmacyBatches: [
      { id: "batExp", name: "Obat Samaran", category: "Obat", batchNumber: "EXP-1", expiryDate: "2020-01-01", qty: 50, unit: "tablet", price: 1000, minStock: 1 },
      { id: "batA", name: "Obat Samaran", category: "Obat", batchNumber: "A-1", expiryDate: "2030-01-01", qty: 400, unit: "tablet", price: 1000, minStock: 1 },
      { id: "batB", name: "Obat Samaran", category: "Obat", batchNumber: "B-1", expiryDate: "2031-01-01", qty: 400, unit: "tablet", price: 1000, minStock: 1 },
      { id: "batV1", name: "Vaksin Samaran", category: "Vaksin", batchNumber: "V-1", expiryDate: "2030-06-01", qty: 200, unit: "vial", price: 0, minStock: 1 },
      { id: "batV2", name: "Vaksin Samaran", category: "Vaksin", batchNumber: "V-2", expiryDate: "2031-06-01", qty: 200, unit: "vial", price: 0, minStock: 1 },
    ],
    stockMovements: [
      { id: "mov_awal_a", date: "2026-12-01", time: "08:00", itemName: "Obat Samaran", batchNumber: "A-1", batchId: "batA", type: "masuk", qtyChange: 400, balanceAfter: 400, note: "Stok batch baru", ref: "" },
      { id: "mov_awal_b", date: "2026-12-01", time: "08:00", itemName: "Obat Samaran", batchNumber: "B-1", batchId: "batB", type: "masuk", qtyChange: 400, balanceAfter: 400, note: "Stok batch baru", ref: "" },
      { id: "mov_awal_v1", date: "2026-12-01", time: "08:00", itemName: "Vaksin Samaran", batchNumber: "V-1", batchId: "batV1", type: "masuk", qtyChange: 200, balanceAfter: 200, note: "Stok batch baru", ref: "" },
      { id: "mov_awal_v2", date: "2026-12-01", time: "08:00", itemName: "Vaksin Samaran", batchNumber: "V-2", batchId: "batV2", type: "masuk", qtyChange: 200, balanceAfter: 200, note: "Stok batch baru", ref: "" },
      { id: "mov_awal_exp", date: "2026-12-01", time: "08:00", itemName: "Obat Samaran", batchNumber: "EXP-1", batchId: "batExp", type: "masuk", qtyChange: 50, balanceAfter: 50, note: "Stok batch baru", ref: "" },
    ],
    invoices: [
      { id: "invOpen", invoiceNo: "INV-20261201-001", patientId: "pat1", date: "2026-12-01", items: [{ name: "ANC Samaran", qty: 1, price: 75000 }], total: 75000, paidAmount: 0, method: "", status: "belum_lunas" },
      { id: "invPaid", invoiceNo: "INV-20261201-002", patientId: "pat1", date: "2026-12-01", items: [{ name: "ANC Samaran", qty: 2, price: 75000 }], total: 150000, paidAmount: 150000, method: "Tunai", status: "lunas" },
    ],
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
    headers: { "content-type": "application/json", origin: "https://uji.local", "cf-connecting-ip": `10.9.0.${++ipSeq % 250}` },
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

const METHODS = ["Tunai", "QRIS", "Transfer"];
function checkInvariants(st: any, label: string) {
  const seenNo = new Set<string>();
  for (const inv of st.invoices) {
    const sum = inv.items.reduce((s: number, it: any) => s + (it.qty ?? 1) * (it.price ?? 0), 0);
    if (Math.abs(inv.total - sum) > 0.001) throw new Error(`${label}: total ${inv.id} ${inv.total} != jumlah item ${sum}`);
    if (!(inv.total >= 0)) throw new Error(`${label}: total negatif ${inv.id}`);
    if (inv.status === "lunas") {
      if (!METHODS.includes(inv.method)) throw new Error(`${label}: lunas tanpa metode sah ${inv.id}`);
      if (Math.abs(inv.paidAmount - inv.total) > 0.001) throw new Error(`${label}: paidAmount lunas != total ${inv.id}`);
    } else if (inv.status === "belum_lunas") {
      if (inv.paidAmount !== 0) throw new Error(`${label}: belum lunas paidAmount != 0 ${inv.id}`);
    } else throw new Error(`${label}: status asing ${inv.id}`);
    const no = String(inv.invoiceNo ?? "").trim().toLowerCase();
    if (no) {
      if (seenNo.has(no)) throw new Error(`${label}: nomor tagihan dobel ${no}`);
      seenNo.add(no);
    }
  }
  for (const b of st.pharmacyBatches) {
    if (!(b.qty >= 0)) throw new Error(`${label}: stok minus ${b.id} ${b.qty}`);
    const movs = st.stockMovements.filter((m: any) => m.batchId === b.id);
    const sum = movs.reduce((s: number, m: any) => s + m.qtyChange, 0);
    if (Math.abs(sum - b.qty) > 0.001) throw new Error(`${label}: kartu stok ${b.id} jumlah mutasi ${sum} != sisa ${b.qty}`);
    for (const m of movs) {
      if (m.type === "keluar" && b.expiryDate < TODAY) throw new Error(`${label}: batch kedaluwarsa keluar ${b.id}`);
    }
  }
}

describe("100x property kasir + stok, 5000 kasus acak", () => {
  test("invarian pegang di semua keadaan tersimpan, operasi rusak ditolak utuh", async () => {
    const { env, store } = fakeEnv(baseState());
    const setup = await call(env, "setupFirstPin", { pin: "246810" });
    expect(setup.status).toBe(200);
    const token = setup.result.token as string;
    const rnd = mulberry32(20261221);
    const pick = <T,>(xs: T[]) => xs[Math.floor(rnd() * xs.length)] as T;
    const int = (lo: number, hi: number) => lo + Math.floor(rnd() * (hi - lo + 1));
    let version: unknown = null, hash: unknown = null;
    const refresh = async () => {
      const base = (await call(env, "getAppState", { token })).result;
      version = base.version; hash = base.stateHash;
      return JSON.parse(base.stateJson);
    };
    let st = await refresh();
    let accepted = 0, rejected = 0, seq = 100;
    const save = async (mutate: (s: any) => void) => {
      const beforeRaw = store.get("tpmb_pribadi_state_v1");
      const next = JSON.parse(JSON.stringify(st));
      mutate(next);
      next.bookings = []; next.auditLogs = [];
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

    // Kasus pasti penambal lubang bug tanam: jalur koreksi tagihan
    // lunas, item kosong, bayar negatif, opname/manual, harga batch
    // negatif, mutasi tak cocok batch, masuk ke batch lama.
    const pastiTolak = async (label: string, mutate: (s: any) => void) => {
      const r = await save(mutate);
      if (r.status === 200) throw new Error(`kasus pasti diterima: ${label}`);
    };
    await pastiTolak("item kosong", (s) => s.invoices.unshift({
      id: "invPasti1", invoiceNo: "INV-20261221-901", patientId: "pat1", date: TODAY,
      items: [], total: 0, paidAmount: 0, method: "", status: "belum_lunas",
    }));
    await pastiTolak("bayar negatif", (s) => s.invoices.unshift({
      id: "invPasti2", invoiceNo: "INV-20261221-902", patientId: "pat1", date: TODAY,
      items: [{ name: "ANC", qty: 1, price: 75000 }], total: 75000, paidAmount: -1, method: "", status: "belum_lunas",
    }));
    await pastiTolak("koreksi alasan pendek", (s) => {
      const inv = s.invoices.find((x: any) => x.id === "invPaid");
      inv.items = [{ name: "ANC Samaran", qty: 1, price: 75000 }];
      inv.corrections = [{ reason: "x", at: TODAY }];
    });
    const koreksi = await save((s) => {
      const inv = s.invoices.find((x: any) => x.id === "invPaid");
      inv.items = [{ name: "ANC Samaran", qty: 1, price: 75000 }];
      inv.corrections = [{ reason: "Salah catat jumlah layanan", at: TODAY }];
    });
    if (koreksi.status !== 200) throw new Error(`koreksi sah ditolak: ${koreksi.error}`);
    await pastiTolak("harga batch negatif", (s) => {
      s.pharmacyBatches.find((b: any) => b.id === "batA").price = -1;
    });
    await pastiTolak("mutasi nama tak cocok", (s) => {
      const b = s.pharmacyBatches.find((x: any) => x.id === "batA");
      b.qty -= 1;
      s.stockMovements.unshift({
        id: "movPasti1", date: TODAY, time: "09:00", itemName: "Obat Lain",
        batchNumber: "A-1", batchId: "batA", type: "keluar", qtyChange: -1,
        balanceAfter: b.qty, note: "Penyerahan", ref: "",
      });
    });
    await pastiTolak("masuk batch lama tanpa manual", (s) => {
      const b = s.pharmacyBatches.find((x: any) => x.id === "batA");
      b.qty += 1;
      s.stockMovements.unshift({
        id: "movPasti2", date: TODAY, time: "09:00", itemName: b.name,
        batchNumber: b.batchNumber, batchId: b.id, type: "masuk", qtyChange: 1,
        balanceAfter: b.qty, note: "Kiriman", ref: "",
      });
    });
    await pastiTolak("keluar batch kedaluwarsa", (s) => {
      const b = s.pharmacyBatches.find((x: any) => x.id === "batExp");
      b.qty -= 1;
      s.stockMovements.unshift({
        id: "movPasti3", date: TODAY, time: "09:00", itemName: b.name,
        batchNumber: b.batchNumber, batchId: b.id, type: "keluar", qtyChange: -1,
        balanceAfter: b.qty, note: "Penyerahan", ref: "",
      });
    });

    const CASES = Number(process.env.PROPERTY_CASES ?? 5000);
    for (let i = 0; i < CASES; i++) {
      const kind = int(0, 9);
      if (kind <= 3) {
        // Tagihan baru: sah, atau rusak satu sisi.
        const items = Array.from({ length: int(1, 4) }, (_, k) => ({
          name: `Layanan ${k}`, qty: int(1, 5), price: pick([0, 1000, 35000, 75000, 150000]),
        }));
        const total = items.reduce((s, it) => s + it.qty * it.price, 0);
        const lunas = rnd() < 0.5;
        const inv: any = {
          id: `invP${i}`, invoiceNo: `INV-20261221-${++seq}`, patientId: pick(["pat1", "pat2"]),
          date: TODAY, items, total, paidAmount: lunas ? total : 0,
          method: lunas ? pick(METHODS) : "", status: lunas ? "lunas" : "belum_lunas",
        };
        const rusak = int(0, 5);
        let wajibTolak = false;
        if (rusak === 1) { inv.total = -int(1, 99999); wajibTolak = true; }
        if (rusak === 2) { inv.items[0].price = -1000; wajibTolak = true; }
        if (rusak === 3) { inv.status = "lunas"; inv.method = pick(["", "Barter"]); wajibTolak = true; }
        if (rusak === 4) { inv.invoiceNo = "INV-20261201-001"; wajibTolak = true; }
        if (rusak === 5) { inv.total = total + int(1, 50000); } // total kiriman bohong: dihitung ulang, tetap terima
        const r = await save((s) => s.invoices.unshift(inv));
        if (wajibTolak && r.status === 200) throw new Error(`kasus ${i}: tagihan rusak ${rusak} diterima`);
        if (!wajibTolak && r.status !== 200) throw new Error(`kasus ${i}: tagihan sah ditolak: ${r.error}`);
      } else if (kind === 4) {
        // Edit tagihan lunas tanpa koreksi: wajib tolak.
        const r = await save((s) => {
          const inv = s.invoices.find((x: any) => x.id === "invPaid");
          inv.items = [{ name: "ANC Samaran", qty: pick([2, 3, 4, 5, 9]), price: 75000 }];
        });
        if (r.status === 200) throw new Error(`kasus ${i}: tagihan lunas berubah tanpa koreksi`);
      } else if (kind <= 7) {
        // Penyerahan stok: alokasi FEFO sah, atau rusak satu sisi.
        const item = pick(["Obat Samaran", "Vaksin Samaran"]);
        const pool = st.pharmacyBatches
          .filter((b: any) => b.name === item && b.expiryDate >= TODAY && b.qty > 0)
          .sort((a: any, b: any) => a.expiryDate.localeCompare(b.expiryDate));
        const usable = pool.reduce((s: number, b: any) => s + b.qty, 0);
        if (usable === 0) continue;
        const rusak = int(0, 4);
        let take = int(1, Math.min(3, usable));
        let wajibTolak = false;
        const alloc: { batch: any; qty: number }[] = [];
        if (rusak === 1) { take = usable + int(1, 50); wajibTolak = true; }
        if (rusak === 2 && pool.length > 1) {
          // Lewati batch FEFO terdekat, ambil dari batch berikutnya.
          alloc.push({ batch: pool[pool.length - 1], qty: Math.min(take, pool[pool.length - 1].qty) });
          wajibTolak = alloc[0]!.qty > 0;
        } else if (rusak === 3) {
          const exp = st.pharmacyBatches.find((b: any) => b.expiryDate < TODAY && b.qty > 0);
          if (exp) { alloc.push({ batch: exp, qty: 1 }); wajibTolak = true; }
        }
        if (alloc.length === 0) {
          let sisa = take;
          for (const b of pool) {
            const q = Math.min(b.qty, sisa);
            if (q > 0) alloc.push({ batch: b, qty: q });
            sisa -= q;
            if (sisa <= 0) break;
          }
          if (sisa > 0) alloc.push({ batch: pool[0], qty: sisa }); // melebihi stok batch: wajib tolak
        }
        const r = await save((s) => {
          for (const a of alloc) {
            const b = s.pharmacyBatches.find((x: any) => x.id === a.batch.id);
            b.qty -= a.qty;
            s.stockMovements.unshift({
              id: `movP${i}_${a.batch.id}`, date: TODAY, time: "09:00",
              itemName: b.name, batchNumber: b.batchNumber, batchId: b.id,
              type: "keluar", qtyChange: -a.qty, balanceAfter: b.qty, note: "Penyerahan", ref: "",
            });
          }
        });
        if (wajibTolak && r.status === 200) throw new Error(`kasus ${i}: stok rusak ${rusak} diterima`);
        if (!wajibTolak && r.status !== 200) throw new Error(`kasus ${i}: penyerahan sah ditolak: ${r.error}`);
      } else if (kind === 8) {
        // Batch baru + mutasi masuk sah, atau qty tanpa mutasi rusak.
        const qty = int(1, 20);
        const rusak = rnd() < 0.5;
        const r = await save((s) => {
          s.pharmacyBatches.push({
            id: `batP${i}`, name: "Obat Samaran", category: "Obat", batchNumber: `P-${i}`,
            expiryDate: "2032-01-01", qty, unit: "tablet", price: 1000, minStock: 1,
          });
          if (!rusak) s.stockMovements.unshift({
            id: `movP${i}_baru`, date: TODAY, time: "09:00", itemName: "Obat Samaran",
            batchNumber: `P-${i}`, batchId: `batP${i}`, type: "masuk",
            qtyChange: qty, balanceAfter: qty, note: "Stok batch baru", ref: "",
          });
        });
        if (rusak && r.status === 200) throw new Error(`kasus ${i}: batch baru tanpa mutasi diterima`);
        if (!rusak && r.status !== 200) throw new Error(`kasus ${i}: batch baru sah ditolak: ${r.error}`);
      } else {
        // Qty batch diubah langsung tanpa mutasi: wajib tolak.
        const r = await save((s) => {
          const b = pick(s.pharmacyBatches.filter((x: any) => x.qty > 0));
          b.qty += int(1, 10);
        });
        if (r.status === 200) throw new Error(`kasus ${i}: qty langsung tanpa mutasi diterima`);
      }
    }
    console.log(`property kasir+stok: terima=${accepted} tolak=${rejected} tagihan=${st.invoices.length} batch=${st.pharmacyBatches.length}`);
    expect(accepted).toBeGreaterThan(CASES / 10);
    expect(rejected).toBeGreaterThan(CASES / 10);
  }, 300000);
});
