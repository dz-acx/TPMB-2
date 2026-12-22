// Uji regresi audit 21 Des 2026 nomor 3-5 SAJA.
// Jalankan: bun test test/regression-audit-3-5.test.ts
// Kelas yang dijaga (checklist local-bug-hunt: business-logic):
// (3) validasi klinis keadaan akhir saat EDIT catatan lama — MEC 4,
//     No. RM kembar, qty/kedaluwarsa batch dimanipulasi;
// (4) total tagihan dihitung ulang dari item, lunas wajib metode sah,
//     total/item negatif ditolak, tagihan lama tampil apa adanya;
// (5) stok keluar terikat batch nyata + alokasi FEFO diperiksa,
//     keluar melebihi stok dan batch kedaluwarsa ditolak.
// Data lama yang tidak berubah tidak boleh terkunci, dan jalan
// koreksi yang sudah ada (Koreksi Bidan beralasan, opname, Cabut KB)
// tetap jalan. Semua data samaran, dua peran, Worker asli + D1 tiruan.
import { describe, expect, test } from "bun:test";
import worker from "../src/worker";

function baseState(): any {
  return {
    settings: {
      practiceName: "TPMB Samaran", bidanName: "Bidan Samaran",
      tariffs: [{ id: "anc", name: "ANC Samaran", category: "Kehamilan", price: 75000 }],
      satusehat: {}, vaccines: [{ id: "vSamaran", name: "Vaksin Samaran" }],
    },
    queueDisplay: { marker: "awal" },
    counters: { noRM: 2, invoice: 3, queueByDate: {} },
    patients: [
      { id: "pat1", name: "Siti Samaran", noRM: "RM-2026-0001" },
      { id: "pat2", name: "Dewi Contoh", noRM: "RM-2026-0002" },
    ],
    queues: [],
    kbRecords: [
      { id: "kb1", patientId: "pat1", date: "2026-12-01", actionType: "Pasang Baru", method: "Implan", mecCategory: 1, mecOverrideReason: "", note: "" },
      // Catatan lama kategori 4 dari masa sebelum perbaikan.
      { id: "kbLama4", patientId: "pat1", date: "2025-01-01", actionType: "Pasang Baru", method: "Pil Kombinasi", mecCategory: 4, mecOverrideReason: "", note: "lama" },
      { id: "kb3", patientId: "pat2", date: "2026-12-02", actionType: "Suntik Ulang", method: "Suntik 3 Bulan", mecCategory: 3, mecOverrideReason: "Metode lain ditolak ibu sesudah konseling", note: "" },
    ],
    pharmacyBatches: [
      { id: "batExp", name: "Obat Samaran", category: "Obat", batchNumber: "EXP-1", expiryDate: "2020-01-01", qty: 5, unit: "tablet", price: 1000, minStock: 1 },
      { id: "batA", name: "Obat Samaran", category: "Obat", batchNumber: "A-1", expiryDate: "2030-01-01", qty: 5, unit: "tablet", price: 1000, minStock: 1 },
      { id: "batB", name: "Obat Samaran", category: "Obat", batchNumber: "B-1", expiryDate: "2031-01-01", qty: 5, unit: "tablet", price: 1000, minStock: 1 },
      { id: "batV1", name: "Vaksin Samaran", category: "Vaksin", batchNumber: "V-1", expiryDate: "2030-06-01", qty: 3, unit: "vial", price: 0, minStock: 1 },
      { id: "batV2", name: "Vaksin Samaran", category: "Vaksin", batchNumber: "V-2", expiryDate: "2031-06-01", qty: 3, unit: "vial", price: 0, minStock: 1 },
    ],
    stockMovements: [
      { id: "mov_lama", date: "2026-12-01", time: "08:00", itemName: "Obat Samaran", batchNumber: "A-1", batchId: "batA", type: "masuk", qtyChange: 5, balanceAfter: 5, note: "Stok batch baru", ref: "" },
    ],
    stockOpnameLogs: [],
    immunizations: [],
    invoices: [
      { id: "invOpen", invoiceNo: "INV-20261201-001", patientId: "pat1", date: "2026-12-01", items: [{ name: "ANC Samaran", qty: 1, price: 75000 }], total: 75000, paidAmount: 0, method: "", status: "belum_lunas" },
      { id: "invPaid", invoiceNo: "INV-20261201-002", patientId: "pat1", date: "2026-12-01", items: [{ name: "ANC Samaran", qty: 2, price: 75000 }], total: 150000, paidAmount: 150000, method: "Tunai", status: "lunas" },
      // Tagihan lama lunas tanpa metode tercatat.
      { id: "invLegacy", invoiceNo: "INV-20250101-003", patientId: "pat2", date: "2025-01-01", items: [{ name: "ANC Samaran", qty: 1, price: 50000 }], total: 50000, paidAmount: 50000, method: "", status: "lunas" },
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
    headers: {
      "content-type": "application/json",
      origin: "https://uji.local",
      "cf-connecting-ip": `10.2.0.${++ipSeq % 250}`,
    },
    body: JSON.stringify({ action, args }),
  }), env);
  const text = await res.text();
  let json: any = null;
  try { json = JSON.parse(text); } catch { /* biarkan null */ }
  return { status: res.status, text, json, result: json?.result, error: json?.error as string | undefined };
}

async function seeded(state: any = baseState()) {
  const { env, store } = fakeEnv(state);
  const setup = await call(env, "setupFirstPin", { pin: "246810" });
  expect(setup.status).toBe(200);
  const bidanToken = setup.result.token as string;
  expect((await call(env, "setPin", { token: bidanToken, target: "asisten", pin: "975310" })).status).toBe(200);
  const asisten = await call(env, "login", { role: "asisten", pin: "975310" });
  expect(asisten.status).toBe(200);

  const stored = () => JSON.parse(store.get("tpmb_pribadi_state_v1") ?? "{}");
  const save = async (token: string, mutate: (st: any) => void) => {
    const base = (await call(env, "getAppState", { token })).result;
    const st = JSON.parse(base.stateJson);
    mutate(st);
    st.bookings = [];
    st.auditLogs = [];
    return call(env, "saveAppState", {
      token, stateJson: JSON.stringify(st),
      baseVersion: base.version, baseHash: base.stateHash,
    });
  };
  const expectReject = async (token: string, mutate: (st: any) => void, part: string) => {
    const beforeRaw = store.get("tpmb_pribadi_state_v1");
    const beforeVersion = store.get("tpmb_state_version");
    const r = await save(token, mutate);
    expect(r.status).toBe(400);
    expect(r.error ?? "").toContain(part);
    expect((r.error ?? "").toLowerCase()).not.toContain("server");
    // Penolakan tidak mengubah isi maupun versi tersimpan.
    expect(store.get("tpmb_pribadi_state_v1")).toBe(beforeRaw);
    expect(store.get("tpmb_state_version")).toBe(beforeVersion);
    return r;
  };
  return { env, store, bidanToken, asistenToken: asisten.result.token as string, stored, save, expectReject };
}

let movSeq = 0;
function movement(batch: any, type: string, qtyChange: number, balanceAfter: number, extra: any = {}) {
  return {
    id: `mov_uji_${++movSeq}`, date: "2026-12-21", time: "09:00",
    itemName: batch.name, batchNumber: batch.batchNumber, batchId: batch.id,
    type, qtyChange, balanceAfter, note: "", ref: "", ...extra,
  };
}
const batchOf = (st: any, id: string) => st.pharmacyBatches.find((b: any) => b.id === id);

describe("audit #3 edit KB WHO MEC keadaan akhir", () => {
  test("edit lama ke kategori 4 / cabut jadi pasang / alasan kategori 3 dihapus: ditolak dua peran", async () => {
    const { bidanToken, asistenToken, expectReject } = await seeded();
    for (const token of [bidanToken, asistenToken]) {
      await expectReject(token, (st) => { st.kbRecords[0].mecCategory = 4; }, "WHO MEC kategori 4");
      await expectReject(token, (st) => { st.kbRecords[0].actionType = "Cabut"; st.kbRecords[0].mecCategory = 4; st.kbRecords[0].actionType = "Pasang Baru"; }, "WHO MEC kategori 4");
      await expectReject(token, (st) => { st.kbRecords[2].mecOverrideReason = ""; }, "kategori 3 wajib");
      await expectReject(token, (st) => { st.kbRecords[0].mecCategory = 0; }, "kategori WHO MEC harus 1 sampai 4");
      await expectReject(token, (st) => { st.kbRecords[0].actionType = "Tindakan Karangan"; st.kbRecords[0].mecCategory = 4; }, "jenis tindakan KB tidak dikenal");
      await expectReject(token, (st) => {
        st.kbRecords.unshift({ id: "kbBaru4", patientId: "pat1", date: "2026-12-21", actionType: "Ganti Cara", method: "Implan", mecCategory: 4, mecAnswers: { kanker_payudara: true }, mecOverrideReason: "alasan apa pun", note: "" });
      }, "WHO MEC kategori 4");
    }
  });

  test("catatan lama kategori 4 tidak terkunci: ubah catatan bebas jalan, koreksi ke sah jalan, Cabut jalan", async () => {
    const { bidanToken, save, stored, expectReject } = await seeded();
    // Hanya catatan bebas berubah: keadaan klinis lama tidak dinilai ulang.
    expect((await save(bidanToken, (st) => { st.kbRecords[1].note = "lama, dilengkapi"; })).status).toBe(200);
    // Koreksi kategori 4 -> 3 tanpa alasan ditolak, dengan alasan jalan.
    await expectReject(bidanToken, (st) => { st.kbRecords[1].mecCategory = 3; }, "kategori 3 wajib");
    expect((await save(bidanToken, (st) => {
      st.kbRecords[1].mecCategory = 3;
      st.kbRecords[1].mecOverrideReason = "Skrining lama salah baca, sudah dikonseling ulang";
    })).status).toBe(200);
    // Cabut berkategori 4 adalah pelayanan yang justru wajib bisa dicatat.
    expect((await save(bidanToken, (st) => {
      st.kbRecords.unshift({ id: "kbCabut", patientId: "pat1", date: "2026-12-21", actionType: "Cabut", method: "IUD / AKDR", mecCategory: 4, mecAnswers: { pid_infeksi: true }, mecOverrideReason: "", note: "" });
    })).status).toBe(200);
    expect(stored().kbRecords.find((r: any) => r.id === "kbCabut").mecCategory).toBe(4);
  });
});

describe("audit #3 No. RM kembar hasil edit", () => {
  test("edit No. RM menabrak pasien lain (termasuk beda huruf/spasi) dan No. RM kosong ditolak", async () => {
    const { bidanToken, asistenToken, save, stored, expectReject } = await seeded();
    for (const token of [bidanToken, asistenToken]) {
      await expectReject(token, (st) => { st.patients[1].noRM = "RM-2026-0001"; }, "No. RM RM-2026-0001 sudah dipakai");
      await expectReject(token, (st) => { st.patients[1].noRM = " rm-2026-0001 "; }, "sudah dipakai catatan lain");
      await expectReject(token, (st) => { st.patients[1].noRM = ""; }, "No. RM pasien wajib diisi");
      await expectReject(token, (st) => {
        st.patients.unshift({ id: "patBaru", name: "Baru Samaran", noRM: "RM-2026-0002" });
      }, "sudah dipakai catatan lain");
      // Id kembar untuk menyelundupkan salinan kedua juga ditolak.
      await expectReject(token, (st) => {
        st.patients.push({ id: "pat1", name: "Salinan Samaran", noRM: "RM-2026-0099" });
      }, "penanda yang sama");
    }
    expect((await save(bidanToken, (st) => { st.patients[1].noRM = "RM-2026-0003"; })).status).toBe(200);
    expect(stored().patients[1].noRM).toBe("RM-2026-0003");
  });

  test("kembar lama persis sama tidak mengunci simpan lain, menyelesaikannya jalan", async () => {
    const state = baseState();
    state.patients[1].noRM = "RM-2026-0001";
    const { bidanToken, save, expectReject } = await seeded(state);
    expect((await save(bidanToken, (st) => { st.queueDisplay = { marker: "kerja hari ini" }; })).status).toBe(200);
    // Menambah kembar ketiga tetap ditolak.
    await expectReject(bidanToken, (st) => {
      st.patients.unshift({ id: "patBaru", name: "Baru Samaran", noRM: "RM-2026-0001" });
    }, "sudah dipakai catatan lain");
    expect((await save(bidanToken, (st) => { st.patients[1].noRM = "RM-2026-0007"; })).status).toBe(200);
  });
});

describe("audit #3 batch dimanipulasi lewat edit", () => {
  test("kedaluwarsa diperpanjang, identitas batch diubah, qty langsung, mutasi lama diubah/dihapus: ditolak", async () => {
    const { bidanToken, asistenToken, expectReject } = await seeded();
    for (const token of [bidanToken, asistenToken]) {
      await expectReject(token, (st) => { batchOf(st, "batExp").expiryDate = "2099-01-01"; }, "tidak bisa diubah langsung");
      await expectReject(token, (st) => { batchOf(st, "batA").batchNumber = "A-9"; }, "tidak bisa diubah langsung");
      await expectReject(token, (st) => { batchOf(st, "batA").name = "Obat Lain"; }, "tidak bisa diubah langsung");
      await expectReject(token, (st) => { batchOf(st, "batA").qty = 99; }, "tidak cocok dengan mutasi kartu stoknya");
      await expectReject(token, (st) => { batchOf(st, "batA").qty = -1; }, "stok batch tidak boleh negatif");
      await expectReject(token, (st) => { st.stockMovements[0].qtyChange = 99; }, "kartu stok lama tidak bisa diubah atau dihapus");
      // Menghapus mutasi lama: Bidan kena aturan kartu stok, Asisten
      // sudah tertahan aturan penghapusan khusus Bidan lebih dulu.
      await expectReject(token, (st) => { st.stockMovements = []; },
        token === bidanToken ? "kartu stok lama tidak bisa diubah atau dihapus" : "menghapus data hanya untuk Bidan");
    }
    // Keterangan batch (harga) hanya Bidan.
    await expectReject(asistenToken, (st) => { batchOf(st, "batA").price = 1; }, "mengubah keterangan batch hanya untuk Bidan");
  });
});

describe("audit #4 total tagihan dihitung ulang", () => {
  test("tagihan baru total dimanipulasi dihitung dari item; negatif dan lunas tanpa metode sah ditolak", async () => {
    const { bidanToken, asistenToken, save, stored, expectReject } = await seeded();
    const inv = (extra: any) => ({
      id: `invUji${Math.random()}`, invoiceNo: "INV-20261221-100", patientId: "pat1",
      date: "2026-12-21", items: [{ name: "ANC Samaran", qty: 2, price: 75000 }],
      total: 150000, paidAmount: 0, method: "", status: "belum_lunas", ...extra,
    });
    for (const token of [bidanToken, asistenToken]) {
      await expectReject(token, (st) => st.invoices.unshift(inv({ total: -5 })), "total tagihan tidak boleh negatif");
      await expectReject(token, (st) => st.invoices.unshift(inv({ items: [{ name: "ANC", qty: 1, price: -1 }] })), "harga tidak boleh negatif");
      await expectReject(token, (st) => st.invoices.unshift(inv({ items: [{ name: "ANC", qty: 0, price: 75000 }] })), "jumlah minimal 1");
      await expectReject(token, (st) => st.invoices.unshift(inv({ items: [] })), "minimal satu item");
      await expectReject(token, (st) => st.invoices.unshift(inv({ status: "lunas", method: "" })), "lunas wajib memakai metode");
      await expectReject(token, (st) => st.invoices.unshift(inv({ status: "lunas", method: "Barter" })), "tidak dikenal");
      await expectReject(token, (st) => st.invoices.unshift(inv({ status: "sebagian" })), "status tagihan harus");
      await expectReject(token, (st) => st.invoices.unshift(inv({ paidAmount: -1 })), "jumlah bayar tidak boleh negatif");
    }
    // Total kiriman 1 tidak dipercaya: tersimpan hasil hitung item.
    expect((await save(asistenToken, (st) => st.invoices.unshift(inv({ total: 1, paidAmount: 999999 })))).status).toBe(200);
    const saved = stored().invoices[0];
    expect(saved.total).toBe(150000);
    expect(saved.paidAmount).toBe(0);
    // Lunas bermetode sah: total dan jumlah bayar sama-sama hitungan item.
    expect((await save(bidanToken, (st) => st.invoices.unshift(inv({
      invoiceNo: "INV-20261221-101", total: 1, paidAmount: 1, status: "lunas", method: "QRIS",
    })))).status).toBe(200);
    expect(stored().invoices[0].total).toBe(150000);
    expect(stored().invoices[0].paidAmount).toBe(150000);
    // Item lama tanpa qty terbaca qty 1 seperti tampilan.
    expect((await save(bidanToken, (st) => st.invoices.unshift(inv({
      invoiceNo: "INV-20261221-102", items: [{ name: "ANC Samaran", price: 75000 }], total: 1,
    })))).status).toBe(200);
    expect(stored().invoices[0].total).toBe(75000);
  });

  test("edit tagihan belum lunas dihitung ulang; lunas hanya Koreksi Bidan beralasan; lama tanpa metode tidak terkunci", async () => {
    const { bidanToken, asistenToken, save, stored, expectReject } = await seeded();
    // Asisten mengedit item tagihan terbuka, total karangan dikoreksi hitungan.
    expect((await save(asistenToken, (st) => {
      const i = st.invoices.find((x: any) => x.id === "invOpen");
      i.items = [{ name: "ANC Samaran", qty: 3, price: 75000 }];
      i.total = 1;
    })).status).toBe(200);
    expect(stored().invoices.find((x: any) => x.id === "invOpen").total).toBe(225000);
    // Menandai lunas tanpa metode lewat edit ditolak; dengan metode jalan.
    await expectReject(asistenToken, (st) => {
      const i = st.invoices.find((x: any) => x.id === "invOpen");
      i.status = "lunas"; i.method = ""; i.paidAmount = 225000;
    }, "lunas wajib memakai metode");
    expect((await save(asistenToken, (st) => {
      const i = st.invoices.find((x: any) => x.id === "invOpen");
      i.status = "lunas"; i.method = "Transfer"; i.paidAmount = 1;
    })).status).toBe(200);
    expect(stored().invoices.find((x: any) => x.id === "invOpen").paidAmount).toBe(225000);

    // Tagihan lunas: Asisten tidak bisa, Bidan tanpa alasan tidak bisa.
    const editPaid = (st: any) => {
      const i = st.invoices.find((x: any) => x.id === "invPaid");
      i.items = [{ name: "ANC Samaran", qty: 1, price: 75000 }];
      i.total = 1;
    };
    await expectReject(asistenToken, editPaid, "hanya bisa dikoreksi Bidan");
    await expectReject(bidanToken, editPaid, "wajib lewat jalur Koreksi");
    expect((await save(bidanToken, (st) => {
      editPaid(st);
      const i = st.invoices.find((x: any) => x.id === "invPaid");
      i.corrections = [{ at: "2026-12-21T00:00:00.000Z", reason: "Salah catat jumlah layanan", before: {}, after: {} }];
    })).status).toBe(200);
    const corrected = stored().invoices.find((x: any) => x.id === "invPaid");
    expect(corrected.total).toBe(75000);
    expect(corrected.paidAmount).toBe(75000);

    // Tagihan lama lunas tanpa metode: tampil apa adanya, simpan lain
    // dan penguncian shift tetap jalan.
    expect(stored().invoices.find((x: any) => x.id === "invLegacy").method).toBe("");
    expect((await save(bidanToken, (st) => {
      const i = st.invoices.find((x: any) => x.id === "invLegacy");
      i.locked = true; i.shiftId = "shift-uji";
      st.queueDisplay = { marker: "tutup shift" };
    })).status).toBe(200);
    expect(stored().invoices.find((x: any) => x.id === "invLegacy").total).toBe(50000);
  });
});

describe("audit #5 stok keluar terikat batch nyata + FEFO", () => {
  test("batch karangan, keluar melebihi stok, batch kedaluwarsa, dan lompat FEFO ditolak", async () => {
    const { bidanToken, asistenToken, expectReject } = await seeded();
    for (const token of [bidanToken, asistenToken]) {
      // Batch karangan: mutasi tanpa batch nyata.
      await expectReject(token, (st) => {
        st.stockMovements.unshift({
          id: "mov_karangan", date: "2026-12-21", time: "09:00", itemName: "Obat Samaran",
          batchNumber: "TIDAK-ADA", batchId: "batKarangan", type: "keluar",
          qtyChange: -1, balanceAfter: 0, note: "Penyerahan FEFO", ref: "",
        });
      }, "tidak menunjuk satu batch nyata");
      // Keluar melebihi stok berlaku (5+5) walau batch kedaluwarsa ada 5 lagi.
      await expectReject(token, (st) => {
        const a = batchOf(st, "batA"); const b = batchOf(st, "batB");
        a.qty = 0; b.qty = 0;
        st.stockMovements.unshift(movement(b, "keluar", -6, -1), movement(a, "keluar", -5, 0));
      }, "tidak boleh negatif");
      await expectReject(token, (st) => {
        const a = batchOf(st, "batA"); const b = batchOf(st, "batB");
        a.qty = 0; b.qty = 0;
        st.stockMovements.unshift(movement(b, "keluar", -5, 0), movement(a, "keluar", -5, 0));
        st.stockMovements.unshift(movement(a, "keluar", -1, 0));
      }, "tidak cocok");
      // Batch kedaluwarsa tidak bisa keluar sebagai penyerahan.
      await expectReject(token, (st) => {
        const e = batchOf(st, "batExp");
        e.qty = 4;
        st.stockMovements.unshift(movement(e, "keluar", -1, 4, { note: "Penyerahan FEFO" }));
      }, "sudah kedaluwarsa");
      // Lompat FEFO: mengambil batch B padahal A masih ada.
      await expectReject(token, (st) => {
        const b = batchOf(st, "batB");
        b.qty = 3;
        st.stockMovements.unshift(movement(b, "keluar", -2, 3, { note: "Penyerahan FEFO" }));
      }, "harus mengikuti FEFO");
      // Sisa akhir kartu stok dimanipulasi.
      await expectReject(token, (st) => {
        const a = batchOf(st, "batA");
        a.qty = 3;
        st.stockMovements.unshift(movement(a, "keluar", -2, 99, { note: "Penyerahan FEFO" }));
      }, "di kartu stok tidak cocok");
    }
  });

  test("penyerahan FEFO terbelah antar-batch jalan untuk Asisten, batch kedaluwarsa dilewati", async () => {
    const { asistenToken, save, stored } = await seeded();
    expect((await save(asistenToken, (st) => {
      const a = batchOf(st, "batA"); const b = batchOf(st, "batB");
      a.qty = 0; b.qty = 3;
      // Urutan kartu stok terbaru dulu, seperti klien mencatatnya.
      st.stockMovements.unshift(movement(b, "keluar", -2, 3, { note: "Penyerahan FEFO" }));
      st.stockMovements.unshift(movement(a, "keluar", -5, 0, { note: "Penyerahan FEFO" }));
    })).status).toBe(200);
    const st = stored();
    expect(batchOf(st, "batA").qty).toBe(0);
    expect(batchOf(st, "batB").qty).toBe(3);
    expect(batchOf(st, "batExp").qty).toBe(5);
  });

  test("imunisasi batch pilihan terikat catatan imunisasi baru; keterangan karangan tidak mengecualikan FEFO", async () => {
    const { asistenToken, save, stored, expectReject } = await seeded();
    const keluarV2 = (st: any) => {
      const v2 = batchOf(st, "batV2");
      v2.qty = 2;
      st.stockMovements.unshift(movement(v2, "keluar", -1, 2, {
        note: "Imunisasi Vaksin Samaran untuk Siti Samaran (RM-2026-0001)", ref: "pat1",
      }));
    };
    // Tanpa catatan imunisasi yang cocok, ini penyerahan biasa: FEFO menolak.
    await expectReject(asistenToken, keluarV2, "harus mengikuti FEFO");
    // Dengan catatan imunisasi baru yang cocok (vial yang dipakai), jalan.
    expect((await save(asistenToken, (st) => {
      keluarV2(st);
      st.immunizations.unshift({
        id: "imUji", patientId: "pat1", date: "2026-12-21",
        vaccines: [{ name: "Vaksin Samaran", batch: "V-2" }], note: "",
      });
    })).status).toBe(200);
    expect(batchOf(stored(), "batV2").qty).toBe(2);
    expect(batchOf(stored(), "batV1").qty).toBe(3);
  });

  test("manual dan opname hanya Bidan berjejak; batch baru wajib mutasi masuk; masuk batch lama karangan ditolak", async () => {
    const { bidanToken, asistenToken, save, stored, expectReject } = await seeded();
    // Penyesuaian manual batch B (bukan FEFO): Asisten ditolak, Bidan jalan.
    const manualB = (st: any) => {
      const b = batchOf(st, "batB");
      b.qty = 4;
      st.stockMovements.unshift(movement(b, "keluar", -1, 4, { note: "Penyesuaian manual +/-" }));
    };
    await expectReject(asistenToken, manualB, "penyesuaian stok manual hanya untuk Bidan");
    expect((await save(bidanToken, manualB)).status).toBe(200);
    expect(batchOf(stored(), "batB").qty).toBe(4);

    // Opname batch kedaluwarsa (pemusnahan): tanpa catatan opname
    // ditolak, Asisten ditolak, Bidan berpasangan jalan.
    const opnameExp = (st: any, withLog: boolean) => {
      const e = batchOf(st, "batExp");
      e.qty = 0;
      st.stockMovements.unshift(movement(e, "opname", -5, 0, { note: "Dimusnahkan sesudah kedaluwarsa" }));
      if (withLog) {
        st.stockOpnameLogs.unshift({
          id: "opnUji", date: "2026-12-21", itemName: e.name, batchNumber: e.batchNumber,
          batchId: e.id, systemQty: 5, physicalQty: 0, diff: -5, note: "Dimusnahkan sesudah kedaluwarsa",
        });
      }
    };
    await expectReject(bidanToken, (st) => opnameExp(st, false), "wajib membawa catatan opname");
    await expectReject(asistenToken, (st) => opnameExp(st, true), "stock opname hanya untuk Bidan");
    expect((await save(bidanToken, (st) => opnameExp(st, true))).status).toBe(200);
    expect(batchOf(stored(), "batExp").qty).toBe(0);

    // Batch baru tanpa mutasi masuk ditolak; dengan mutasi masuk
    // jalan untuk Asisten (penerimaan stok).
    const newBatch = {
      id: "batBaru", name: "Obat Samaran", category: "Obat", batchNumber: "C-1",
      expiryDate: "2032-01-01", qty: 10, unit: "tablet", price: 1000, minStock: 1,
    };
    await expectReject(asistenToken, (st) => { st.pharmacyBatches.push({ ...newBatch }); }, "wajib punya mutasi masuk");
    expect((await save(asistenToken, (st) => {
      st.pharmacyBatches.push({ ...newBatch });
      st.stockMovements.unshift(movement(newBatch, "masuk", 10, 10, { note: "Stok batch baru" }));
    })).status).toBe(200);
    expect(batchOf(stored(), "batBaru").qty).toBe(10);

    // Menambah stok batch lama dengan mutasi masuk karangan ditolak
    // untuk dua peran (jalurnya manual/opname Bidan).
    for (const token of [bidanToken, asistenToken]) {
      await expectReject(token, (st) => {
        const a = batchOf(st, "batA");
        a.qty = 50;
        st.stockMovements.unshift(movement(a, "masuk", 45, 50, { note: "Kiriman" }));
      }, "hanya bisa bertambah lewat penyesuaian manual atau stock opname Bidan");
    }

    // Nomor batch sama untuk kiriman berikutnya: batchId membedakan
    // keduanya, dan FEFO mengambil yang kedaluwarsanya terdekat.
    const dupBatch = {
      id: "batDup", name: "Obat Samaran", category: "Obat", batchNumber: "A-1",
      expiryDate: "2029-01-01", qty: 2, unit: "tablet", price: 1000, minStock: 1,
    };
    expect((await save(asistenToken, (st) => {
      st.pharmacyBatches.push({ ...dupBatch });
      st.stockMovements.unshift(movement(dupBatch, "masuk", 2, 2, { note: "Stok batch baru" }));
    })).status).toBe(200);
    await expectReject(asistenToken, (st) => {
      const a = batchOf(st, "batA");
      a.qty = 4;
      st.stockMovements.unshift(movement(a, "keluar", -1, 4, { note: "Penyerahan FEFO" }));
    }, "harus mengikuti FEFO");
    expect((await save(asistenToken, (st) => {
      const d = batchOf(st, "batDup");
      d.qty = 1;
      st.stockMovements.unshift(movement(d, "keluar", -1, 1, { note: "Penyerahan FEFO" }));
    })).status).toBe(200);

    // Hapus batch: Asisten tertahan aturan penghapusan, Bidan jalan
    // dan kartu stok lamanya tetap tersimpan.
    await expectReject(asistenToken, (st) => {
      st.pharmacyBatches = st.pharmacyBatches.filter((b: any) => b.id !== "batBaru");
    }, "menghapus data hanya untuk Bidan");
    const movementsBefore = stored().stockMovements.length;
    expect((await save(bidanToken, (st) => {
      st.pharmacyBatches = st.pharmacyBatches.filter((b: any) => b.id !== "batBaru");
    })).status).toBe(200);
    expect(batchOf(stored(), "batBaru")).toBeUndefined();
    expect(stored().stockMovements.length).toBe(movementsBefore);
  });
});
