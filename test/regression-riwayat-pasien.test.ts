// Halaman Riwayat Pasien (23 Des 2026): agregasi kunjungan semua menu,
// urut terbaru, saringan, pasien arsip, escape teks. Hanya baca data
// tersimpan, tanpa skema/logika simpan baru.
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";

// Muat app.ts dengan stub browser minimal: init tertunda
// (readyState loading), modul hanya mendaftarkan handler.
const g = globalThis as any;
g.window = {
  TPMB_STORE: {
    formatRupiah: (n: any) => "Rp " + Number(n || 0).toLocaleString("id-ID"),
    todayISO: () => "2026-12-23",
  },
  TPMB_REF: {},
  __TPMB_ICON__: () => "",
};
g.document = { readyState: "loading", addEventListener() {}, querySelectorAll: () => [] };
await import("../client-src/legacy/app.ts");
const collect = g.window.TPMB_APP.collectPatientHistory;

const evil = '<script>alert(1)</script>';
function state() {
  return {
    patients: [
      { id: "p1", name: "Siti " + evil, noRM: "RM-0001", dob: "1998-01-01", phone: "0812", bloodType: "O", allergies: "" },
      { id: "p2", name: "Arsip", noRM: "RM-0002", dob: "1990-01-01", archived: true, archiveReason: "pindah" },
    ],
    ancRecords: [{ id: "a1", patientId: "p1", date: "2026-12-12", time: "09:00", visitLabel: "K3", td: "110/70", djj: "140", tfu: "28", fe: 30 }],
    visits: [{ id: "v1", patientId: "p1", date: "2026-11-28", time: "10:00", subjective: "Demam " + evil, icd10: [{ code: "J06.9", primary: true }], rxItems: [{ name: "Paracetamol", qty: 10, dose: "3x1" }], ttv: { sys: "120", dia: "80" } }],
    kbRecords: [{ id: "k1", patientId: "p1", date: "2026-11-10", method: "Suntik 3 Bulan", actionType: "Suntik Ulang", nextVisitDate: "2027-02-10", mecCategory: 1 }],
    immunizations: [{ id: "i1", patientId: "p1", date: "2026-12-12", time: "11:00", vaccines: [{ name: "BCG", batch: "B1" }] }],
    labRecords: [{ id: "l1", patientId: "p1", date: "2026-12-01", testName: "Hemoglobin (Hb)", result: "11.8", unit: "g/dL", flag: "Normal" }],
    invoices: [{ id: "inv1", patientId: "p1", date: "2026-11-10", invoiceNo: "INV-1", items: [{ name: "KB suntik", qty: 1, price: 50000 }], total: 50000, status: "lunas" }],
    deliveries: [{ id: "d1", patientId: "p2", date: "2026-10-01", deliveryType: "Normal", babySex: "P", bb: 3200, pb: 49, apgar: "8/9" }],
    nifasRecords: [], usgRecords: [{ id: "u1", patientId: "p1", date: "2026-12-05", gaUsg: "28 minggu", efw: "1100", djj: "144", conclusion: "Baik " + evil }],
    ivaRecords: [], sadanisRecords: [], wellnessRecords: [],
    stuntingRecords: [], kpspRecords: [], kipiRecords: [],
    // Milik pasien lain tidak boleh ikut.
    ancRecordsOther: undefined,
  };
}

describe("riwayat pasien", () => {
  test("agregasi lintas menu urut terbaru, hanya pasien itu", () => {
    const rows = collect(state(), "p1");
    expect(rows.map((r: any) => r.type)).toEqual(
      ["imunisasi", "anc", "usg", "lab", "soap", "kb", "kasir"]);
    expect(rows[1].title).toBe("ANC K3");
    expect(rows[1].summary).toContain("TD 110/70");
    expect(rows[1].summary).toContain("Fe 30 tablet");
    expect(rows[4].summary).toContain("Diagnosis J06.9");
    expect(rows[5].summary).toContain("Kembali 10 Feb 2027");
    expect(rows[6].title).toBe("Kasir — Lunas");
  });

  test("saringan per jenis", () => {
    const rows = collect(state(), "p1");
    for (const t of ["anc", "soap", "kb", "imunisasi", "lab", "kasir", "usg"]) {
      expect(rows.filter((r: any) => r.type === t).length).toBe(1);
    }
    expect(rows.filter((r: any) => r.type === "persalinan").length).toBe(0);
  });

  test("pasien arsip riwayatnya tetap terbaca", () => {
    const rows = collect(state(), "p2");
    expect(rows.length).toBe(1);
    expect(rows[0].type).toBe("persalinan");
    expect(rows[0].summary).toContain("BB 3200 gram");
  });

  test("kosong jelas, tanggal rusak tidak crash", () => {
    expect(collect(state(), "tidak-ada")).toEqual([]);
    const st = state();
    st.labRecords.push({ id: "lx", patientId: "p1", date: "rusak", testName: "HIV", result: "Non-Reaktif" } as any);
    const rows = collect(st, "p1");
    expect(rows[rows.length - 1].title).toContain("HIV"); // tanggal rusak urut paling bawah
  });

  test("data rusak tidak crash, urut dan kunci tetap benar (audit 23 Des)", () => {
    const st = state();
    // Item null di resep/vaksin/tagihan (data lama/cadangan rusak).
    st.visits.push({ id: "vx", patientId: "p1", date: "2026-12-20", rxItems: [null] } as any);
    st.immunizations.push({ id: "ix", patientId: "p1", date: "2026-12-20", vaccines: [null] } as any);
    st.invoices.push({ id: "invx", patientId: "p1", date: "2026-12-20", items: [null], total: 5 } as any);
    // Tanggal mustahil tidak boleh nangkring di atas tanggal sah.
    st.labRecords.push({ id: "lm", patientId: "p1", date: "2026-13-45", testName: "Mustahil" } as any);
    st.labRecords.push({ id: "lf", patientId: "p1", date: "2026-02-31", testName: "Feb31" } as any);
    // Jam lama tanpa nol depan urut sesudah jam 10 pada hari sama.
    st.labRecords.push({ id: "l9", patientId: "p1", date: "2026-12-12", time: "9:00", testName: "Jam9" } as any);
    st.labRecords.push({ id: "l10", patientId: "p1", date: "2026-12-12", time: "10:00", testName: "Jam10" } as any);
    // Id kembar: kunci entri tetap unik supaya Detail tidak membuka dua-duanya.
    st.labRecords.push({ id: "l1", patientId: "p1", date: "2026-12-11", testName: "Kembar" } as any);
    // Nilai objek tidak tampil sebagai [object Object].
    st.ancRecords.push({ id: "ao", patientId: "p1", date: "2026-12-19", td: { rusak: 1 } } as any);

    const rows = collect(st, "p1");
    const titles = rows.map((r: any) => r.title);
    expect(titles.indexOf("Lab · Jam10")).toBeLessThan(titles.indexOf("Lab · Jam9"));
    expect(titles[titles.length - 1]).toMatch(/Mustahil|Feb31/);
    expect(titles[titles.length - 2]).toMatch(/Mustahil|Feb31/);
    expect(new Set(rows.map((r: any) => r.key)).size).toBe(rows.length);
    expect(JSON.stringify(rows)).not.toContain("[object Object]");
  });

  test("render escape semua teks pasien/catatan", () => {
    const src = readFileSync(new URL("../client-src/legacy/app.ts", import.meta.url), "utf8");
    const block = src.slice(src.indexOf("3b. RIWAYAT PASIEN"), src.indexOf("4. FARMASI"));
    // Setiap interpolasi judul/ringkasan/detail/nama lewat escapeHtml.
    for (const frag of ["escapeHtml(patient.name)", "escapeHtml(e.title)",
      "escapeHtml(e.summary)", "escapeHtml(v)", "escapeHtml(patient.allergies"]) {
      expect(block).toContain(frag);
    }
    expect(block).not.toContain("${e.title}");
    expect(block).not.toContain("${patient.name}");
    expect(src).toContain('data-tpmb-act="openPatientHistory"');
    expect(block).toContain("Cetak Riwayat");
    expect(block).toContain("Belum ada kunjungan tercatat");
  });
});
