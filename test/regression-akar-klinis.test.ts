// Regresi akar TPMB kelompok KLINIS+TEPI (audit 21 Des 2026 malam):
// nomor 10,11,12,13,14,18-sebagian + sambungan SATUSEHAT UI.
// Data samaran saja, lokal, tanpa deploy/produksi/PIN asli.
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import * as sec from "../src/security";
import { api } from "../client-src/api";

const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Makassar" }).format(new Date());
const addDays = (iso: string, days: number) => {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
};
const KEY = "kunci-enkripsi-samaran-uji-0123456789";

function baseState(): any {
  return {
    settings: {
      practiceName: "TPMB Samaran", bidanName: "Bidan Samaran",
      sipb: "SIPB-SAMARAN", address: "Jalan Samaran", phone: "081200000000",
      schedule: "Senin-Sabtu",
      tariffs: [{ id: "anc", name: "ANC Samaran", category: "Kehamilan", price: 75000 }],
      drugCatalog: [], vaccines: [], satusehat: {},
    },
    queueDisplay: { currentCall: null, history: [], speechEnabled: true },
    counters: { noRM: 3, invoice: 1, queueByDate: {} },
    patients: [
      { id: "ibu", name: "Ibu Samaran", noRM: "RM-2026-0001", nik: "3201234567890001", phone: "081200000001", dob: "2000-01-01", sex: "P", address: "Jalan Samaran" },
      { id: "ibu2", name: "Ibu Dua Samaran", noRM: "RM-2026-0002", nik: "3201234567890002", phone: "081200000002", dob: "1999-01-01", sex: "P", address: "Jalan Samaran" },
      { id: "anak", name: "Anak Samaran", noRM: "RM-2026-0003", nik: "3201234567890003", phone: "081200000003", dob: addDays(today, -365), sex: "L", address: "Jalan Samaran" },
    ],
    queues: [], bpjsClaims: [
      { id: "bp1", patientId: "ibu", date: today, serviceType: "ANC", amount: 50000, bpjsNumber: "", status: "Dicatat", note: "" },
    ],
    visits: [{
      id: "vis1", patientId: "ibu", date: today, time: "09:00",
      subjective: "Kontrol samaran", objective: "", assessment: "", plan: "",
      ttv: {}, icd10: [], isExternalRx: false,
      rxItems: [{ name: "Paracetamol Samaran", dose: "3x1", qty: 2, price: 1000 }],
    }],
    ancRecords: [{
      id: "anc1", patientId: "ibu", date: addDays(today, -7), time: "09:00",
      visitLabel: "K1", hpht: addDays(today, -107), hpl: addDays(today, 173),
      ukWeeks: 14, td: "120/80", checklist10T: [], ksprFactors: [],
      ksprScore: 2, ksprGroup: "KRR", icd10: [], nextVisitDate: addDays(today, 21),
    }],
    deliveries: [{
      id: "del1", patientId: "ibu", date: addDays(today, -100), time: "08:00",
      deliveryType: "Spontan Normal (APN)", babySex: "P", bb: 3000, pb: 50, apgar: "8 / 9",
    }],
    nifasRecords: [],
    kbRecords: [
      { id: "kb1", patientId: "ibu", date: today, time: "09:00", actionType: "Suntik Ulang", method: "Suntik 3 Bulan", mecCategory: 1, mecAnswers: {}, td: "120/80", bb: 55, nextVisitDate: addDays(today, 84), acceptorStatus: "Lama" },
      { id: "kb2", patientId: "ibu", date: addDays(today, -28), time: "09:00", actionType: "Suntik Ulang", method: "Suntik 3 Bulan", mecCategory: 1, mecAnswers: {}, td: "120/80", bb: 55, nextVisitDate: addDays(today, 56), acceptorStatus: "Lama" },
    ],
    immunizations: [], coldChainLogs: [
      { id: "cc1", date: today, shift: "Pagi", temp: 4.5 },
    ],
    kipiRecords: [], stuntingRecords: [], kpspRecords: [], labRecords: [],
    usgRecords: [], ivaRecords: [], sadanisRecords: [], wellnessRecords: [],
    pharmacyBatches: [{
      id: "bat1", name: "Paracetamol Samaran", batchNumber: "B1",
      expiryDate: addDays(today, 365), qty: 10, price: 1000,
      category: "Obat", unit: "tablet", minStock: 1,
    }],
    ePrescriptions: [{
      id: "erx1", visitId: "vis1", patientId: "ibu", date: today, time: "09:05",
      items: [{ name: "Paracetamol Samaran", dose: "3x1", qty: 2, price: 1000 }],
      status: "menunggu",
    }],
    stockMovements: [{
      id: "movIn", date: today, time: "08:00", itemName: "Paracetamol Samaran",
      batchNumber: "B1", batchId: "bat1", type: "masuk", qtyChange: 10,
      balanceAfter: 10, note: "Stok awal samaran", ref: "",
    }],
    stockOpnameLogs: [],
    invoices: [{
      id: "invPaid", invoiceNo: "INV-20261221-001", patientId: "ibu", date: today,
      items: [{ name: "ANC Samaran", qty: 1, price: 75000 }],
      total: 75000, paidAmount: 75000, method: "Tunai", status: "lunas",
      locked: true, shiftId: "shf1",
      corrections: [{ at: `${today}T01:00:00.000Z`, reason: "Koreksi awal samaran", before: {}, after: {} }],
    }],
    shiftClosings: [{
      id: "shf1", date: today, time: "20:00", cashierName: "Bidan Samaran",
      note: "", txCount: 1,
      byMethod: { Tunai: 75000, QRIS: 0, Transfer: 0, Lainnya: 0 }, total: 75000,
    }],
    letters: [],
  };
}

async function seeded(state: any = baseState(), secretKey: string | null = KEY) {
  const store = new Map<string, string>();
  store.set(sec.KEYS.state, JSON.stringify(state));
  store.set(sec.KEYS.stateVersion, "0");
  store.set(sec.KEYS.bookings, "[]");
  store.set(sec.KEYS.audit, "[]");
  store.set(sec.KEYS.auth, "{}");
  const kv = {
    secretKey: secretKey ?? undefined,
    async read(k: string) { return store.get(k) ?? ""; },
    async write(k: string, v: string) { store.set(k, v); },
    async writeIfUnchanged(k: string, expected: string, v: string) {
      if ((store.get(k) ?? "") !== expected) return false;
      store.set(k, v);
      return true;
    },
  } as sec.Kv;
  const setup = await sec.setupFirstPin(kv, "246810");
  const bidanToken = setup.token;
  await sec.setPin(kv, bidanToken, "asisten", "975310");
  const asistenToken = (await sec.login(kv, "asisten", "975310")).token;
  const stored = () => JSON.parse(store.get(sec.KEYS.state) || "{}");
  const save = async (token: string, mutate: (st: any) => void) => {
    const base = await sec.getAppState(kv, token);
    const st = JSON.parse(base.stateJson);
    mutate(st);
    try {
      await sec.saveAppState(kv, token, JSON.stringify(st), base.version, base.stateHash);
      return { ok: true, error: "" };
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : String(e) };
    }
  };
  const tolak = async (token: string, mutate: (st: any) => void, pola: string) => {
    const r = await save(token, mutate);
    expect(r.ok).toBe(false);
    expect(r.error).toContain(pola);
  };
  const terima = async (token: string, mutate: (st: any) => void) => {
    const r = await save(token, mutate);
    expect(r.error).toBe("");
    expect(r.ok).toBe(true);
  };
  return { kv, store, bidanToken, asistenToken, stored, save, tolak, terima };
}

describe("akar klinis #10 e-resep dobel", () => {
  test("satu SOAP satu e-resep, penyerahan dan potong stok sekali", async () => {
    const { bidanToken, stored, tolak, terima } = await seeded();
    await tolak(bidanToken, (st) => {
      st.ePrescriptions.unshift({
        id: "erx2", visitId: "vis1", patientId: "ibu", date: today, time: "09:06",
        items: [{ name: "Paracetamol Samaran", dose: "3x1", qty: 2, price: 1000 }],
        status: "menunggu",
      });
    }, "satu e-resep aktif");
    // Penyerahan sah sekali.
    await terima(bidanToken, (st) => {
      const rx = st.ePrescriptions.find((x: any) => x.id === "erx1");
      rx.status = "diserahkan";
      rx.dispensedAt = `${today}T03:00:00.000Z`;
      rx.dispensedDetail = [{ name: "Paracetamol Samaran", deducted: 2, batches: [{ batchNumber: "B1", qty: 2 }] }];
      st.pharmacyBatches[0].qty = 8;
      st.stockMovements.unshift({
        id: "movOut1", date: today, time: "10:00", itemName: "Paracetamol Samaran",
        batchNumber: "B1", batchId: "bat1", type: "keluar", qtyChange: -2,
        balanceAfter: 8, note: "Penyerahan FEFO", ref: "erx1",
      });
    });
    expect(stored().pharmacyBatches[0].qty).toBe(8);
    // Serah ulang menyamar edit rincian.
    await tolak(bidanToken, (st) => {
      st.ePrescriptions[0].dispensedAt = `${today}T04:00:00.000Z`;
    }, "sudah diserahkan");
    // Potong stok kedua ber-ref e-resep yang sama.
    await tolak(bidanToken, (st) => {
      st.pharmacyBatches[0].qty = 6;
      st.stockMovements.unshift({
        id: "movOut2", date: today, time: "11:00", itemName: "Paracetamol Samaran",
        batchNumber: "B1", batchId: "bat1", type: "keluar", qtyChange: -2,
        balanceAfter: 6, note: "Penyerahan FEFO", ref: "erx1",
      });
    }, "hanya terpotong sekali");
    // Hapus lalu buat ulang.
    await tolak(bidanToken, (st) => { st.ePrescriptions = []; }, "tidak bisa dihapus");
    expect(stored().pharmacyBatches[0].qty).toBe(8);
  });
});

describe("akar klinis #11 kasir terkunci", () => {
  test("buka kunci, hapus shift/koreksi, ubah tanpa alasan semua ditolak", async () => {
    const { bidanToken, stored, tolak, terima } = await seeded();
    await tolak(bidanToken, (st) => {
      st.invoices[0].locked = false; st.invoices[0].shiftId = "";
    }, "tidak bisa dibuka kuncinya");
    await tolak(bidanToken, (st) => { st.shiftClosings = []; }, "riwayat tutup kasir");
    await tolak(bidanToken, (st) => { st.shiftClosings[0].total = 1; }, "riwayat tutup kasir");
    await tolak(bidanToken, (st) => { st.invoices[0].corrections = []; }, "jejak koreksi");
    await tolak(bidanToken, (st) => {
      st.invoices[0].corrections[0].reason = "Diganti diam-diam";
    }, "jejak koreksi");
    await tolak(bidanToken, (st) => {
      st.invoices[0].items = [{ name: "ANC Samaran", qty: 2, price: 75000 }];
      st.invoices[0].total = 150000; st.invoices[0].paidAmount = 150000;
    }, "Koreksi dengan alasan");
    await tolak(bidanToken, (st) => { st.invoices = []; }, "tidak bisa dihapus");
    // Koreksi beralasan yang menempel di belakang jejak lama jalan,
    // kuncinya tetap.
    await terima(bidanToken, (st) => {
      st.invoices[0].items = [{ name: "ANC Samaran", qty: 2, price: 75000 }];
      st.invoices[0].total = 150000; st.invoices[0].paidAmount = 150000;
      st.invoices[0].corrections.push({
        at: `${today}T05:00:00.000Z`, reason: "Salah catat jumlah layanan",
        before: { total: 75000 }, after: { total: 150000 },
      });
    });
    expect(stored().invoices[0].locked).toBe(true);
    expect(stored().invoices[0].corrections.length).toBe(2);
    // Tutup kasir baru karangan tidak cocok tagihannya ditolak;
    // yang cocok diterima.
    await terima(bidanToken, (st) => {
      st.invoices.unshift({
        id: "invOpen", invoiceNo: "INV-20261221-002", patientId: "ibu", date: today,
        items: [{ name: "ANC Samaran", qty: 1, price: 50000 }],
        total: 50000, paidAmount: 50000, method: "QRIS", status: "lunas",
      });
    });
    await tolak(bidanToken, (st) => {
      const inv = st.invoices.find((x: any) => x.id === "invOpen");
      inv.locked = true; inv.shiftId = "shf2";
      st.shiftClosings.unshift({
        id: "shf2", date: today, time: "21:00", cashierName: "Bidan Samaran",
        txCount: 1, byMethod: { Tunai: 50000, QRIS: 0, Transfer: 0, Lainnya: 0 }, total: 50000,
      });
    }, "tutup kasir wajib cocok");
    await terima(bidanToken, (st) => {
      const inv = st.invoices.find((x: any) => x.id === "invOpen");
      inv.locked = true; inv.shiftId = "shf2";
      st.shiftClosings.unshift({
        id: "shf2", date: today, time: "21:00", cashierName: "Bidan Samaran",
        txCount: 1, byMethod: { Tunai: 0, QRIS: 50000, Transfer: 0, Lainnya: 0 }, total: 50000,
      });
    });
  });
});

describe("akar klinis #12 klaim BPJS Asisten", () => {
  test("Asisten status awal nominal terbatas; Disetujui khusus Bidan", async () => {
    const { bidanToken, asistenToken, tolak, terima } = await seeded();
    await tolak(asistenToken, (st) => {
      st.bpjsClaims.unshift({
        id: "bpJahat", patientId: "ibu", date: addDays(today, -1),
        serviceType: "Persalinan", amount: 50_000_000, status: "Disetujui", note: "",
      });
    }, "status awal Dicatat");
    await tolak(asistenToken, (st) => {
      st.bpjsClaims.unshift({
        id: "bpBesar", patientId: "ibu", date: addDays(today, -1),
        serviceType: "Persalinan", amount: 50_000_000, status: "Dicatat", note: "",
      });
    }, "khusus Bidan Pemilik");
    await terima(asistenToken, (st) => {
      st.bpjsClaims.unshift({
        id: "bpAsisten", patientId: "ibu", date: addDays(today, -1),
        serviceType: "KB", amount: 50000, status: "Dicatat", note: "",
      });
    });
    await tolak(asistenToken, (st) => {
      st.bpjsClaims.find((c: any) => c.id === "bp1").status = "Disetujui";
    }, "Dicatat ke Diajukan");
    await terima(asistenToken, (st) => {
      st.bpjsClaims.find((c: any) => c.id === "bp1").status = "Diajukan";
    });
    await terima(bidanToken, (st) => {
      st.bpjsClaims.find((c: any) => c.id === "bp1").status = "Disetujui";
      st.bpjsClaims.unshift({
        id: "bpBidan", patientId: "ibu", date: addDays(today, -2),
        serviceType: "Persalinan", amount: 5_000_000, status: "Disetujui", note: "",
      });
    });
  });
});

describe("akar klinis #13 samaran dan nilai mustahil", () => {
  test("lab ANC, pasien, KB, TD, APGAR, KF, stunting, cold chain, tarif", async () => {
    const { bidanToken, tolak, terima } = await seeded();
    // Flag lab ANC abnormal tidak bisa jadi Normal.
    await tolak(bidanToken, (st) => {
      st.labRecords.unshift({
        id: "lab1", patientId: "ibu", date: today,
        testName: "Lab ANC (Hb & Protein Urine)", hb: "9", proteinUrine: "+1",
        flag: "Normal", result: "Hb: 9 g/dL, Protein Urine: +1",
      });
    }, "penanda hasil lab ANC wajib Abnormal");
    await terima(bidanToken, (st) => {
      st.labRecords.unshift({
        id: "lab1", patientId: "ibu", date: today,
        testName: "Lab ANC (Hb & Protein Urine)", hb: "9", proteinUrine: "+1",
        flag: "Abnormal / Perlu Perhatian", result: "Hb: 9 g/dL, Protein Urine: +1",
      });
    });
    // Pasien NIK dobel, nama kosong, DOB mustahil.
    await tolak(bidanToken, (st) => {
      st.patients.push({ id: "patX", name: "Kembar Samaran", noRM: "RM-2026-0009", nik: "3201234567890001", dob: "2001-01-01", sex: "P" });
    }, "NIK");
    await tolak(bidanToken, (st) => {
      st.patients.push({ id: "patX", name: "   ", noRM: "RM-2026-0009", nik: "", dob: "2001-01-01", sex: "P" });
    }, "nama pasien wajib diisi");
    await tolak(bidanToken, (st) => {
      st.patients.push({ id: "patX", name: "Tanggal Samaran", noRM: "RM-2026-0009", nik: "", dob: "2026-02-31", sex: "P" });
    }, "tanggal lahir pasien tidak sah");
    await tolak(bidanToken, (st) => {
      st.patients.push({ id: "patX", name: "Tua Samaran", noRM: "RM-2026-0009", nik: "", dob: "1800-01-01", sex: "P" });
    }, "tanggal lahir pasien tidak sah");
    // KB dobel lewat edit tanggal.
    await tolak(bidanToken, (st) => {
      st.kbRecords.find((r: any) => r.id === "kb2").date = today;
    }, "pelayanan KB yang sama");
    // TD sampah KB dan ANC.
    await tolak(bidanToken, (st) => {
      st.kbRecords.find((r: any) => r.id === "kb1").td = "sampah";
    }, "tekanan darah ibu KB tidak masuk akal");
    await tolak(bidanToken, (st) => {
      st.ancRecords[0].td = "120/80 sampah";
    }, "tekanan darah ibu ANC tidak masuk akal");
    // APGAR negatif.
    await tolak(bidanToken, (st) => {
      st.deliveries.unshift({
        id: "del2", patientId: "ibu2", date: today, time: "10:00",
        deliveryType: "Spontan Normal (APN)", babySex: "L", bb: 3200, pb: 49, apgar: "-5 / 9",
      });
    }, "skor APGAR");
    // KF1 hari ke-100 sesudah persalinan tercatat.
    await tolak(bidanToken, (st) => {
      st.nifasRecords.unshift({
        id: "nf100", patientId: "ibu", date: today, time: "09:00",
        stage: "KF1", td: "110/70", temp: "36.6", bbl: {},
      });
    }, "bukan KF1");
    // Stunting tabel jenis kelamin berlawanan pasien.
    await tolak(bidanToken, (st) => {
      st.stuntingRecords.unshift({
        id: "st1", patientId: "anak", date: today, sex: "P", ageMonths: 12,
        bb: 9.6, tb: 75.7, zBBU: 0.71, zTBU: 0.65, zBBTB: 0.32,
        statusBBU: "Berat Badan Normal", statusTBU: "Normal", statusBBTB: "Gizi Baik (Normal)",
      });
    }, "jenis kelamin pengukuran tidak sama");
    await terima(bidanToken, (st) => {
      st.stuntingRecords.unshift({
        id: "st1", patientId: "anak", date: today, sex: "L", ageMonths: 12,
        bb: 9.6, tb: 75.7, zBBU: 0, zTBU: 0, zBBTB: -0.05,
        statusBBU: "Berat Badan Normal", statusTBU: "Normal", statusBBTB: "Gizi Baik (Normal)",
      });
    });
    // Cold chain dobel tanggal+waktu.
    await tolak(bidanToken, (st) => {
      st.coldChainLogs.unshift({ id: "cc2", date: today, shift: "Pagi", temp: 5 });
    }, "cold chain tanggal dan waktu itu sudah tercatat");
    await terima(bidanToken, (st) => {
      st.coldChainLogs.unshift({ id: "cc2", date: today, shift: "Sore", temp: 5 });
    });
    // Tarif bukan angka.
    await tolak(bidanToken, (st) => {
      st.settings.tariffs[0].price = "bukan-angka";
    }, "tarif wajib angka rupiah");
    await tolak(bidanToken, (st) => {
      st.settings.tariffs[0].price = null;
    }, "tarif wajib angka rupiah");
  });
});

describe("akar klinis #14 booking publik", () => {
  test("08 dan 62 satu kuota, 31 Feb ditolak", async () => {
    const { kv } = await seeded();
    const besok = addDays(today, 1);
    for (let i = 0; i < 3; i++) {
      await sec.submitPublicBooking(kv, {
        name: "Publik Samaran", phone: "081200000099", date: besok, note: "", website: "",
      });
    }
    await expect(sec.submitPublicBooking(kv, {
      name: "Publik Samaran", phone: "+62 812-0000-0099", date: besok, note: "", website: "",
    })).rejects.toThrow("beberapa booking");
    await expect(sec.submitPublicBooking(kv, {
      name: "Publik Samaran", phone: "081200000098",
      date: `${today.slice(0, 4)}-02-31`, note: "", website: "",
    })).rejects.toThrow("Tanggal kunjungan tidak valid");
  });
});

describe("akar klinis #18 secret legacy dan kata internal", () => {
  test("plaintext di state dimigrasi terenkripsi walau migrasi lain selesai", async () => {
    const state = baseState();
    state.settings.satusehat = { clientSecret: "secret-legacy-samaran" };
    const { kv, store, bidanToken } = await seeded(state);
    await sec.getAppState(kv, bidanToken);
    expect((store.get(sec.KEYS.secret) ?? "").startsWith("enc:v1:")).toBe(true);
    expect(store.get(sec.KEYS.state) ?? "").not.toContain("secret-legacy-samaran");
    expect(await sec.readSatusehatSecret(kv)).toBe("secret-legacy-samaran");
  });

  test("tanpa kunci enkripsi tidak ada salinan plaintext baru", async () => {
    const state = baseState();
    state.settings.satusehat = { clientSecret: "secret-legacy-samaran" };
    const { kv, store, bidanToken, terima } = await seeded(state, null);
    await sec.ensureMigrated(kv);
    expect(store.get(sec.KEYS.secret) ?? "").toBe("");
    // Simpan biasa tidak menghilangkan secret legacy diam-diam.
    await terima(bidanToken, (st) => { st.patients[0].note = "kontrol samaran"; });
    expect(store.get(sec.KEYS.state) ?? "").toContain("secret-legacy-samaran");
    expect(store.get(sec.KEYS.secret) ?? "").toBe("");
    // Kunci dipasang: panggilan berikutnya langsung memigrasi.
    (kv as any).secretKey = KEY;
    await sec.ensureMigrated(kv);
    expect((store.get(sec.KEYS.secret) ?? "").startsWith("enc:v1:")).toBe(true);
    expect(store.get(sec.KEYS.state) ?? "").not.toContain("secret-legacy-samaran");
  });

  test("galat pengguna dan label SATUSEHAT changed bersih dari kata internal", async () => {
    const tahap4 = readFileSync("client-src/legacy/modules-tahap4.ts", "utf8");
    expect(tahap4).toContain("changed: ['Berubah, perlu kirim ulang'");
    expect(tahap4).toContain("counts.changed");
    expect(tahap4).toContain("x.status === 'changed'");
    const realFetch = globalThis.fetch;
    globalThis.fetch = (async () => new Response(JSON.stringify({
      ok: false,
      error: "Gagal di server Muse Space artifact, coba lagi.",
    }), { status: 500 })) as never;
    try {
      const err = await api.aksiSamaran({}).catch((e: Error) => e);
      expect(err.message).not.toMatch(/\b(server|Muse|space|artifact)\b/i);
      expect(err.message).toContain("coba lagi");
    } finally {
      globalThis.fetch = realFetch;
    }
  });
});
