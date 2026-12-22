// Uji regresi audit 21 Des 2026 nomor 1-2 SAJA.
// Jalankan: bun test test/regression-audit-1-2.test.ts
// Kelas yang dijaga (checklist local-bug-hunt): auth-bypass/session
// (peran login dan target PIN karangan, kode pemulihan jadi sesi,
// sesi pemulihan terbatas) dan race-condition (simpan state
// bersamaan: tepat satu menang, yang kalah 409 tanpa efek samping).
// Semua data samaran, D1 tiruan dengan klaim bersyarat atomik yang
// sama seperti worker.ts (termasuk baris belum ada = nilai kosong).
import { describe, expect, test } from "bun:test";
import worker from "../src/worker";

function fakeEnv(opts: { withState?: boolean } = {}) {
  const store = new Map<string, string>();
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Makassar" }).format(new Date());
  if (opts.withState !== false) {
    store.set("tpmb_pribadi_state_v1", JSON.stringify({
      settings: {
        practiceName: "TPMB Samaran", bidanName: "Bidan Samaran",
        tariffs: [{ id: "anc", name: "ANC Samaran", category: "Kehamilan", price: 75000 }],
      },
      queueDisplay: { marker: "awal" },
      queues: [], patients: [],
    }));
    store.set("tpmb_state_version", "0");
  }
  store.set("tpmb_bookings", "[]");
  store.set("tpmb_audit_logs", "[]");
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
          // Jeda acak kecil sebelum langkah atomik supaya balapan
          // benar-benar terjadi; cek+tulisnya sendiri tanpa jeda.
          await new Promise((r) => setTimeout(r, Math.random() * 3));
          if (sql.includes("WHERE settings.value = ''")) {
            // Sisip bersyarat: hanya bila baris belum ada atau kosong.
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
          // UPDATE ... WHERE key=? AND value=? (klaim bersyarat)
          const [value, key, expected] = this._args.map(String);
          if (store.get(key) !== expected) return { meta: { changes: 0 } };
          store.set(key, value);
          return { meta: { changes: 1 } };
        },
      };
    },
  };
  return { env: { DB } as never, store, today };
}

let ipSeq = 0;
async function call(env: never, action: string, args: Record<string, unknown> = {}) {
  const res = await worker.fetch(new Request("https://uji.local/actions", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      origin: "https://uji.local",
      "cf-connecting-ip": `10.1.0.${++ipSeq % 250}`,
    },
    body: JSON.stringify({ action, args }),
  }), env);
  const text = await res.text();
  let json: any = null;
  try { json = JSON.parse(text); } catch { /* biarkan null */ }
  return { status: res.status, text, json, result: json?.result, error: json?.error as string | undefined };
}

/** Bidan 246810 + Asisten 975310 + kode pemulihan, semua samaran. */
async function seeded(opts: { withState?: boolean } = {}) {
  const { env, store, today } = fakeEnv(opts);
  const setup = await call(env, "setupFirstPin", { pin: "246810" });
  expect(setup.status).toBe(200);
  const bidanToken = setup.result.token as string;
  const setAsisten = await call(env, "setPin", { token: bidanToken, target: "asisten", pin: "975310" });
  expect(setAsisten.status).toBe(200);
  const rec = await call(env, "createRecoveryCode", { token: bidanToken });
  expect(rec.status).toBe(200);
  const recoveryCode = rec.result.code as string;
  const asisten = await call(env, "login", { role: "asisten", pin: "975310" });
  expect(asisten.status).toBe(200);
  return { env, store, today, bidanToken, asistenToken: asisten.result.token as string, recoveryCode };
}

function saveArgs(token: string, base: any, marker: string, auditId?: string) {
  const state = base.stateJson ? JSON.parse(base.stateJson) : { settings: { practiceName: "TPMB Samaran" }, patients: [] };
  state.queueDisplay = { marker };
  state.bookings = [];
  // Pasangan modul/aksi sah tampilan: sejak audit #7 entri klien
  // bermodul karangan dibuang server, jadi fixture memakai yang sah.
  state.auditLogs = auditId ? [{ id: auditId, module: "Antrean", action: "Panggil", summary: marker }] : [];
  return {
    token,
    stateJson: JSON.stringify(state),
    baseVersion: base.version,
    baseHash: base.stateHash,
  };
}

describe("audit #1 peran login hanya bidan/asisten", () => {
  test("role karangan ditolak generik, kode pemulihan tidak terpakai dan tidak terkunci", async () => {
    const { env, recoveryCode } = await seeded();
    const codeTanpaStrip = recoveryCode.replace(/-/g, "");
    for (const role of ["recovery", "constructor", "__proto__", "toString", "hasOwnProperty", "admin", "", "BIDAN", null, 123, {}]) {
      for (const pin of [recoveryCode, codeTanpaStrip, "246810"]) {
        const r = await call(env, "login", { role, pin });
        expect(r.status).toBe(400);
        expect(r.error).toBe("PIN salah. Periksa kembali peran dan PIN Anda.");
        expect(r.text).not.toContain("token");
        expect(r.text).not.toContain("TypeError");
      }
    }
    // Kode pemulihan masih hidup dan embernya tidak terkunci oleh
    // percobaan role karangan di atas.
    const boot = await call(env, "getBootstrap");
    expect(boot.result.hasRecovery).toBe(true);
    const rec = await call(env, "recoverPin", { code: recoveryCode });
    expect(rec.status).toBe(200);
    expect(rec.result.recovery).toBe(true);
    // Login normal dua peran tetap jalan.
    expect((await call(env, "login", { role: "bidan", pin: "246810" })).status).toBe(200);
    expect((await call(env, "login", { role: "asisten", pin: "975310" })).status).toBe(200);
    expect((await call(env, "login", { role: "bidan", pin: "salah" })).status).toBe(400);
  });

  test("setPin target karangan ditolak, tidak ada peran baru tersimpan", async () => {
    const { env, store, bidanToken, asistenToken } = await seeded();
    for (const target of ["recovery", "constructor", "__proto__", "admin", "", null, 123]) {
      const r = await call(env, "setPin", { token: bidanToken, target, pin: "999999" });
      expect(r.status).toBe(400);
      expect(r.error).toBe("Permintaan tidak bisa diproses.");
    }
    const auth = JSON.parse(store.get("tpmb_auth_pins") ?? "{}");
    expect(Object.keys(auth).sort()).toEqual(["asisten", "bidan", "gen", "recovery"]);
    // PIN karangan itu tidak bisa dipakai masuk dengan nama apa pun,
    // PIN lama dua peran utuh, Asisten tetap tidak bisa mengatur PIN.
    expect((await call(env, "login", { role: "recovery", pin: "999999" })).status).toBe(400);
    expect((await call(env, "login", { role: "bidan", pin: "246810" })).status).toBe(200);
    expect((await call(env, "setPin", { token: asistenToken, target: "bidan", pin: "999999" })).status).toBe(400);
  });

  test("sesi lama berperanan karangan tidak berlaku lagi", async () => {
    const { env, store } = await seeded();
    const token = "a".repeat(64);
    const hashBuf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token));
    const tokenHash = Array.from(new Uint8Array(hashBuf)).map((b) => b.toString(16).padStart(2, "0")).join("");
    for (const role of ["recovery", "constructor", "admin"]) {
      store.set("tpmb_auth_sessions", JSON.stringify([{
        tokenHash, role, createdAt: Date.now(), expiresAt: Date.now() + 3600_000,
      }]));
      const r = await call(env, "getAppState", { token });
      expect(r.status).toBe(400);
      expect(r.error).toContain("Sesi tidak berlaku");
    }
  });
});

describe("audit #1 kode pemulihan sekali pakai, sesi terbatas", () => {
  test("sesi pemulihan hanya mengatur PIN Bidan baru, lalu wajib masuk normal", async () => {
    const { env, bidanToken, asistenToken, recoveryCode } = await seeded();
    const rec = await call(env, "recoverPin", { code: recoveryCode });
    expect(rec.status).toBe(200);
    const token = rec.result.token as string;
    expect(token).toMatch(/^[0-9a-f]{64}$/);

    // Kode langsung hangus, pemakaian kedua ditolak.
    const reuse = await call(env, "recoverPin", { code: recoveryCode });
    expect(reuse.status).toBe(400);
    expect(reuse.error).toBe("Kode pemulihan tidak cocok.");
    expect((await call(env, "getBootstrap")).result.hasRecovery).toBe(false);

    // Sesi lama dua peran sudah dicabut begitu kode terpakai.
    expect((await call(env, "getAppState", { token: bidanToken })).status).toBe(400);
    expect((await call(env, "getAppState", { token: asistenToken })).status).toBe(400);

    // Sesi pemulihan tidak bisa aksi klinik/admin/state apa pun.
    const base = { stateJson: JSON.stringify({ settings: {}, patients: [] }), version: 0, stateHash: "x" };
    for (const [action, args] of [
      ["getAppState", { token }],
      ["saveAppState", saveArgs(token, base, "jahat")],
      ["getClinicBookings", { token }],
      ["resetData", { token }],
      ["restoreState", { token, stateJson: "{}" }],
      ["createRecoveryCode", { token }],
      ["setSatusehatSecret", { token, secret: "jahat" }],
      ["getSatusehatStatus", { token }],
    ] as const) {
      const r = await call(env, action, args as Record<string, unknown>);
      expect(r.status).toBe(400);
      expect(r.error).toContain("Sesi tidak berlaku");
    }
    // Target selain Bidan dan PIN kosong/pendek ditolak, sesi tetap
    // bisa dipakai mencoba lagi dengan PIN yang benar.
    expect((await call(env, "setPin", { token, target: "asisten", pin: "111111" })).status).toBe(400);
    expect((await call(env, "setPin", { token, target: "recovery", pin: "111111" })).status).toBe(400);
    expect((await call(env, "setPin", { token, target: "bidan", pin: "" })).status).toBe(400);
    expect((await call(env, "setPin", { token, target: "bidan", pin: "12" })).status).toBe(400);

    const set = await call(env, "setPin", { token, target: "bidan", pin: "135790" });
    expect(set.status).toBe(200);

    // Sesi pemulihan mati sesudah PIN terpasang.
    expect((await call(env, "setPin", { token, target: "bidan", pin: "333333" })).status).toBe(400);
    expect((await call(env, "getAppState", { token })).status).toBe(400);

    // Wajib masuk normal: PIN lama ditolak, PIN baru diterima dan
    // membuka data; PIN Asisten tidak berubah.
    expect((await call(env, "login", { role: "bidan", pin: "246810" })).status).toBe(400);
    const masuk = await call(env, "login", { role: "bidan", pin: "135790" });
    expect(masuk.status).toBe(200);
    expect((await call(env, "getAppState", { token: masuk.result.token })).status).toBe(200);
    expect((await call(env, "login", { role: "asisten", pin: "975310" })).status).toBe(200);
    // Kode lama tetap hangus.
    expect((await call(env, "recoverPin", { code: recoveryCode })).status).toBe(400);
  });

  test("10 kiriman kode pemulihan bersamaan: tepat satu sesi terbatas terbit", async () => {
    const { env, recoveryCode } = await seeded();
    const results = await Promise.all(
      Array.from({ length: 10 }, () => call(env, "recoverPin", { code: recoveryCode })),
    );
    const menang = results.filter((r) => r.status === 200);
    const kalah = results.filter((r) => r.status === 400);
    expect(menang.length).toBe(1);
    expect(kalah.length).toBe(9);
    expect(kalah.every((r) => r.error === "Kode pemulihan tidak cocok.")).toBe(true);
    // Sesi pemenang tetap terbatas, bukan sesi klinik.
    expect((await call(env, "getAppState", { token: menang[0]!.result.token })).status).toBe(400);
  });
});

describe("audit #2 simpan state bersamaan tepat satu menang", () => {
  test("20 kiriman bersamaan diulang 20 ronde: 1 sukses + 19 konflik 409 tiap ronde", async () => {
    const { env, store, bidanToken } = await seeded();
    let base = (await call(env, "getAppState", { token: bidanToken })).result;
    expect(base.stateHash).toMatch(/^[0-9a-f]{64}$/);
    for (let round = 0; round < 20; round++) {
      const results = await Promise.all(
        Array.from({ length: 20 }, (_, i) =>
          call(env, "saveAppState", saveArgs(bidanToken, base, `ronde${round}-kirim${i}`, `aud_r${round}_i${i}`))),
      );
      const menang = results.filter((r) => r.status === 200);
      const kalah = results.filter((r) => r.status === 409);
      expect(menang.length).toBe(1);
      expect(kalah.length).toBe(19);
      expect(kalah.every((r) => r.json.code === "KONFLIK_VERSI")).toBe(true);
      expect(kalah.every((r) => (r.error ?? "").includes("muat ulang halaman"))).toBe(true);
      expect(kalah.every((r) => !(r.error ?? "").toLowerCase().includes("server"))).toBe(true);
      // Isi tersimpan persis milik pemenang, versi naik tepat satu,
      // audit hanya memuat entri pemenang ronde ini (yang kalah
      // tanpa efek samping).
      const winnerIdx = results.findIndex((r) => r.status === 200);
      const stored = JSON.parse(store.get("tpmb_pribadi_state_v1") ?? "{}");
      expect(stored.queueDisplay.marker).toBe(`ronde${round}-kirim${winnerIdx}`);
      expect(menang[0]!.result.version).toBe(base.version + 1);
      const audit = JSON.parse(store.get("tpmb_audit_logs") ?? "[]");
      const rondeIni = audit.filter((e: any) => String(e.id).startsWith(`aud_r${round}_`));
      expect(rondeIni.map((e: any) => e.id)).toEqual([`aud_r${round}_i${winnerIdx}`]);
      base = {
        stateJson: JSON.stringify(stored),
        version: menang[0]!.result.version,
        stateHash: menang[0]!.result.stateHash,
      };
    }
  }, 60_000);

  test("klien lama tanpa sidik isi: 20 bersamaan tepat satu menang, lalu simpan berurutan jalan", async () => {
    const { env, store, bidanToken } = await seeded();
    const base = (await call(env, "getAppState", { token: bidanToken })).result;
    const lama = (marker: string) => {
      const args = saveArgs(bidanToken, base, marker);
      delete (args as any).baseHash;
      return args;
    };
    const results = await Promise.all(
      Array.from({ length: 20 }, (_, i) => call(env, "saveAppState", lama(`lama-${i}`))),
    );
    expect(results.filter((r) => r.status === 200).length).toBe(1);
    expect(results.filter((r) => r.status === 409).length).toBe(19);
    const winnerIdx = results.findIndex((r) => r.status === 200);
    const stored = JSON.parse(store.get("tpmb_pribadi_state_v1") ?? "{}");
    expect(stored.queueDisplay.marker).toBe(`lama-${winnerIdx}`);
    // Simpan berurutan klien lama dengan versi pemenang tetap jalan,
    // putar ulang versi basi ditolak 409 dan tidak menimpa.
    const next = lama("lama-berikut");
    next.baseVersion = results[winnerIdx]!.result.version;
    next.stateJson = JSON.stringify({ ...stored, queueDisplay: { marker: "lama-berikut" }, bookings: [], auditLogs: [] });
    expect((await call(env, "saveAppState", next)).status).toBe(200);
    expect((await call(env, "saveAppState", lama("lama-basi"))).status).toBe(409);
    expect(JSON.parse(store.get("tpmb_pribadi_state_v1") ?? "{}").queueDisplay.marker).toBe("lama-berikut");
  });

  test("Bidan dan Asisten bersamaan dari dasar sama: tepat satu menang", async () => {
    const { env, store, bidanToken, asistenToken } = await seeded();
    const baseBidan = (await call(env, "getAppState", { token: bidanToken })).result;
    const baseAsisten = (await call(env, "getAppState", { token: asistenToken })).result;
    expect(baseAsisten.version).toBe(baseBidan.version);
    expect(baseAsisten.stateHash).toBe(baseBidan.stateHash);
    const kiriman = [
      ...Array.from({ length: 10 }, (_, i) => call(env, "saveAppState", saveArgs(bidanToken, baseBidan, `bidan-${i}`))),
      ...Array.from({ length: 10 }, (_, i) => call(env, "saveAppState", saveArgs(asistenToken, baseAsisten, `asisten-${i}`))),
    ];
    const results = await Promise.all(kiriman);
    expect(results.filter((r) => r.status === 200).length).toBe(1);
    expect(results.filter((r) => r.status === 409).length).toBe(19);
    const winnerIdx = results.findIndex((r) => r.status === 200);
    const marker = winnerIdx < 10 ? `bidan-${winnerIdx}` : `asisten-${winnerIdx - 10}`;
    expect(JSON.parse(store.get("tpmb_pribadi_state_v1") ?? "{}").queueDisplay.marker).toBe(marker);
  });

  test("simpan berurutan dengan sidik baru jalan; putar ulang dasar lama 409 tanpa menimpa", async () => {
    const { env, store, bidanToken } = await seeded();
    const base = (await call(env, "getAppState", { token: bidanToken })).result;
    const pertama = await call(env, "saveAppState", saveArgs(bidanToken, base, "pertama"));
    expect(pertama.status).toBe(200);
    const base2 = {
      stateJson: store.get("tpmb_pribadi_state_v1"),
      version: pertama.result.version,
      stateHash: pertama.result.stateHash,
    };
    const kedua = await call(env, "saveAppState", saveArgs(bidanToken, base2, "kedua"));
    expect(kedua.status).toBe(200);
    expect(kedua.result.version).toBe(base.version + 2);
    const putarUlang = await call(env, "saveAppState", saveArgs(bidanToken, base, "penimpa"));
    expect(putarUlang.status).toBe(409);
    expect(JSON.parse(store.get("tpmb_pribadi_state_v1") ?? "{}").queueDisplay.marker).toBe("kedua");
  });

  test("simpan pertama saat state belum ada: 10 bersamaan tepat satu menang", async () => {
    const { env, store, bidanToken } = await seeded({ withState: false });
    const base = (await call(env, "getAppState", { token: bidanToken })).result;
    // Baris state belum ada sama sekali; sidik dasarnya sidik kosong.
    expect(store.get("tpmb_pribadi_state_v1")).toBeUndefined();
    expect(base.version).toBe(0);
    const results = await Promise.all(
      Array.from({ length: 10 }, (_, i) => call(env, "saveAppState", saveArgs(bidanToken, base, `awal-${i}`))),
    );
    expect(results.filter((r) => r.status === 200).length).toBe(1);
    expect(results.filter((r) => r.status === 409).length).toBe(9);
    const winnerIdx = results.findIndex((r) => r.status === 200);
    expect(JSON.parse(store.get("tpmb_pribadi_state_v1") ?? "{}").queueDisplay.marker).toBe(`awal-${winnerIdx}`);
  });
});
