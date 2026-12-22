// Regresi 5 temuan keamanan/reliabilitas backend (22 Des 2026).
// 1 claimBatch >50 writes <=100 bound params/statement D1, atomik.
// 2 setPin jalur normal satu claimAll auth+sessions+audit.
// 3 Asisten memodifikasi shiftClosings ditolak; redaksi/kosong lolos.
// 4 witaToUtc/preview/status tanggal rusak tidak RangeError.
// 5 Mutasi SATUSEHAT terikat KEYS.auth (TOCTOU sesi dicabut).
// Semua data samaran lokal; produksi tidak disentuh.
import { Database } from "bun:sqlite";
import { describe, expect, test } from "bun:test";
import * as sec from "../src/security";
import * as ss from "../src/satusehat";
import { __claimBatchForTest } from "../src/worker";

const KEY = "kunci-enkripsi-samaran-uji-0123456789";
const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Makassar" }).format(new Date());

function fakeKv() {
  const store = new Map<string, string>();
  const claims: { key: string; expected: string; value: string }[][] = [];
  let trigger: { key: string; nth: number; count: number; fn: () => void } | null = null;
  const kv = {
    secretKey: KEY,
    async read(k: string) {
      if (trigger && k === trigger.key && ++trigger.count === trigger.nth) {
        const fn = trigger.fn;
        trigger = null;
        fn();
      }
      return store.get(k) ?? "";
    },
    async write(k: string, v: string) { store.set(k, v); },
    async writeIfUnchanged(k: string, expected: string, v: string) {
      if ((store.get(k) ?? "") !== expected) return false;
      store.set(k, v);
      return true;
    },
    async claimBatch(writes: { key: string; expected: string; value: string }[]) {
      claims.push(writes);
      if (writes.some((w) => (store.get(w.key) ?? "") !== w.expected)) return false;
      for (const w of writes) store.set(w.key, w.value);
      return true;
    },
  } as sec.Kv;
  const arm = (key: string, nth: number, fn: () => void) => {
    trigger = { key, nth, count: 0, fn };
  };
  const bumpAuthGen = () => {
    const auth = JSON.parse(store.get(sec.KEYS.auth) || "{}");
    auth.gen = { ...auth.gen, bidan: (Number(auth.gen?.bidan) || 0) + 1 };
    store.set(sec.KEYS.auth, JSON.stringify(auth));
  };
  return { store, kv, claims, arm, bumpAuthGen };
}

describe("1 claimBatch batas 100 bound parameters D1", () => {
  function fakeD1() {
    const db = new Database(":memory:");
    db.run("CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT)");
    const paramCounts: number[] = [];
    const runStmt = (stmt: any) => {
      paramCounts.push(stmt._args.length);
      // Batas keras D1: >100 bound parameters per statement ditolak.
      if (stmt._args.length > 100) throw new Error("too many SQL variables");
      const res = db.query(stmt._sql).run(...stmt._args);
      return { meta: { changes: res.changes } };
    };
    const DB = {
      prepare(sql: string) {
        return {
          _sql: sql,
          _args: [] as unknown[],
          bind(...args: unknown[]) { this._args = args; return this; },
          async first() {
            paramCounts.push(this._args.length);
            const row = db.query(sql).get(...(this._args as any[])) as any;
            return row ?? null;
          },
          async run() { return runStmt(this); },
        };
      },
      async batch(stmts: any[]) {
        // D1 batch = satu transaksi: semua atau tidak sama sekali.
        return db.transaction(() => stmts.map(runStmt))();
      },
    };
    const get = (k: string) =>
      (db.query("SELECT value FROM settings WHERE key = ?").get(k) as any)?.value as string | undefined;
    const set = (k: string, v: string) =>
      db.query("INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").run(k, v);
    return { env: { DB } as never, paramCounts, get, set };
  }

  test(">50 writes berhasil, tiap statement <=100 params, gerbang bersih", async () => {
    const { env, paramCounts, get, set } = fakeD1();
    const writes = Array.from({ length: 60 }, (_, i) => {
      const key = `kunci_${i}`;
      // Separuh baris lama ada, separuh belum ada (expected kosong).
      if (i % 2 === 0) set(key, `lama_${i}`);
      return { key, expected: i % 2 === 0 ? `lama_${i}` : "", value: `baru_${i}` };
    });
    expect(await __claimBatchForTest(env, writes)).toBe(true);
    expect(Math.max(...paramCounts)).toBeLessThanOrEqual(100);
    for (let i = 0; i < 60; i++) expect(get(`kunci_${i}`)).toBe(`baru_${i}`);
    expect(get("tpmb_claim_gate") ?? "").toBe("");
  });

  test("syarat gagal di kelompok akhir: tidak ada yang tertulis, gerbang bersih", async () => {
    const { env, paramCounts, get, set } = fakeD1();
    const writes = Array.from({ length: 60 }, (_, i) => {
      set(`kunci_${i}`, `lama_${i}`);
      return { key: `kunci_${i}`, expected: `lama_${i}`, value: `baru_${i}` };
    });
    // Kunci ke-55 berubah di tengah jalan (di luar kelompok pertama).
    set("kunci_55", "diubah-pihak-lain");
    expect(await __claimBatchForTest(env, writes)).toBe(false);
    expect(Math.max(...paramCounts)).toBeLessThanOrEqual(100);
    for (let i = 0; i < 60; i++) {
      expect(get(`kunci_${i}`)).toBe(i === 55 ? "diubah-pihak-lain" : `lama_${i}`);
    }
    expect(get("tpmb_claim_gate") ?? "").toBe("");
  });
});

describe("2 setPin jalur normal atomik", () => {
  test("satu claimAll auth+sessions+audit; sesi aktif dipertahankan, sesi lama target dicabut", async () => {
    const { store, kv, claims } = fakeKv();
    store.set(sec.KEYS.state, JSON.stringify({ settings: {}, patients: [] }));
    store.set(sec.KEYS.audit, "[]");
    store.set(sec.KEYS.auth, "{}");
    const setup = await sec.setupFirstPin(kv, "246810");
    await sec.setPin(kv, setup.token, "asisten", "975310");
    const asisten = await sec.login(kv, "asisten", "975310", "10.5.0.1");
    const bidanKedua = await sec.login(kv, "bidan", "246810", "10.5.0.2");

    claims.length = 0;
    await sec.setPin(kv, setup.token, "bidan", "135790");
    // Tepat satu klaim atomik memuat ketiga kunci.
    expect(claims.length).toBe(1);
    expect(claims[0]!.map((w) => w.key).sort()).toEqual(
      [sec.KEYS.audit, sec.KEYS.auth, sec.KEYS.sessions].sort(),
    );
    // Sesi Bidan yang mengganti PIN tetap hidup dengan gen baru,
    // sesi Bidan lain dicabut, sesi Asisten tidak ikut mati.
    expect(await sec.roleForToken(kv, setup.token)).toBe("bidan");
    expect(await sec.roleForToken(kv, bidanKedua.token)).toBeNull();
    expect(await sec.roleForToken(kv, asisten.token)).toBe("asisten");
    const audit = JSON.parse(store.get(sec.KEYS.audit) || "[]");
    expect(audit.some((e: any) => e.action === "Atur PIN" && e.summary.includes("Bidan"))).toBe(true);
    // PIN baru berlaku, PIN lama tidak.
    expect((await sec.login(kv, "bidan", "135790", "10.5.0.3")).role).toBe("bidan");
    await expect(sec.login(kv, "bidan", "246810", "10.5.0.4")).rejects.toThrow();
  });

  test("klaim kalah sekali (audit berubah): coba ulang, gen naik tepat sekali, audit tidak dobel", async () => {
    const { store, kv, claims } = fakeKv();
    store.set(sec.KEYS.state, JSON.stringify({ settings: {}, patients: [] }));
    store.set(sec.KEYS.audit, "[]");
    store.set(sec.KEYS.auth, "{}");
    const setup = await sec.setupFirstPin(kv, "246810");
    const genBefore = JSON.parse(store.get(sec.KEYS.auth)!).gen.bidan;
    // Sisipkan audit pihak lain tepat sebelum klaim pertama dinilai.
    const origClaim = (kv as any).claimBatch;
    let sabotaged = false;
    (kv as any).claimBatch = async (writes: any[]) => {
      if (!sabotaged) {
        sabotaged = true;
        const audit = JSON.parse(store.get(sec.KEYS.audit) || "[]");
        store.set(sec.KEYS.audit, JSON.stringify([
          { id: "aud_pihak_lain", module: "Uji", action: "Sisipan", summary: "samaran" },
          ...audit,
        ]));
      }
      return origClaim(writes);
    };
    claims.length = 0;
    await sec.setPin(kv, setup.token, "bidan", "135790");
    expect(JSON.parse(store.get(sec.KEYS.auth)!).gen.bidan).toBe(genBefore + 1);
    const audit = JSON.parse(store.get(sec.KEYS.audit) || "[]");
    expect(audit.filter((e: any) => e.action === "Atur PIN").length).toBe(1);
    expect(audit.some((e: any) => e.id === "aud_pihak_lain")).toBe(true);
    expect(await sec.roleForToken(kv, setup.token)).toBe("bidan");
  });
});

describe("3 shiftClosings Asisten", () => {
  async function seeded() {
    const { store, kv } = fakeKv();
    const state: any = {
      settings: { practiceName: "TPMB Samaran", bidanName: "Bidan Samaran", satusehat: {} },
      patients: [{ id: "pat1", name: "Siti Samaran", noRM: "RM-1" }],
      invoices: [
        { id: "inv1", invoiceNo: "INV-1", patientId: "pat1", date: today, items: [{ name: "ANC", qty: 1, price: 600000 }], total: 600000, paidAmount: 600000, method: "Tunai", status: "lunas", locked: true, shiftId: "shift1" },
      ],
      shiftClosings: [
        { id: "shift1", date: today, time: "20:00", cashierName: "Bidan Samaran", txCount: 1, byMethod: { Tunai: 600000, QRIS: 0, Transfer: 0, Lainnya: 0 }, total: 600000, note: "" },
      ],
    };
    store.set(sec.KEYS.state, JSON.stringify(state));
    store.set(sec.KEYS.stateVersion, "0");
    store.set(sec.KEYS.bookings, "[]");
    store.set(sec.KEYS.audit, "[]");
    store.set(sec.KEYS.auth, "{}");
    const setup = await sec.setupFirstPin(kv, "246810");
    await sec.setPin(kv, setup.token, "asisten", "975310");
    const asisten = await sec.login(kv, "asisten", "975310", "10.5.1.1");
    const saveAsisten = async (mutate: (st: any) => void) => {
      const base = await sec.getAppState(kv, asisten.token);
      const st = JSON.parse(base.stateJson);
      mutate(st);
      st.auditLogs = [];
      st.bookings = [];
      return sec.saveAppState(kv, asisten.token, JSON.stringify(st), base.version, base.stateHash);
    };
    const stored = () => JSON.parse(store.get(sec.KEYS.state) || "{}");
    return { store, kv, asistenToken: asisten.token, saveAsisten, stored };
  }

  test("redaksi tidak diubah lolos dan nilai server dipertahankan; kosong lolos", async () => {
    const h = await seeded();
    await h.saveAsisten((st) => {
      expect(st.shiftClosings[0].total).toBeNull();
      st.patients.unshift({ id: "pat2", name: "Baru Samaran", noRM: "RM-2" });
    });
    expect(h.stored().shiftClosings[0].total).toBe(600000);
    await h.saveAsisten((st) => {
      st.shiftClosings = [];
      st.patients.unshift({ id: "pat3", name: "Lagi Samaran", noRM: "RM-3" });
    });
    expect(h.stored().shiftClosings[0].total).toBe(600000);
  });

  test("modifikasi total / tambah tutup kasir oleh Asisten ditolak", async () => {
    const h = await seeded();
    await expect(h.saveAsisten((st) => { st.shiftClosings[0].total = 999999; }))
      .rejects.toThrow("Tutup Kasir hanya untuk Bidan Pemilik");
    expect(h.stored().shiftClosings[0].total).toBe(600000);
    await expect(h.saveAsisten((st) => {
      st.shiftClosings.unshift({
        id: "shift-jahat", date: today, time: "21:00", cashierName: "Asisten",
        txCount: 0, byMethod: { Tunai: 0, QRIS: 0, Transfer: 0, Lainnya: 0 }, total: 0, note: "",
      });
    })).rejects.toThrow("Tutup Kasir hanya untuk Bidan Pemilik");
    expect(h.stored().shiftClosings.length).toBe(1);
    await expect(h.saveAsisten((st) => { st.shiftClosings[0].note = "diubah"; }))
      .rejects.toThrow("Tutup Kasir hanya untuk Bidan Pemilik");
  });
});

function satusehatHarness() {
  const h = fakeKv();
  const { store, kv } = h;
  const state: any = {
    settings: { practiceName: "TPMB Samaran", bidanName: "Bidan Samaran", sipb: "SIPB-SAMARAN" },
    patients: [
      { id: "ibuA", name: "Siti Samaran", noRM: "RM-1", nik: "3200000000000001", dob: "2000-01-01", sex: "P" },
    ],
    visits: [{
      id: "visA", patientId: "ibuA", date: "2026-11-20", time: "09:00",
      subjective: "Kontrol", objective: "Baik", assessment: "", plan: "",
      isExternalRx: false, rxItems: [], ttv: {},
      icd10: [{ code: "Z34.9", name: "Pengawasan kehamilan normal, tidak spesifik", primary: true }],
    }],
  };
  store.set(sec.KEYS.state, JSON.stringify(state));
  store.set(sec.KEYS.bookings, "[]");
  store.set(sec.KEYS.audit, "[]");
  store.set(sec.KEYS.auth, "{}");
  return (async () => {
    const setup = await sec.setupFirstPin(kv, "246810");
    const token = setup.token;
    ss.clearSatusehatTokenCache();
    await ss.saveSatusehatConfig(kv, token, {
      environment: "sandbox", organizationId: "org-samaran", clientId: "client-samaran",
      practitionerIhs: "ihs-bidan-samaran", locationId: "loc-samaran",
    });
    await sec.setSatusehatSecret(kv, token, "secret-samaran-9876");
    const editState = (fn: (s: any) => void) => {
      const current = JSON.parse(store.get(sec.KEYS.state)!);
      fn(current);
      store.set(sec.KEYS.state, JSON.stringify(current));
    };
    return { ...h, token, editState };
  })();
}

describe("4 witaToUtc tanggal/waktu rusak", () => {
  test("tidak RangeError; kosong untuk tanggal/waktu tidak valid; sah tetap persis", () => {
    expect(ss.witaToUtc("2026-11-20", "09:00")).toBe("2026-11-20T01:00:00+00:00");
    expect(ss.witaToUtc("2026-11-20", "")).toBe("2026-11-19T16:00:00+00:00");
    for (const [date, time] of [
      ["", "09:00"], ["2026-02-31", "09:00"], ["2026-13-01", "09:00"],
      ["bukan-tanggal", "09:00"], ["2026-11-20", "25:99"], ["2026-11-20", "jam"],
    ] as const) {
      expect(() => ss.witaToUtc(date, time)).not.toThrow();
      expect(ss.witaToUtc(date, time)).toBe("");
    }
  });

  test("preview + status (fingerprint) rekam tanggal rusak tidak crash", async () => {
    const h = await satusehatHarness();
    await ss.queueSatusehat(h.kv, h.token, "soap:visA");
    // Tandai pernah terkirim supaya status menghitung fingerprint.
    const entries = JSON.parse(h.store.get(sec.KEYS.satusehatQueue) || "[]");
    entries[0].envs.sandbox.state = "sent";
    entries[0].envs.sandbox.sentFingerprint = "sidik-lama-samaran";
    h.store.set(sec.KEYS.satusehatQueue, JSON.stringify(entries));
    h.editState((s) => { s.visits[0].date = "2026-02-31"; s.visits[0].time = "25:99"; });
    const status = await ss.getSatusehatStatus(h.kv, h.token);
    const item = status.items.find((x) => x.key === "soap:visA")!;
    expect(item.issues.join("; ")).toContain("Tanggal kunjungan belum valid");
    const preview = await ss.previewSatusehat(h.kv, h.token, "soap:visA");
    expect(preview.payloadJson).toContain("Encounter");
  });
});

describe("5 TOCTOU mutasi SATUSEHAT terikat KEYS.auth", () => {
  test("saveSatusehatConfig: PIN berganti di tengah = konfigurasi tidak tertimpa", async () => {
    const h = await satusehatHarness();
    const before = h.store.get(sec.KEYS.satusehatConfig);
    h.arm(sec.KEYS.satusehatConfig, 1, h.bumpAuthGen);
    await expect(ss.saveSatusehatConfig(h.kv, h.token, {
      environment: "production", organizationId: "org-jahat", clientId: "client-jahat",
      practitionerIhs: "ihs-jahat", locationId: "loc-jahat",
    })).rejects.toThrow();
    expect(h.store.get(sec.KEYS.satusehatConfig)).toBe(before);
  });

  test("saveSatusehatPreparation: PIN berganti di tengah = antrean tidak berubah", async () => {
    const h = await satusehatHarness();
    const before = h.store.get(sec.KEYS.satusehatQueue) ?? "";
    h.arm(sec.KEYS.satusehatQueue, 2, h.bumpAuthGen);
    await expect(ss.saveSatusehatPreparation(h.kv, h.token, "soap:visA", "10:30", [
      { code: "Z34.9", name: "Pengawasan kehamilan normal, tidak spesifik", primary: true },
    ])).rejects.toThrow();
    expect(h.store.get(sec.KEYS.satusehatQueue) ?? "").toBe(before);
  });

  test("queueSatusehat: PIN berganti di tengah = tidak masuk antrean", async () => {
    const h = await satusehatHarness();
    const before = h.store.get(sec.KEYS.satusehatQueue) ?? "";
    h.arm(sec.KEYS.satusehatQueue, 2, h.bumpAuthGen);
    await expect(ss.queueSatusehat(h.kv, h.token, "soap:visA")).rejects.toThrow();
    expect(h.store.get(sec.KEYS.satusehatQueue) ?? "").toBe(before);
  });

  test("unqueueSatusehat: PIN berganti di tengah = tetap di antrean", async () => {
    const h = await satusehatHarness();
    await ss.queueSatusehat(h.kv, h.token, "soap:visA");
    const before = h.store.get(sec.KEYS.satusehatQueue) ?? "";
    h.arm(sec.KEYS.satusehatQueue, 2, h.bumpAuthGen);
    await expect(ss.unqueueSatusehat(h.kv, h.token, "soap:visA")).rejects.toThrow();
    expect(h.store.get(sec.KEYS.satusehatQueue) ?? "").toBe(before);
  });
});
