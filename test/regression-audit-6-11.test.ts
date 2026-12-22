// Uji regresi audit 21 Des 2026 nomor 6-11 SAJA.
// Jalankan: bun test test/regression-audit-6-11.test.ts
// Kelas yang dijaga (checklist local-bug-hunt): idor/business-logic
// (saringan nominal Asisten), mass assignment (audit/booking/
// counter/display karangan), race-condition (setup/pemulihan
// bersamaan tepat satu), brute-force (klaim tebakan atomik per
// IP+peran), session (kuota per peran, reset mencabut semua sesi).
// Semua data samaran, Worker asli + D1 tiruan klaim bersyarat atomik.
import { describe, expect, test } from "bun:test";
import worker from "../src/worker";

const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Makassar" }).format(new Date());

function baseState(): any {
  return {
    settings: {
      practiceName: "TPMB Samaran", bidanName: "Bidan Samaran",
      address: "Jalan Samaran", phone: "081200000000", schedule: "Senin-Sabtu",
      tariffs: [{ id: "anc", name: "ANC Samaran", category: "Kehamilan", price: 75000 }],
      satusehat: {},
    },
    queueDisplay: { currentCall: null, history: [], speechEnabled: true },
    counters: { noRM: 2, invoice: 1, queueByDate: { [today]: 2 } },
    patients: [
      { id: "pat1", name: "Siti Samaran", noRM: "RM-2026-0001", phone: "081200000001" },
      { id: "pat2", name: "Dewi Contoh", noRM: "RM-2026-0002", phone: "081200000002" },
    ],
    queues: [
      { id: "q1", date: today, number: 1, patientId: "pat1", room: "Ruang Bidan", status: "menunggu", serviceName: "ANC Samaran", servicePrice: 75000 },
      { id: "q2", date: today, number: 2, patientId: "pat2", room: "Ruang Bidan", status: "menunggu", serviceName: "ANC Samaran", servicePrice: 75000 },
    ],
    bpjsClaims: [
      { id: "bpjs1", patientId: "pat1", date: today, serviceType: "ANC", amount: 246810, bpjsNumber: "000123", status: "Dicatat", note: "" },
    ],
    invoices: [
      { id: "inv1", invoiceNo: "INV-20261221-001", patientId: "pat1", date: today, items: [{ name: "ANC Samaran", qty: 1, price: 75000 }], total: 75000, paidAmount: 75000, method: "Tunai", status: "lunas" },
    ],
    shiftClosings: [
      { id: "shift1", date: today, time: "20:00", cashierName: "Bidan Samaran", txCount: 3, byMethod: { Tunai: 300000, QRIS: 200000, Transfer: 100000, Lainnya: 0 }, total: 600000, note: "" },
    ],
  };
}

function fakeEnv(state: any = baseState(), opts: { withState?: boolean } = {}) {
  const store = new Map<string, string>();
  if (opts.withState !== false) {
    store.set("tpmb_pribadi_state_v1", JSON.stringify(state));
    store.set("tpmb_state_version", "0");
  }
  store.set("tpmb_bookings", JSON.stringify([
    { id: "bkg_lama", name: "Lama Samaran", phone: "081200000009", serviceName: "ANC Samaran", serviceCategory: "Kehamilan", servicePrice: 98765, date: today, time: "08:00", note: "", status: "menunggu", createdAt: new Date().toISOString() },
  ]));
  store.set("tpmb_audit_logs", JSON.stringify([
    { id: "aud_lama", timestamp: new Date().toISOString(), date: today, time: "08:00", module: "Kasir", action: "Tutup Shift", summary: "3 transaksi dikunci, total Rp 600.000", actor: "Bidan", actorRole: "bidan" },
  ]));
  store.set("tpmb_auth_pins", "{}");
  const DB = {
    prepare(sql: string) {
      return {
        _args: [] as unknown[],
        bind(...args: unknown[]) { this._args = args; return this; },
        async first() {
          await new Promise((r) => setTimeout(r, Math.random() * 2));
          const v = store.get(String(this._args[0]));
          return v === undefined ? null : { value: v };
        },
        async run() {
          await new Promise((r) => setTimeout(r, Math.random() * 3));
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
async function call(env: never, action: string, args: Record<string, unknown> = {}, ip?: string) {
  const res = await worker.fetch(new Request("https://uji.local/actions", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      origin: "https://uji.local",
      "cf-connecting-ip": ip ?? `10.6.${Math.floor(++ipSeq / 250)}.${ipSeq % 250}`,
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
  const rec = await call(env, "createRecoveryCode", { token: bidanToken });
  expect(rec.status).toBe(200);
  const asisten = await call(env, "login", { role: "asisten", pin: "975310" });
  expect(asisten.status).toBe(200);
  const asistenToken = asisten.result.token as string;
  const stored = () => JSON.parse(store.get("tpmb_pribadi_state_v1") ?? "{}");
  const bookings = () => JSON.parse(store.get("tpmb_bookings") ?? "[]");
  const audit = () => JSON.parse(store.get("tpmb_audit_logs") ?? "[]");
  const save = async (token: string, mutate: (st: any) => void) => {
    const base = (await call(env, "getAppState", { token })).result;
    const st = base.stateJson ? JSON.parse(base.stateJson) : { settings: {}, patients: [] };
    mutate(st);
    return call(env, "saveAppState", {
      token, stateJson: JSON.stringify(st),
      baseVersion: base.version, baseHash: base.stateHash,
    });
  };
  return { env, store, bidanToken, asistenToken, recoveryCode: rec.result.code as string, stored, bookings, audit, save };
}

describe("audit #6 saringan nominal Asisten", () => {
  test("Asisten tidak menerima nominal BPJS/pendapatan shift/harga booking/angka audit; Bidan utuh", async () => {
    const { env, bidanToken, asistenToken } = await seeded();
    const a = (await call(env, "getAppState", { token: asistenToken })).result;
    const stA = JSON.parse(a.stateJson);
    expect(stA.bpjsClaims[0].amount).toBeNull();
    expect(stA.shiftClosings[0].total).toBeNull();
    expect(stA.shiftClosings[0].byMethod).toEqual({ Tunai: null, QRIS: null, Transfer: null, Lainnya: null });
    expect(stA.bookings[0].servicePrice).toBeNull();
    expect(a.stateJson).not.toContain("246810");
    expect(a.stateJson).not.toContain("600000");
    expect(a.stateJson).not.toContain("98765");
    expect(stA.auditLogs[0].summary).not.toContain("600.000");
    const clinic = (await call(env, "getClinicBookings", { token: asistenToken })).result;
    expect(clinic.bookingsJson).not.toContain("98765");

    const b = (await call(env, "getAppState", { token: bidanToken })).result;
    const stB = JSON.parse(b.stateJson);
    expect(stB.bpjsClaims[0].amount).toBe(246810);
    expect(stB.shiftClosings[0].total).toBe(600000);
    expect(stB.bookings[0].servicePrice).toBe(98765);
  });

  test("simpan Asisten mempertahankan nominal asli; edit nominal klaim lama ditolak; klaim baru sah jalan", async () => {
    const { bidanToken, asistenToken, stored, save } = await seeded();
    // Ubah status klaim + tambah pasien: nominal dan shift utuh.
    const ok = await save(asistenToken, (st) => {
      st.bpjsClaims[0].status = "Diajukan";
      st.patients.unshift({ id: "pat3", name: "Baru Samaran", noRM: "RM-2026-0003" });
      st.auditLogs = [];
      st.bookings = [];
    });
    expect(ok.status).toBe(200);
    expect(stored().bpjsClaims[0].amount).toBe(246810);
    expect(stored().bpjsClaims[0].status).toBe("Diajukan");
    expect(stored().shiftClosings[0].total).toBe(600000);

    // Mengganti nominal klaim lama ditolak dan tidak menimpa.
    const jahat = await save(asistenToken, (st) => {
      st.bpjsClaims[0].amount = 1;
      st.auditLogs = [];
      st.bookings = [];
    });
    expect(jahat.status).toBe(400);
    expect(jahat.error).toContain("nominal klaim BPJS hanya untuk Bidan");
    expect(stored().bpjsClaims[0].amount).toBe(246810);

    // Klaim baru oleh Asisten (catat klaim) jalan; nominal negatif ditolak.
    const baru = await save(asistenToken, (st) => {
      st.bpjsClaims.unshift({ id: "bpjs2", patientId: "pat2", date: today, serviceType: "KB", amount: 50000, bpjsNumber: "", status: "Dicatat", note: "" });
      st.auditLogs = [];
      st.bookings = [];
    });
    expect(baru.status).toBe(200);
    expect(stored().bpjsClaims.find((c: any) => c.id === "bpjs2").amount).toBe(50000);
    const negatif = await save(asistenToken, (st) => {
      st.bpjsClaims.unshift({ id: "bpjs3", patientId: "pat2", date: today, serviceType: "KB", amount: -1, status: "Dicatat" });
      st.auditLogs = [];
      st.bookings = [];
    });
    expect(negatif.status).toBe(400);
    // Bidan tetap bisa mengubah nominal klaim lama.
    const bidanEdit = await save(bidanToken, (st) => {
      st.bpjsClaims.find((c: any) => c.id === "bpjs1").amount = 130000;
      st.auditLogs = [];
      st.bookings = [];
    });
    expect(bidanEdit.status).toBe(200);
    expect(stored().bpjsClaims.find((c: any) => c.id === "bpjs1").amount).toBe(130000);
  });
});

describe("audit #7 mass assignment", () => {
  test("audit klien: modul karangan dan mengaku server dibuang, tanggal mundur diganti waktu+aktor sesi", async () => {
    const { asistenToken, audit, save } = await seeded();
    const r = await save(asistenToken, (st) => {
      st.auditLogs = [
        { id: "aud_jahat1", timestamp: "2020-01-01T00:00:00.000Z", date: "2020-01-01", time: "00:01", module: "Modul Karangan", action: "Apa Saja", summary: "entri karangan", actor: "Bidan", actorRole: "bidan" },
        { id: "aud_jahat2", timestamp: "2020-01-01T00:00:00.000Z", date: "2020-01-01", time: "00:01", module: "Keamanan", action: "Masuk", summary: "mengaku login bidan", actor: "Bidan", actorRole: "bidan" },
        { id: "aud_sah1", timestamp: "2020-01-01T00:00:00.000Z", date: "2020-01-01", time: "00:01", module: "Pasien", action: "Tambah", summary: "Pasien samaran ditambah", actor: "Bidan", actorRole: "bidan" },
      ];
      st.patients.push({ id: "patBaruAudit", name: "Baru Audit Samaran", noRM: "RM-2026-0003" });
      st.bookings = [];
    });
    expect(r.status).toBe(200);
    const ids = audit().map((e: any) => e.id);
    expect(ids).not.toContain("aud_jahat1");
    expect(ids).not.toContain("aud_jahat2");
    const sah = audit().find((e: any) => e.id === "aud_sah1");
    expect(sah).toBeTruthy();
    expect(sah.date).toBe(today);
    expect(sah.timestamp).not.toContain("2020");
    expect(Math.abs(Date.now() - Date.parse(sah.timestamp))).toBeLessThan(60_000);
    expect(sah.actor).toBe("Asisten");
    expect(sah.actorRole).toBe("asisten");
    // Kirim ulang daftar yang sama tidak menggandakan.
    const lagi = await save(asistenToken, (st) => {
      st.bookings = [];
    });
    expect(lagi.status).toBe(200);
    expect(audit().filter((e: any) => e.id === "aud_sah1").length).toBe(1);
  });

  test("booking karangan via simpan state ditolak masuk; hanya transisi status booking dikenal yang diterima", async () => {
    const { env, bidanToken, asistenToken, bookings, save } = await seeded();
    for (const token of [asistenToken, bidanToken]) {
      const r = await save(token, (st) => {
        st.bookings = [
          { id: "bkg_karangan", name: "Karangan", phone: "081200000000", serviceName: "Gratis", servicePrice: 0, date: today, status: "dikonfirmasi" },
          { ...st.bookings[0], name: "Nama Diganti", phone: "089999999999", servicePrice: 1, status: "dikonfirmasi" },
        ];
        st.auditLogs = [];
      });
      expect(r.status).toBe(200);
      expect(bookings().map((b: any) => b.id)).toEqual(["bkg_lama"]);
      expect(bookings()[0].name).toBe("Lama Samaran");
      expect(bookings()[0].phone).toBe("081200000009");
      expect(bookings()[0].servicePrice).toBe(98765);
      expect(bookings()[0].status).toBe("dikonfirmasi");
      // Transisi balik dari dikonfirmasi tidak diterima.
      const balik = await save(token, (st) => {
        st.bookings = st.bookings.map((b: any) => ({ ...b, status: "ditolak" }));
        st.auditLogs = [];
      });
      expect(balik.status).toBe(200);
      expect(bookings()[0].status).toBe("dikonfirmasi");
    }
    // Jalur publik sah tetap jalan dan hanya halaman daftar.
    const pub = await call(env, "getPublicBooking", { date: today });
    expect(pub.status).toBe(200);
    expect(pub.text).not.toContain("service");
    expect(pub.text).not.toContain("price");
    expect(pub.text).not.toContain("slots");
    const kirim = await call(env, "submitPublicBooking", {
      name: "Publik Samaran", phone: "081200000777", date: today, note: "kontrol",
    });
    expect(kirim.status).toBe(200);
    expect(bookings().some((b: any) => b.name === "Publik Samaran" && b.status === "menunggu")).toBe(true);
  });

  test("counter 999999 tidak berpengaruh; nomor catatan melompat raksasa ditolak; nomor sah mengikuti data", async () => {
    const { asistenToken, bidanToken, stored, save } = await seeded();
    const r = await save(asistenToken, (st) => {
      st.counters = { noRM: 999999, invoice: 999999, queueByDate: { [today]: 999999, "2099-01-01": 999999 } };
      st.auditLogs = [];
      st.bookings = [];
    });
    expect(r.status).toBe(200);
    expect(stored().counters.noRM).toBe(2);
    expect(stored().counters.invoice).toBe(1);
    expect(stored().counters.queueByDate[today]).toBe(2);
    expect(stored().counters.queueByDate["2099-01-01"]).toBeUndefined();

    for (const token of [asistenToken, bidanToken]) {
      const pat = await save(token, (st) => {
        st.patients.unshift({ id: "patJahat", name: "Jahat Samaran", noRM: "RM-2026-999999" });
        st.auditLogs = []; st.bookings = [];
      });
      expect(pat.status).toBe(400);
      expect(pat.error).toContain("melompat terlalu jauh");
      const inv = await save(token, (st) => {
        st.invoices.unshift({ id: "invJahat", invoiceNo: "INV-20261221-999999", patientId: "pat1", date: today, items: [{ name: "ANC", qty: 1, price: 1 }], total: 1, paidAmount: 0, method: "", status: "belum_lunas" });
        st.auditLogs = []; st.bookings = [];
      });
      expect(inv.status).toBe(400);
      const q = await save(token, (st) => {
        st.queues.push({ id: "qJahat", date: today, number: 999999, patientId: "pat1", room: "Ruang Bidan", status: "menunggu" });
        st.auditLogs = []; st.bookings = [];
      });
      expect(q.status).toBe(400);
    }
    const sah = await save(asistenToken, (st) => {
      st.patients.unshift({ id: "pat3", name: "Baru Samaran", noRM: "RM-2026-0003" });
      st.queues.push({ id: "q3", date: today, number: 3, patientId: "pat3", room: "Ruang Bidan", status: "menunggu" });
      st.counters = { noRM: 999999, invoice: 999999, queueByDate: { [today]: 999999 } };
      st.auditLogs = []; st.bookings = [];
    });
    expect(sah.status).toBe(200);
    expect(stored().counters).toEqual({ noRM: 3, invoice: 1, queueByDate: { [today]: 3 } });
  });

  test("display palsu dibangun ulang dari antrean nyata; rujukan karangan tidak tampil ke publik", async () => {
    const { env, store, asistenToken, stored, save } = await seeded();
    const r = await save(asistenToken, (st) => {
      st.queueDisplay = {
        currentCall: { queueId: "q1", date: today, number: 99, patientName: "Orang Palsu", room: "Ruang Palsu", calledAt: "23:59", calledTimestamp: Date.now() + 999999 },
        history: [
          { queueId: "q_karangan", date: today, number: 100, patientName: "Hantu Palsu", room: "Ruang Palsu", calledAt: "23:58", calledTimestamp: Date.now() },
          { queueId: "q2", date: today, number: 98, patientName: "Nama Palsu", room: "Ruang Palsu", calledAt: "08:05", calledTimestamp: Date.now() },
        ],
        speechEnabled: true,
      };
      st.auditLogs = []; st.bookings = [];
    });
    expect(r.status).toBe(200);
    expect(stored().queueDisplay.currentCall.number).toBe(1);
    expect(stored().queueDisplay.currentCall.patientName).toBe("Siti Samaran");
    expect(stored().queueDisplay.currentCall.room).toBe("Ruang Bidan");
    expect(stored().queueDisplay.history.length).toBe(1);
    expect(stored().queueDisplay.history[0].patientName).toBe("Dewi Contoh");

    const disp = (await call(env, "getPublicDisplay", { date: today })).result;
    expect(disp.currentCall.number).toBe(1);
    expect(disp.currentCall.initials).toBe("S. S.");
    expect(JSON.stringify(disp)).not.toContain("Palsu");
    expect(JSON.stringify(disp)).not.toContain("Siti");
    expect(disp.waiting.map((w: any) => w.number)).toEqual([2]);

    // Display palsu yang telanjur tersimpan pun tidak tampil.
    const state = stored();
    state.queueDisplay = {
      currentCall: { queueId: "tidak-ada", date: today, number: 77, patientName: "Hantu Palsu", room: "Ruang Palsu" },
      history: [{ queueId: "tidak-ada-2", date: today, number: 78, patientName: "Hantu Palsu", room: "Ruang Palsu" }],
    };
    store.set("tpmb_pribadi_state_v1", JSON.stringify(state));
    // Proyeksi publicDisplay (23 Des 2026) tetap menyajikan panggilan
    // sah terakhir; display palsu suntikan tidak pernah tampil.
    const disp2 = (await call(env, "getPublicDisplay", { date: today })).result;
    expect(disp2.currentCall.number).toBe(1);
    expect(JSON.stringify(disp2)).not.toContain("Palsu");
    // Proyeksi kosong -> bangun ulang dari state: rujukan karangan null.
    store.set("tpmb_public_display", "");
    const disp3 = (await call(env, "getPublicDisplay", { date: today })).result;
    expect(disp3.currentCall).toBeNull();
    expect(disp3.history).toEqual([]);
    expect(JSON.stringify(disp3)).not.toContain("Palsu");
  });
});

describe("audit #8 race penyiapan dan pemulihan", () => {
  test("setupFirstPin bersamaan 10 PIN berbeda: tepat satu sukses dan hanya PIN pemenang yang berlaku", async () => {
    const { env, store } = fakeEnv(baseState(), { withState: false });
    store.set("tpmb_bookings", "[]");
    const pins = Array.from({ length: 10 }, (_, i) => `10000${i}`);
    const results = await Promise.all(pins.map((pin) => call(env, "setupFirstPin", { pin })));
    const menang = results.filter((r) => r.status === 200);
    expect(menang.length).toBe(1);
    expect(results.filter((r) => r.status === 400 && r.error?.includes("PIN sudah diatur")).length).toBe(9);
    const winnerPin = pins[results.findIndex((r) => r.status === 200)]!;
    expect((await call(env, "login", { role: "bidan", pin: winnerPin })).status).toBe(200);
    for (const pin of pins.filter((p) => p !== winnerPin)) {
      expect((await call(env, "login", { role: "bidan", pin })).status).toBe(400);
    }
    const sessions = JSON.parse(store.get("tpmb_auth_sessions") ?? "[]");
    expect(sessions.filter((s: any) => s.role === "bidan").length).toBe(2); // setup + login pemenang
  });

  test("recoverPin bersamaan tepat satu; setPin sesi pemulihan bersamaan tepat satu PIN menang", async () => {
    const { env, recoveryCode } = await seeded();
    const recs = await Promise.all(
      Array.from({ length: 10 }, () => call(env, "recoverPin", { code: recoveryCode })),
    );
    expect(recs.filter((r) => r.status === 200).length).toBe(1);
    const token = recs.find((r) => r.status === 200)!.result.token as string;
    const pins = Array.from({ length: 10 }, (_, i) => `20000${i}`);
    const sets = await Promise.all(pins.map((pin) => call(env, "setPin", { token, target: "bidan", pin })));
    expect(sets.filter((r) => r.status === 200).length).toBe(1);
    expect(sets.filter((r) => r.status === 400).length).toBe(9);
    const winnerPin = pins[sets.findIndex((r) => r.status === 200)]!;
    expect((await call(env, "login", { role: "bidan", pin: winnerPin })).status).toBe(200);
    expect((await call(env, "login", { role: "bidan", pin: "246810" })).status).toBe(400);
    for (const pin of pins.filter((p) => p !== winnerPin)) {
      expect((await call(env, "login", { role: "bidan", pin })).status).toBe(400);
    }
  });
});

describe("audit #9 tebakan PIN paralel per IP+peran", () => {
  test("30 tebakan bersamaan satu IP: tepat 5 dinilai, sisanya ditolak kunci/batas; IP lain dan peran lain tidak terkunci", async () => {
    const { env } = await seeded();
    const ip = "198.51.100.9";
    const results = await Promise.all(
      Array.from({ length: 30 }, () => call(env, "login", { role: "bidan", pin: "salah0" }, ip)),
    );
    const dinilai = results.filter((r) => (r.error ?? "").startsWith("PIN salah"));
    const ditolakTanpaDinilai = results.filter(
      (r) => r.status === 429 || (r.error ?? "").startsWith("Terlalu banyak percobaan"),
    );
    expect(dinilai.length).toBe(5);
    expect(ditolakTanpaDinilai.length).toBe(25);
    // PIN benar dari IP yang terkunci tetap ditolak selama kunci.
    const benarTerkunci = await call(env, "login", { role: "bidan", pin: "246810" }, ip);
    expect(benarTerkunci.status).not.toBe(200);
    // Bidan dari jaringan lain tidak ikut terkunci.
    expect((await call(env, "login", { role: "bidan", pin: "246810" }, "198.51.100.10")).status).toBe(200);
    // Peran lain dari IP yang sama embernya sendiri.
    expect((await call(env, "login", { role: "asisten", pin: "975310" }, ip)).status).toBe(200);
  });

  test("4 salah lalu benar dari IP sama tetap bisa masuk; 5 salah berurutan mengunci IP+peran itu saja", async () => {
    const { env } = await seeded();
    const ip = "198.51.100.20";
    for (let i = 0; i < 4; i++) {
      expect((await call(env, "login", { role: "bidan", pin: "salah0" }, ip)).status).toBe(400);
    }
    expect((await call(env, "login", { role: "bidan", pin: "246810" }, ip)).status).toBe(200);
    for (let i = 0; i < 5; i++) {
      expect((await call(env, "login", { role: "bidan", pin: "salah0" }, ip)).status).toBe(400);
    }
    const keenam = await call(env, "login", { role: "bidan", pin: "246810" }, ip);
    expect(keenam.status).toBe(400);
    expect(keenam.error).toContain("Terlalu banyak percobaan");
    expect((await call(env, "login", { role: "bidan", pin: "246810" }, "198.51.100.21")).status).toBe(200);
  });

  test("tebakan kode pemulihan bersamaan satu IP: tepat 5 dinilai", async () => {
    const { env } = await seeded();
    const ip = "198.51.100.30";
    const results = await Promise.all(
      Array.from({ length: 12 }, () => call(env, "recoverPin", { code: "SALAH-SALAH-SALAH-SALAH" }, ip)),
    );
    const dinilai = results.filter((r) => (r.error ?? "").startsWith("Kode pemulihan"));
    expect(dinilai.length).toBe(5);
    expect(results.filter((r) => (r.error ?? "").startsWith("Terlalu banyak")).length).toBe(7);
  });
});

describe("audit #10 kuota sesi per peran", () => {
  test("login Asisten 30x tidak mengusir Bidan; login Bidan 25x tidak mengusir Asisten", async () => {
    const { env, store, bidanToken, asistenToken } = await seeded();
    let asistenTerbaru = asistenToken;
    let asistenPertama = asistenToken;
    for (let i = 0; i < 30; i++) {
      const r = await call(env, "login", { role: "asisten", pin: "975310" });
      expect(r.status).toBe(200);
      asistenTerbaru = r.result.token;
    }
    expect((await call(env, "getAppState", { token: bidanToken })).status).toBe(200);
    expect((await call(env, "getAppState", { token: asistenTerbaru })).status).toBe(200);
    // Sesi Asisten tertua terbuang oleh kuota perannya sendiri.
    expect((await call(env, "getAppState", { token: asistenPertama })).status).toBe(400);
    let bidanTerbaru = bidanToken;
    for (let i = 0; i < 25; i++) {
      const r = await call(env, "login", { role: "bidan", pin: "246810" });
      expect(r.status).toBe(200);
      bidanTerbaru = r.result.token;
    }
    expect((await call(env, "getAppState", { token: asistenTerbaru })).status).toBe(200);
    expect((await call(env, "getAppState", { token: bidanTerbaru })).status).toBe(200);
    const sessions = JSON.parse(store.get("tpmb_auth_sessions") ?? "[]");
    expect(sessions.filter((s: any) => s.role === "bidan").length).toBeLessThanOrEqual(20);
    expect(sessions.filter((s: any) => s.role === "asisten").length).toBeLessThanOrEqual(20);
  });
});

describe("audit #11 reset mencabut semua sesi", () => {
  test("sesudah reset semua token mati; Asisten tidak bisa mengisi pengaturan awal, Bidan bisa", async () => {
    const { env, bidanToken, asistenToken, stored, save } = await seeded();
    // Asisten tidak bisa reset.
    expect((await call(env, "resetData", { token: asistenToken })).status).toBe(400);
    expect((await call(env, "resetData", { token: bidanToken })).status).toBe(200);
    // Semua sesi lama mati, termasuk Bidan yang mereset.
    expect((await call(env, "getAppState", { token: bidanToken })).status).toBe(400);
    expect((await call(env, "getAppState", { token: asistenToken })).status).toBe(400);
    // PIN tetap berlaku untuk masuk lagi.
    const asistenBaru = (await call(env, "login", { role: "asisten", pin: "975310" })).result.token as string;
    // Asisten masuk duluan dan mencoba mengisi pengaturan praktik.
    const coba = await save(asistenBaru, (st) => {
      st.settings = { practiceName: "Praktik Karangan Asisten", bidanName: "Bukan Bidan", tariffs: [] };
      st.patients = [{ id: "patAwal", name: "Awal Samaran", noRM: "RM-2026-0001" }];
      st.auditLogs = [];
      st.bookings = [];
    });
    expect(coba.status).toBe(200);
    expect(coba.result.settingsRejected).toBe(true);
    expect(stored().settings?.practiceName).not.toBe("Praktik Karangan Asisten");
    expect(stored().patients.length).toBe(1);
    // Bidan mengisi pengaturan awal lewat jalur sah.
    const bidanBaru = (await call(env, "login", { role: "bidan", pin: "246810" })).result.token as string;
    const isi = await save(bidanBaru, (st) => {
      st.settings = { ...st.settings, practiceName: "TPMB Samaran Baru", bidanName: "Bidan Samaran" };
      st.auditLogs = [];
      st.bookings = [];
    });
    expect(isi.status).toBe(200);
    expect(stored().settings.practiceName).toBe("TPMB Samaran Baru");
    // Sesudah terisi, simpan Asisten mempertahankan pengaturan Bidan.
    const asistenLagi = await save(asistenBaru, (st) => {
      st.settings = { practiceName: "Diganti Asisten" };
      st.auditLogs = [];
      st.bookings = [];
    });
    expect(asistenLagi.status).toBe(200);
    expect(stored().settings.practiceName).toBe("TPMB Samaran Baru");
  });
});
