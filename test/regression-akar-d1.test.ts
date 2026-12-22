// Regresi akar D1 TPMB (audit independen 21 Des 2026 malam #7):
// plafon D1 2 MB/baris. Data samaran, Worker asli, D1 tiruan setia:
// batch() = satu transaksi (gagal = rollback), dan setiap tulisan
// baris > 2.000.000 byte ditolak seperti D1 sungguhan.
import { describe, expect, test } from "bun:test";
import worker from "../src/worker";
import * as sec from "../src/security";

const ROW_LIMIT = 2_000_000;
const enc = new TextEncoder();
const bytes = (v: string) => enc.encode(v).length;
const img = (ch: string, total = 900_000) =>
  "data:image/png;base64," + ch.repeat(total - "data:image/png;base64,".length);
const LOGO = img("A");
const TTD = img("B");
const STAMP = img("C");

function patient(i: number, noteLen = 0): any {
  return {
    id: `pat${i}`, name: `Pasien Samaran ${i}`,
    noRM: `RM-2026-${String(i).padStart(5, "0")}`,
    nik: `320123456789${String(i).padStart(4, "0")}`,
    phone: "081200000001", dob: "2000-01-01", sex: "P",
    ...(noteLen ? { note: "x".repeat(noteLen) } : {}),
  };
}
function baseState(): any {
  return {
    settings: {
      practiceName: "TPMB Samaran", bidanName: "Bidan Samaran",
      sipb: "SIPB-SAMARAN", str: "STR-SAMARAN-123",
      address: "Jalan Samaran", phone: "081200000000", schedule: "Senin-Sabtu",
      logoDataUrl: "", ttdDataUrl: "", stampDataUrl: "",
      tariffs: [{ id: "anc", name: "ANC Samaran", category: "Kehamilan", price: 75000 }],
      satusehat: { environment: "sandbox", organizationId: "", clientId: "", practitionerIhs: "", locationId: "" },
    },
    queueDisplay: { currentCall: null, history: [], speechEnabled: true },
    counters: { noRM: 1, invoice: 0, queueByDate: {} },
    patients: [patient(1)],
    queues: [], invoices: [], letters: [],
  };
}

function fakeEnv(state: any = baseState(), opts: { batch?: boolean } = {}) {
  const store = new Map<string, string>();
  // Seed langsung = baris lama yang sudah telanjur ada (bisa > plafon
  // pada skenario migrasi); tulisan lewat Worker tetap kena plafon.
  store.set(sec.KEYS.state, JSON.stringify(state));
  store.set(sec.KEYS.stateVersion, "0");
  store.set(sec.KEYS.bookings, "[]");
  store.set(sec.KEYS.audit, "[]");
  store.set(sec.KEYS.auth, "{}");
  const setRow = (key: string, value: string): number => {
    if (bytes(key) + bytes(value) > ROW_LIMIT) {
      throw new Error(`D1 tiruan: baris ${key} melewati plafon 2 MB`);
    }
    store.set(key, value);
    return 1;
  };
  const exec = (sql: string, args: unknown[]): number => {
    const a = args.map(String);
    if (sql.includes("INSERT INTO settings (key, value) SELECT")) {
      // Gerbang klaim: token hanya tertulis bila semua syarat
      // (pasangan kunci/expected sesudah 4 bind pertama) terpenuhi
      // dan gerbang masih kosong.
      const [key, value] = a;
      for (let i = 4; i < a.length; i += 2) {
        if (store.get(a[i]!) !== a[i + 1]) return 0;
      }
      const cur = store.get(key!);
      if (cur !== undefined && cur !== "") return 0;
      return setRow(key!, value!);
    }
    if (sql.includes("WHERE settings.value = ''")) {
      const [key, value] = a;
      const cur = store.get(key!);
      if (cur !== undefined && cur !== "") return 0;
      return setRow(key!, value!);
    }
    if (sql.startsWith("INSERT")) return setRow(a[0]!, a[1]!);
    const [value, key, expected, ...guards] = a;
    if (store.get(key!) !== expected) return 0;
    for (let i = 0; i < guards.length; i += 2) {
      if (store.get(guards[i]!) !== guards[i + 1]) return 0;
    }
    return setRow(key!, value!);
  };
  const DB: any = {
    prepare(sql: string) {
      return {
        _sql: sql,
        _args: [] as unknown[],
        bind(...args: unknown[]) { this._args = args; return this; },
        async first() {
          const v = store.get(String(this._args[0]));
          return v === undefined ? null : { value: v };
        },
        async run() { return { meta: { changes: exec(sql, this._args) } }; },
      };
    },
  };
  if (opts.batch !== false) {
    DB.batch = async (stmts: any[]) => {
      const backup = new Map(store);
      try {
        return stmts.map((st) => ({ meta: { changes: exec(st._sql, st._args) } }));
      } catch (err) {
        store.clear();
        for (const [k, v] of backup) store.set(k, v);
        throw err;
      }
    };
  }
  return { env: { DB } as never, store };
}

let ipSeq = 0;
async function call(env: never, action: string, args: Record<string, unknown> = {}) {
  const res = await worker.fetch(new Request("https://uji.local/actions", {
    method: "POST",
    headers: {
      "content-type": "application/json", origin: "https://uji.local",
      "cf-connecting-ip": `10.41.${Math.floor(++ipSeq / 250)}.${ipSeq % 250}`,
    },
    body: JSON.stringify({ action, args }),
  }), env);
  const text = await res.text();
  let json: any = null;
  try { json = JSON.parse(text); } catch { /* abaikan */ }
  return { status: res.status, text, result: json?.result, error: json?.error as string | undefined };
}

async function seeded(state: any = baseState(), opts: { batch?: boolean } = {}) {
  const { env, store } = fakeEnv(state, opts);
  const setup = await call(env, "setupFirstPin", { pin: "246810" });
  expect(setup.status).toBe(200);
  const bidanToken = setup.result.token as string;
  expect((await call(env, "setPin", { token: bidanToken, target: "asisten", pin: "975310" })).status).toBe(200);
  const asisten = await call(env, "login", { role: "asisten", pin: "975310" });
  const asistenToken = asisten.result.token as string;
  const get = async (token: string) => {
    const r = await call(env, "getAppState", { token });
    expect(r.status).toBe(200);
    return { ...r.result, state: JSON.parse(r.result.stateJson || "{}") };
  };
  const save = async (token: string, mutate: (st: any) => void) => {
    const base = await get(token);
    const st = base.state;
    mutate(st);
    return call(env, "saveAppState", {
      token, stateJson: JSON.stringify(st),
      baseVersion: base.version, baseHash: base.stateHash,
    });
  };
  const rowSizes = () => [...store.entries()].map(([k, v]) => [k, bytes(v)] as const);
  const expectRowsFit = () => {
    for (const [k, n] of rowSizes()) {
      expect(n, `baris ${k}`).toBeLessThanOrEqual(1_500_000);
    }
  };
  return { env, store, bidanToken, asistenToken, get, save, rowSizes, expectRowsFit };
}

describe("akar D1 #7 plafon 2 MB/baris", () => {
  test("migrasi state lama 2,7 MB (logo+TTD+stempel 900rb) tanpa hilang, tiap baris muat", async () => {
    const legacy = baseState();
    legacy.settings.logoDataUrl = LOGO;
    legacy.settings.ttdDataUrl = TTD;
    legacy.settings.stampDataUrl = STAMP;
    legacy.patients = [patient(1), patient(2)];
    expect(bytes(JSON.stringify(legacy))).toBeGreaterThan(2_700_000);
    const { store, bidanToken, asistenToken, get, save, expectRowsFit } = await seeded(legacy);

    // Migrasi terjadi pada sentuhan pertama (setupFirstPin di seeded).
    const manifest = JSON.parse(store.get(sec.KEYS.state)!);
    expect(manifest.__tpmbChunks).toBe(2);
    expect(store.get(sec.KEYS.assetLogo)).toBe(LOGO);
    expect(store.get(sec.KEYS.assetTtd)).toBe(TTD);
    expect(store.get(sec.KEYS.assetStamp)).toBe(STAMP);
    const joined = Array.from({ length: manifest.count }, (_, i) =>
      store.get(sec.stateChunkKey(i)) ?? "").join("");
    const rest = JSON.parse(joined);
    expect(rest.settings.logoDataUrl).toBe("");
    expect(rest.settings.ttdDataUrl).toBe("");
    expect(rest.settings.stampDataUrl).toBe("");
    expect(rest.patients.length).toBe(2);
    expectRowsFit();

    // Baca kembali identik untuk Bidan.
    const bidan = await get(bidanToken);
    expect(bidan.state.settings.logoDataUrl).toBe(LOGO);
    expect(bidan.state.settings.ttdDataUrl).toBe(TTD);
    expect(bidan.state.settings.stampDataUrl).toBe(STAMP);
    expect(bidan.state.patients.map((p: any) => p.id)).toEqual(["pat1", "pat2"]);

    // Asisten tetap tidak menerima TTD/stempel, logo tetap tampil.
    const asisten = await get(asistenToken);
    expect(asisten.state.settings.logoDataUrl).toBe(LOGO);
    expect(asisten.state.settings.ttdDataUrl).toBe("");
    expect(asisten.state.settings.stampDataUrl).toBe("");
    expect(JSON.stringify(asisten.state)).not.toContain(TTD.slice(0, 200));
    expect(JSON.stringify(asisten.state)).not.toContain(STAMP.slice(0, 200));

    // Simpan Asisten sesudah migrasi: aset TTD/stempel tidak berubah.
    const saved = await save(asistenToken, (st) => { st.patients.push(patient(3)); });
    expect(saved.status).toBe(200);
    expect(store.get(sec.KEYS.assetTtd)).toBe(TTD);
    expect(store.get(sec.KEYS.assetStamp)).toBe(STAMP);
    expectRowsFit();
    const after = await get(bidanToken);
    expect(after.state.patients.length).toBe(3);
    expect(after.state.settings.ttdDataUrl).toBe(TTD);
  });

  test("state utama bertahun-tahun >2 MB terpecah potongan, baca gabung identik, simpan bersamaan satu pemenang", async () => {
    const { env, store, bidanToken, get, save, expectRowsFit } = await seeded();
    const many = Array.from({ length: 3000 }, (_, i) => patient(i + 1, 800));
    const saved = await save(bidanToken, (st) => { st.patients = many; });
    expect(saved.status).toBe(200);
    const manifest = JSON.parse(store.get(sec.KEYS.state)!);
    expect(manifest.__tpmbChunks).toBe(2);
    expect(manifest.count).toBeGreaterThanOrEqual(5);
    expectRowsFit();
    const back = await get(bidanToken);
    expect(back.state.patients.length).toBe(3000);
    expect(back.state.patients[2999].note.length).toBe(800);
    expect(back.state.patients[2999].noRM).toBe(many[2999].noRM);

    // Dua simpan dari potret sama: tepat satu menang, yang kalah
    // konflik dan tidak meninggalkan tulisan sebagian.
    const base = await get(bidanToken);
    const mk = (id: string, i: number) => {
      const st = JSON.parse(JSON.stringify(base.state));
      st.patients.push({ ...patient(i), id });
      return call(env, "saveAppState", {
        token: bidanToken, stateJson: JSON.stringify(st),
        baseVersion: base.version, baseHash: base.stateHash,
      });
    };
    const [r1, r2] = await Promise.all([mk("patMenangA", 3001), mk("patMenangB", 3002)]);
    expect([r1.status, r2.status].sort()).toEqual([200, 409]);
    const after = await get(bidanToken);
    expect(after.version).toBe(base.version + 1);
    expect(after.state.patients.length).toBe(3001);
    expectRowsFit();
  });

  test("menyusut kembali satu baris: potongan+aset sisa dibersihkan; state kecil lama tidak disentuh", async () => {
    const small = baseState();
    const { env, store } = fakeEnv(small);
    const before = store.get(sec.KEYS.state);
    expect((await call(env, "getBootstrap")).status).toBe(200);
    expect(store.get(sec.KEYS.state)).toBe(before);

    const legacy = baseState();
    legacy.settings.logoDataUrl = LOGO;
    legacy.settings.ttdDataUrl = TTD;
    legacy.settings.stampDataUrl = STAMP;
    const s2 = await seeded(legacy);
    expect(JSON.parse(s2.store.get(sec.KEYS.state)!).__tpmbChunks).toBe(2);
    const saved = await s2.save(s2.bidanToken, (st) => {
      st.settings.logoDataUrl = "";
      st.settings.ttdDataUrl = "";
      st.settings.stampDataUrl = "";
    });
    expect(saved.status).toBe(200);
    const row = JSON.parse(s2.store.get(sec.KEYS.state)!);
    expect(row.__tpmbChunks).toBeUndefined();
    expect(row.patients.length).toBe(1);
    expect(s2.store.get(sec.KEYS.assetLogo) ?? "").toBe("");
    expect(s2.store.get(sec.KEYS.assetTtd) ?? "").toBe("");
    expect(s2.store.get(sec.KEYS.assetStamp) ?? "").toBe("");
    expect(s2.store.get(sec.stateChunkKey(0)) ?? "").toBe("");
    s2.expectRowsFit();
  });

  test("restore cadangan lama besar jalan dan terpecah; restore kecil membersihkan sisa; reset bersih", async () => {
    const { env, store, bidanToken, get, expectRowsFit } = await seeded();
    const backup = baseState();
    backup.settings.logoDataUrl = LOGO;
    backup.settings.ttdDataUrl = TTD;
    backup.settings.stampDataUrl = STAMP;
    backup.patients = [patient(11), patient(12)];
    backup.bookings = [];
    backup.auditLogs = [];
    const restored = await call(env, "restoreState", {
      token: bidanToken, stateJson: JSON.stringify(backup),
    });
    expect(restored.status).toBe(200);
    expect(JSON.parse(store.get(sec.KEYS.state)!).__tpmbChunks).toBe(2);
    expectRowsFit();
    const back = await get(bidanToken);
    expect(back.state.settings.ttdDataUrl).toBe(TTD);
    expect(back.state.patients.map((p: any) => p.id)).toEqual(["pat11", "pat12"]);

    const smallBackup = baseState();
    smallBackup.bookings = [];
    smallBackup.auditLogs = [];
    expect((await call(env, "restoreState", {
      token: bidanToken, stateJson: JSON.stringify(smallBackup),
    })).status).toBe(200);
    expect(JSON.parse(store.get(sec.KEYS.state)!).__tpmbChunks).toBeUndefined();
    expect(store.get(sec.KEYS.assetTtd) ?? "").toBe("");
    expect(store.get(sec.stateChunkKey(0)) ?? "").toBe("");

    // Reset dari bentuk terpecah: semua sisa hilang, PIN tetap.
    expect((await call(env, "restoreState", {
      token: bidanToken, stateJson: JSON.stringify(backup),
    })).status).toBe(200);
    expect(JSON.parse(store.get(sec.KEYS.state)!).__tpmbChunks).toBe(2);
    expect((await call(env, "resetData", { token: bidanToken })).status).toBe(200);
    expect(store.get(sec.KEYS.state)).toBe("");
    expect(store.get(sec.KEYS.assetLogo) ?? "").toBe("");
    expect(store.get(sec.KEYS.assetTtd) ?? "").toBe("");
    expect(store.get(sec.KEYS.assetStamp) ?? "").toBe("");
    for (let i = 0; i < 8; i++) expect(store.get(sec.stateChunkKey(i)) ?? "").toBe("");
    expect(store.get(sec.KEYS.bookings)).toBe("[]");
    expectRowsFit();
    const login = await call(env, "login", { role: "bidan", pin: "246810" });
    expect(login.status).toBe(200);
    const empty = await call(env, "getAppState", { token: login.result.token });
    expect(empty.status).toBe(200);
    const emptyState = JSON.parse(empty.result.stateJson || "{}");
    expect(emptyState.patients ?? []).toEqual([]);
    expect(emptyState.bookings ?? []).toEqual([]);
    expect(emptyState.settings?.logoDataUrl ?? "").toBe("");
  });

  test("gambar terlalu besar/tidak valid ditolak ramah sebelum simpan, data tidak berubah", async () => {
    const { store, bidanToken, get, save } = await seeded();
    const before = await get(bidanToken);
    const tooBig = await save(bidanToken, (st) => {
      st.settings.logoDataUrl = img("A", sec.MAX_IMAGE_CHARS + 100);
    });
    expect(tooBig.status).toBe(400);
    expect(tooBig.error).toContain("Logo praktik");
    expect(tooBig.error).toContain("terlalu besar");
    expect(tooBig.error!.toLowerCase()).not.toContain("server");
    const svg = await save(bidanToken, (st) => {
      st.settings.stampDataUrl = "data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=";
    });
    expect(svg.status).toBe(400);
    expect(svg.error).toContain("Stempel praktik");
    const after = await get(bidanToken);
    expect(after.version).toBe(before.version);
    expect(store.get(sec.KEYS.state)).toContain("TPMB Samaran");
  });

  test("audit dan riwayat booking dipangkas menurut byte, yang menunggu dipertahankan", async () => {
    const { store, bidanToken, save, expectRowsFit } = await seeded();
    const audit = Array.from({ length: 4000 }, (_, i) => ({
      id: `aud${i}`, timestamp: new Date().toISOString(), date: "2026-12-21",
      time: "10:00", module: "Uji", action: "Lama", summary: "y".repeat(500),
    }));
    store.set(sec.KEYS.audit, JSON.stringify(audit));
    const bookings: any[] = [{
      id: "bkgTunggu", name: "Menunggu Samaran", phone: "081200000009",
      date: "2026-12-22", time: "", note: "", status: "menunggu",
      serviceName: "", serviceCategory: "", servicePrice: 0,
      createdAt: new Date().toISOString(),
    }];
    for (let i = 0; i < 3000; i++) {
      bookings.push({
        id: `bkg${i}`, name: `Riwayat ${i}`, phone: "081200000008",
        date: "2026-12-01", time: "", note: "z".repeat(600), status: "dikonfirmasi",
        serviceName: "", serviceCategory: "", servicePrice: 0,
        createdAt: new Date().toISOString(),
      });
    }
    store.set(sec.KEYS.bookings, JSON.stringify(bookings));
    const saved = await save(bidanToken, (st) => { st.patients.push(patient(77)); });
    expect(saved.status).toBe(200);
    expect(bytes(store.get(sec.KEYS.audit)!)).toBeLessThanOrEqual(1_500_000);
    expect(bytes(store.get(sec.KEYS.bookings)!)).toBeLessThanOrEqual(1_500_000);
    const keptBookings = JSON.parse(store.get(sec.KEYS.bookings)!);
    expect(keptBookings.some((b: any) => b.id === "bkgTunggu")).toBe(true);
    expectRowsFit();
  });

  test("potongan rusak = galat jelas, bukan state kosong; tanpa batch pun terpecah jalan", async () => {
    const legacy = baseState();
    legacy.settings.logoDataUrl = LOGO;
    legacy.settings.ttdDataUrl = TTD;
    legacy.settings.stampDataUrl = STAMP;
    const s1 = await seeded(legacy);
    const chunk0 = s1.store.get(sec.stateChunkKey(0))!;
    s1.store.set(sec.stateChunkKey(0), "X" + chunk0.slice(1));
    const broken = await call(s1.env, "getAppState", { token: s1.bidanToken });
    expect(broken.status).toBe(400);
    expect(broken.error).toContain("tidak utuh");

    const s2 = await seeded(legacy, { batch: false });
    const back = await s2.get(s2.bidanToken);
    expect(back.state.settings.stampDataUrl).toBe(STAMP);
    const saved = await s2.save(s2.bidanToken, (st) => { st.patients.push(patient(55)); });
    expect(saved.status).toBe(200);
    s2.expectRowsFit();
    expect((await s2.get(s2.bidanToken)).state.patients.length).toBe(2);
  });

  test("secret legacy di state terpecah tetap dimigrasi terenkripsi sesudah kunci dipasang", async () => {
    const legacy = baseState();
    legacy.settings.logoDataUrl = LOGO;
    legacy.settings.ttdDataUrl = TTD;
    legacy.settings.stampDataUrl = STAMP;
    legacy.settings.satusehat.clientSecret = "secret-legacy-samaran";
    const s1 = await seeded(legacy);
    expect(JSON.parse(s1.store.get(sec.KEYS.state)!).__tpmbChunks).toBe(2);
    (s1.env as any).SATUSEHAT_SECRET_KEY = "k".repeat(40);
    expect((await call(s1.env, "getBootstrap")).status).toBe(200);
    expect(s1.store.get(sec.KEYS.secret)).toStartWith("enc:v1:");
    const manifest = JSON.parse(s1.store.get(sec.KEYS.state)!);
    const joined = Array.from({ length: manifest.count }, (_, i) =>
      s1.store.get(sec.stateChunkKey(i)) ?? "").join("");
    expect(joined).not.toContain("secret-legacy-samaran");
    expect(s1.store.get(sec.KEYS.assetTtd)).toBe(TTD);
    const back = await s1.get(s1.bidanToken);
    expect(back.state.settings.ttdDataUrl).toBe(TTD);
    s1.expectRowsFit();
  });
});
