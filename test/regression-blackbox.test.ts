// Uji regresi temuan audit black-box 20 Des 2026 nomor 1-3.
// Jalankan: bun test test/regression-blackbox.test.ts
// Kelas yang dijaga (checklist local-bug-hunt): api-misconfig/prototype
// (nama aksi warisan Object.prototype), exceptional-conditions (badan
// JSON bukan objek), race-condition (rebut slot booking bersamaan).
import { describe, expect, test } from "bun:test";
import worker from "../src/worker";

const SECRET = "SECRET-SAMARAN-JANGAN-BOCOR-12345";

function fakeEnv() {
  const store = new Map<string, string>();
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Makassar" }).format(new Date());
  store.set("tpmb_pribadi_state_v1", JSON.stringify({
    settings: {
      practiceName: "TPMB Samaran", bidanName: "Bidan Samaran",
      bookingSlots: ["08:00", "09:00"],
      tariffs: [{ id: "anc", name: "ANC Samaran", category: "Kehamilan", price: 75000 }],
    },
    queues: [], patients: [],
  }));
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
          if (sql.startsWith("INSERT")) {
            store.set(String(this._args[0]), String(this._args[1]));
            return { meta: { changes: 1 } };
          }
          // UPDATE ... WHERE key=? AND value=? (klaim bersyarat)
          const [value, key, expected] = this._args.map(String);
          // Jeda acak kecil supaya balapan benar-benar terjadi.
          await new Promise((r) => setTimeout(r, Math.random() * 3));
          if (store.get(key) !== expected) return { meta: { changes: 0 } };
          store.set(key, value);
          return { meta: { changes: 1 } };
        },
      };
    },
  };
  return { env: { DB, SATUSEHAT_SECRET_KEY: SECRET } as never, store, today };
}

let ipSeq = 0;
async function call(env: never, body: unknown, raw?: string) {
  const res = await worker.fetch(new Request("https://uji.local/actions", {
    method: "POST",
    // IP beda tiap panggilan: batas laju per IP bukan yang diuji di sini.
    headers: { "content-type": "application/json", origin: "https://uji.local", "cf-connecting-ip": `10.0.0.${++ipSeq}` },
    body: raw ?? JSON.stringify(body),
  }), env);
  return { status: res.status, text: await res.text() };
}

describe("audit black-box #1 nama aksi warisan prototype", () => {
  test("constructor/toString/__proto__/hasOwnProperty/valueOf ditolak, secret tidak bocor", async () => {
    const { env } = fakeEnv();
    for (const action of ["constructor", "toString", "__proto__", "hasOwnProperty", "valueOf", "prototype"]) {
      const r = await call(env, { action, args: {} });
      expect(r.status).toBe(404);
      expect(r.text).toContain("Aksi tidak dikenal");
      expect(r.text).not.toContain(SECRET);
      expect(r.text).not.toContain("DB");
    }
  });
});

describe("audit black-box #2 badan bukan objek", () => {
  test("null/array/string/angka/args bukan objek -> 400 generik", async () => {
    const { env } = fakeEnv();
    for (const raw of ["null", "[]", '"halo"', "42", "true"]) {
      const r = await call(env, null, raw);
      expect(r.status).toBe(400);
      expect(r.text).toContain("Kiriman tidak valid");
    }
    const r = await call(env, { action: "getBootstrap", args: [1, 2] });
    expect(r.status).toBe(400);
  });
});

describe("booking bersamaan tanpa slot jam", () => {
  test("10 kiriman bersamaan tanpa jam: semua sukses, tidak ada yang hilang", async () => {
    const { env, store, today } = fakeEnv();
    const mk = (i: number) => call(env, {
      action: "submitPublicBooking",
      args: {
        name: `Pasien Samaran ${i}`, phone: `0824681078${String(i).padStart(2, "0")}`,
        date: today, note: "", website: "",
      },
    });
    const results = await Promise.all(Array.from({ length: 10 }, (_, i) => mk(i)));
    expect(results.every((r) => r.status === 200 && r.text.includes('"ok":true'))).toBe(true);
    const bookings = JSON.parse(store.get("tpmb_bookings") ?? "[]");
    expect(bookings.length).toBe(10);
    expect(bookings.every((b: any) => b.time === "")).toBe(true);
  });
});

// Booking publik hanya halaman daftar (keputusan pemilik 20 Des 2026):
// layanan dan biaya tidak boleh keluar ke publik, dan cangkang aplikasi
// tidak boleh tampil di rute publik.
describe("booking publik tanpa layanan/biaya", () => {
  test("getPublicBooking tidak memuat services/price/nama tarif", async () => {
    const { env, today } = fakeEnv();
    const r = await call(env, { action: "getPublicBooking", args: { date: today } });
    expect(r.status).toBe(200);
    expect(r.text).not.toContain("services");
    expect(r.text).not.toContain("price");
    expect(r.text).not.toContain("ANC Samaran");
    expect(r.text).not.toContain("75000");
    expect(r.text).not.toContain("slots");
    expect(r.text).not.toContain("occupied");
    expect(r.text).not.toContain("08:00");
  });

  test("submit tanpa serviceId sukses, tersimpan tanpa layanan/biaya karangan", async () => {
    const { env, store, today } = fakeEnv();
    const r = await call(env, {
      action: "submitPublicBooking",
      args: { name: "Pasien Daftar", phone: "082468107890", date: today, note: "kontrol", website: "" },
    });
    expect(r.text).toContain('"ok":true');
    expect(r.text).not.toContain("serviceName");
    const bookings = JSON.parse(store.get("tpmb_bookings") ?? "[]");
    expect(bookings.length).toBe(1);
    expect(bookings[0].serviceName).toBe("");
    expect(bookings[0].servicePrice).toBe(0);
  });

  test("serviceId karangan dari klien diabaikan, tidak tersimpan", async () => {
    const { env, store, today } = fakeEnv();
    const r = await call(env, {
      action: "submitPublicBooking",
      args: { name: "Pasien Karangan", phone: "082468107891", serviceId: "anc", date: today, time: "09:00", note: "", website: "" },
    });
    expect(r.text).toContain('"ok":true');
    const bookings = JSON.parse(store.get("tpmb_bookings") ?? "[]");
    expect(bookings[0].serviceName).toBe("");
    expect(bookings[0].servicePrice).toBe(0);
  });
});

describe("display tanpa duplikasi panggilan", () => {
  test("nomor sedang dipanggil keluar dari daftar menunggu", async () => {
    const { env, store, today } = fakeEnv();
    const state = JSON.parse(store.get("tpmb_pribadi_state_v1") ?? "{}");
    state.patients = [
      { id: "p1", name: "Siti Samaran" },
      { id: "p2", name: "Dewi Contoh" },
    ];
    state.queues = [
      { id: "q1", date: today, status: "menunggu", number: 1, patientId: "p1", room: "Ruang Bidan" },
      { id: "q2", date: today, status: "menunggu", number: 2, patientId: "p2", room: "Ruang Bidan" },
    ];
    state.queueDisplay = {
      currentCall: { date: today, number: 1, patientName: "Siti Samaran", room: "Ruang Bidan", calledAt: "08:05", calledTimestamp: 1, queueId: "q1" },
      history: [],
    };
    state.settings.schedule = "Senin - Sabtu, 08:00 - 20:00";
    store.set("tpmb_pribadi_state_v1", JSON.stringify(state));
    const r = await call(env, { action: "getPublicDisplay", args: { date: today } });
    expect(r.status).toBe(200);
    const result = JSON.parse(r.text).result;
    expect(result.currentCall.number).toBe(1);
    expect(result.waiting.map((q: any) => q.number)).toEqual([2]);
    expect(result.waitingCount).toBe(1);
    expect(result.schedule).toContain("08:00");
    expect(r.text).not.toContain("Siti Samaran");
  });
});
