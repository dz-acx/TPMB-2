// Turnstile booking publik (22 Des 2026): secret aktif = token wajib
// terverifikasi siteverify (fetch ditiru), secret kosong = fallback
// honeypot + batas server tetap bekerja tanpa token.
import { afterEach, describe, expect, test } from "bun:test";
import worker from "../src/worker";

function fakeEnv(extra: Record<string, string> = {}) {
  const store = new Map<string, string>();
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Makassar" }).format(new Date());
  store.set("tpmb_pribadi_state_v1", JSON.stringify({
    settings: { practiceName: "TPMB Samaran", bidanName: "Bidan Samaran" },
    queues: [], patients: [],
  }));
  store.set("tpmb_bookings", "[]");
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
          const [value, key, expected] = this._args.map(String);
          if (store.get(key) !== expected) return { meta: { changes: 0 } };
          store.set(key, value);
          return { meta: { changes: 1 } };
        },
      };
    },
  };
  return { env: { DB, ...extra } as never, store, today };
}

let ipSeq = 100;
async function call(env: never, action: string, args: Record<string, unknown>) {
  const res = await worker.fetch(new Request("https://uji.local/actions", {
    method: "POST",
    headers: { "content-type": "application/json", origin: "https://uji.local", "cf-connecting-ip": `10.1.0.${++ipSeq}` },
    body: JSON.stringify({ action, args }),
  }), env);
  return { status: res.status, text: await res.text(), csp: res.headers.get("content-security-policy") ?? "" };
}

const booking = (today: string, extra: Record<string, unknown> = {}) => ({
  name: "Pasien Samaran", phone: "082468107890", date: today, note: "", website: "", ...extra,
});

const realFetch = globalThis.fetch;
afterEach(() => { globalThis.fetch = realFetch; });

function mockSiteverify(result: unknown, capture?: { url?: string; body?: any }) {
  globalThis.fetch = (async (url: any, init: any) => {
    if (capture) { capture.url = String(url); capture.body = JSON.parse(String(init.body)); }
    if (result instanceof Error) throw result;
    return new Response(JSON.stringify(result), { status: 200, headers: { "content-type": "application/json" } });
  }) as typeof fetch;
}

describe("Turnstile aktif (TURNSTILE_SECRET terisi)", () => {
  test("token kosong ditolak sebelum booking tersimpan, siteverify tidak dipanggil", async () => {
    const { env, store, today } = fakeEnv({ TURNSTILE_SECRET: "secret-samaran", TURNSTILE_SITE_KEY: "sitekey-samaran" });
    let called = false;
    globalThis.fetch = (async () => { called = true; throw new Error("tidak boleh"); }) as typeof fetch;
    const r = await call(env, "submitPublicBooking", booking(today));
    expect(r.status).toBe(400);
    expect(r.text).toContain("Verifikasi keamanan belum lolos");
    expect(called).toBe(false);
    expect(JSON.parse(store.get("tpmb_bookings") ?? "[]").length).toBe(0);
  });

  test("token gagal verifikasi ditolak", async () => {
    const { env, store, today } = fakeEnv({ TURNSTILE_SECRET: "secret-samaran" });
    mockSiteverify({ success: false, "error-codes": ["invalid-input-response"] });
    const r = await call(env, "submitPublicBooking", booking(today, { "cf-turnstile-response": "token-salah" }));
    expect(r.status).toBe(400);
    expect(JSON.parse(store.get("tpmb_bookings") ?? "[]").length).toBe(0);
  });

  test("jaringan siteverify gagal = fail-closed ditolak", async () => {
    const { env, today } = fakeEnv({ TURNSTILE_SECRET: "secret-samaran" });
    mockSiteverify(new Error("jaringan putus"));
    const r = await call(env, "submitPublicBooking", booking(today, { "cf-turnstile-response": "token-apa" }));
    expect(r.status).toBe(400);
    expect(r.text).toContain("Verifikasi keamanan belum lolos");
  });

  test("hostname/action tidak cocok ditolak", async () => {
    const { env, today } = fakeEnv({ TURNSTILE_SECRET: "secret-samaran" });
    mockSiteverify({ success: true, hostname: "situs-lain.example", action: "booking" });
    const r1 = await call(env, "submitPublicBooking", booking(today, { "cf-turnstile-response": "token-a" }));
    expect(r1.status).toBe(400);
    mockSiteverify({ success: true, hostname: "uji.local", action: "login" });
    const r2 = await call(env, "submitPublicBooking", booking(today, { "cf-turnstile-response": "token-b" }));
    expect(r2.status).toBe(400);
    // hostname/action kosong atau hilang wajib ditolak (fail-closed).
    mockSiteverify({ success: true, hostname: "", action: "booking" });
    expect((await call(env, "submitPublicBooking", booking(today, { "cf-turnstile-response": "token-c" }))).status).toBe(400);
    mockSiteverify({ success: true, action: "booking" });
    expect((await call(env, "submitPublicBooking", booking(today, { "cf-turnstile-response": "token-d" }))).status).toBe(400);
    mockSiteverify({ success: true, hostname: "uji.local", action: "" });
    expect((await call(env, "submitPublicBooking", booking(today, { "cf-turnstile-response": "token-e" }))).status).toBe(400);
    mockSiteverify({ success: true, hostname: "uji.local" });
    expect((await call(env, "submitPublicBooking", booking(today, { "cf-turnstile-response": "token-f" }))).status).toBe(400);
  });

  test("token valid lolos, siteverify menerima secret+response+remoteip", async () => {
    const { env, store, today } = fakeEnv({ TURNSTILE_SECRET: "secret-samaran", TURNSTILE_SITE_KEY: "sitekey-samaran" });
    const capture: { url?: string; body?: any } = {};
    mockSiteverify({ success: true, hostname: "uji.local", action: "booking" }, capture);
    const r = await call(env, "submitPublicBooking", booking(today, { "cf-turnstile-response": "token-valid" }));
    expect(r.status).toBe(200);
    expect(r.text).toContain('"ok":true');
    expect(capture.url).toBe("https://challenges.cloudflare.com/turnstile/v0/siteverify");
    expect(capture.body.secret).toBe("secret-samaran");
    expect(capture.body.response).toBe("token-valid");
    expect(capture.body.remoteip).toBeTruthy();
    expect(JSON.parse(store.get("tpmb_bookings") ?? "[]").length).toBe(1);
    // secret tidak bocor ke klien
    expect(r.text).not.toContain("secret-samaran");
  });
});

describe("Turnstile tidak aktif (secret kosong)", () => {
  test("fallback: booking tanpa token tetap lolos, honeypot tetap menolak", async () => {
    const { env, store, today } = fakeEnv();
    const ok = await call(env, "submitPublicBooking", booking(today));
    expect(ok.status).toBe(200);
    const trap = await call(env, "submitPublicBooking", booking(today, { phone: "082468107891", website: "spam" }));
    expect(trap.status).toBe(400);
    expect(JSON.parse(store.get("tpmb_bookings") ?? "[]").length).toBe(1);
  });

  test("getPublicBooking: site key kosong + CSP ketat tanpa challenges", async () => {
    const { env, today } = fakeEnv();
    const r = await call(env, "getPublicBooking", { date: today });
    expect(r.text).toContain('"turnstileSiteKey":""');
    expect(r.csp).not.toContain("challenges.cloudflare.com");
    expect(r.csp).toContain("frame-src 'none'");
  });
});

describe("site key dikonfigurasi", () => {
  test("getPublicBooking mengirim site key, CSP membuka challenges", async () => {
    const { env, today } = fakeEnv({ TURNSTILE_SECRET: "secret-samaran", TURNSTILE_SITE_KEY: "sitekey-samaran" });
    const r = await call(env, "getPublicBooking", { date: today });
    expect(r.text).toContain('"turnstileSiteKey":"sitekey-samaran"');
    expect(r.text).not.toContain("secret-samaran");
    expect(r.csp).toContain("script-src 'self' https://challenges.cloudflare.com");
    expect(r.csp).toContain("frame-src https://challenges.cloudflare.com");
  });
});
