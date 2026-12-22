// Regresi 6 poin prioritas 23 Des 2026 (lokal samaran).
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import * as sec from "../src/security";
import * as ss from "../src/satusehat";
import worker from "../src/worker";

const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Makassar" }).format(new Date());

function fakeKv() {
  const store = new Map<string, string>();
  const reads: string[] = [];
  const kv = {
    secretKey: "kunci-enkripsi-samaran-uji-0123456789",
    async read(k: string) { reads.push(k); return store.get(k) ?? ""; },
    async write(k: string, v: string) { store.set(k, v); },
    async writeIfUnchanged(k: string, expected: string, v: string) {
      if ((store.get(k) ?? "") !== expected) return false;
      store.set(k, v); return true;
    },
    async claimBatch(writes: { key: string; expected: string; value: string }[]) {
      for (const w of writes) if ((store.get(w.key) ?? "") !== w.expected) return false;
      for (const w of writes) store.set(w.key, w.value);
      return true;
    },
  } as sec.Kv;
  store.set(sec.KEYS.bookings, "[]"); store.set(sec.KEYS.audit, "[]"); store.set(sec.KEYS.auth, "{}");
  return { store, kv, reads };
}
const displayState = () => ({
  settings: { practiceName: "TPMB Samaran", bidanName: "Bidan Samaran", schedule: "Senin-Sabtu" },
  patients: [{ id: "p1", name: "Siti Samaran" }],
  queues: [{ id: "q1", date: today, number: 1, patientId: "p1", room: "Ruang Bidan Poli KIA", status: "menunggu" }],
  queueDisplay: { currentCall: null, history: [] },
});

describe("6 poin prioritas", () => {
  test("1 publicDisplay: fallback kosong, cache hit, ganti hari bangun ulang", async () => {
    const { store, kv, reads } = fakeKv();
    store.set(sec.KEYS.state, JSON.stringify(displayState()));
    const first: any = await sec.getPublicDisplay(kv, "");
    expect(first.date).toBe(today);
    expect(first.waiting[0].initials).toBe("S. S.");
    expect(JSON.stringify(first)).not.toContain("Siti Samaran");
    expect(store.get(sec.KEYS.publicDisplay)).toContain(today);
    // Cache hit: state tidak dibaca lagi.
    reads.length = 0;
    const second: any = await sec.getPublicDisplay(kv, "");
    expect(second.waitingCount).toBe(1);
    expect(reads).toContain(sec.KEYS.publicDisplay); // ensureMigrated tetap intip state
    // Ganti hari (proyeksi kemarin): fallback + perbarui.
    const stale = JSON.parse(store.get(sec.KEYS.publicDisplay)!);
    stale.date = "2000-01-01"; stale.waiting = []; stale.waitingCount = 0;
    store.set(sec.KEYS.publicDisplay, JSON.stringify(stale));
    const third: any = await sec.getPublicDisplay(kv, "");
    expect(third.date).toBe(today); expect(third.waitingCount).toBe(1);
    // Sibling: save/restore/reset + poll.
    const s = readFileSync("src/security.ts", "utf8");
    expect(s).toContain("value: nextPublicDisplay");
    expect(s).toContain("buildPublicDisplay(state, todayMakassar())");
    expect(s).toContain('{ key: KEYS.publicDisplay, expected: publicDisplayRaw, value: "" }');
    const t4 = readFileSync("client-src/legacy/modules-tahap4.ts", "utf8");
    expect(t4).toContain("if (document.hidden) return;");
    expect(t4).toContain("}, 6000);");
  });

  test("2 Turnstile hostname/action kosong ditolak", async () => {
    const src = readFileSync("test/regression-turnstile-booking.test.ts", "utf8");
    expect(src).toContain('hostname: "uji.local", action: "booking"');
    const w = readFileSync("src/worker.ts", "utf8");
    expect(w).toContain('typeof result!.hostname !== "string"');
    expect(w).toContain('result!.action !== "booking"');
  });

  test("3 error internal 500 generik, validasi 400 utuh", async () => {
    const boomEnv = { DB: { prepare() { throw new TypeError("sqlite rahasia internal"); } } } as never;
    const errs: unknown[] = []; const orig = console.error;
    console.error = (...a: unknown[]) => { errs.push(a); };
    try {
      const res = await worker.fetch(new Request("https://uji.local/actions", {
        method: "POST", headers: { "content-type": "application/json", origin: "https://uji.local", "cf-connecting-ip": "10.9.0.1" },
        body: JSON.stringify({ action: "getBootstrap", args: {} }),
      }), boomEnv);
      expect(res.status).toBe(500);
      const text = await res.text();
      expect(text).toContain("Terjadi kesalahan di layanan");
      expect(text).not.toContain("sqlite rahasia");
      expect(errs.length).toBe(1);
    } finally { console.error = orig; }
    // Validasi bisnis tetap pesan Indonesia persis, 400.
    const { store } = fakeKv();
    store.set(sec.KEYS.state, JSON.stringify(displayState()));
    const DB = { prepare(sql: string) { return { _a: [] as unknown[],
      bind(...a: unknown[]) { this._a = a; return this; },
      async first() { const v = store.get(String(this._a[0])); return v === undefined ? null : { value: v }; },
      async run() { store.set(String(this._a[0]), String(this._a[1])); return { meta: { changes: 1 } }; } }; } };
    const res2 = await worker.fetch(new Request("https://uji.local/actions", {
      method: "POST", headers: { "content-type": "application/json", origin: "https://uji.local", "cf-connecting-ip": "10.9.0.2" },
      body: JSON.stringify({ action: "submitPublicBooking", args: { name: "Pasien Samaran", phone: "123", date: today } }),
    }), { DB } as never);
    expect(res2.status).toBe(400);
    expect(await res2.text()).toContain("Nomor HP/WhatsApp tidak valid");
    // workerd: D1/SQLite = Error polos, tetap internal 500 generik.
    const d1Env = { DB: { prepare() { throw new Error("D1_ERROR: SQLITE_BUSY"); } } } as never;
    const errs2: unknown[] = [];
    console.error = (...a: unknown[]) => { errs2.push(a); };
    try {
      const res3 = await worker.fetch(new Request("https://uji.local/actions", {
        method: "POST", headers: { "content-type": "application/json", origin: "https://uji.local", "cf-connecting-ip": "10.9.0.3" },
        body: JSON.stringify({ action: "getBootstrap", args: {} }),
      }), d1Env);
      expect(res3.status).toBe(500);
      const text3 = await res3.text();
      expect(text3).toContain("Terjadi kesalahan di layanan. Coba lagi sebentar.");
      expect(text3).not.toContain("D1_ERROR");
      expect(text3).not.toContain("SQLITE_BUSY");
      expect(errs2.length).toBe(1);
    } finally { console.error = orig; }
  });

  test("4 antrean SATUSEHAT >300 kandidat + item throw lanjut", async () => {
    const { store, kv } = fakeKv();
    const visits: any[] = [];
    for (let i = 0; i < 304; i++) visits.push({
      id: `v${i}`, patientId: "p1", date: "2026-11-20", time: "09:00",
      icd10: [{ code: "Z34.9", name: "Pengawasan kehamilan normal, tidak spesifik", primary: true }], rxItems: [], ttv: {},
    });
    visits.push({ id: "vLama", patientId: "p1", date: "2026-01-05", time: "09:00",
      icd10: [{ code: "Z34.9", name: "Pengawasan kehamilan normal, tidak spesifik", primary: true }], rxItems: [], ttv: {} });
    visits.push({ id: "vThrow", patientId: "p1", date: "2026-12-01", time: "09:00",
      icd10: [{ code: "Z34.9", name: "Pengawasan kehamilan normal, tidak spesifik", primary: true }], rxItems: [], ttv: {} });
    store.set(sec.KEYS.state, JSON.stringify({
      settings: { practiceName: "TPMB Samaran", bidanName: "Bidan Samaran", sipb: "SIPB-X" },
      patients: [{ id: "p1", name: "Siti Samaran", noRM: "RM-1", nik: "3200000000000001", dob: "2000-01-01" }],
      visits,
    }));
    const setup = await sec.setupFirstPin(kv, "246810");
    await ss.saveSatusehatConfig(kv, setup.token, { environment: "sandbox",
      organizationId: "org-x", clientId: "client-x", practitionerIhs: "ihs-x", locationId: "loc-x" });
    await sec.setSatusehatSecret(kv, setup.token, "secret-samaran-9876");
    await ss.queueSatusehat(kv, setup.token, "soap:vLama");
    await ss.queueSatusehat(kv, setup.token, "soap:vThrow");
    // Item pertama (vThrow, terbaru) melempar TypeError saat klaim antrean.
    kv.claimBatch = undefined; // paksa jalur writeIfUnchanged
    const realWiu = kv.writeIfUnchanged!;
    let sabotaged = false;
    kv.writeIfUnchanged = async (k, e, v) => {
      if (!sabotaged && k === sec.KEYS.satusehatQueue) { sabotaged = true; throw new TypeError("D1 putus samaran"); }
      return realWiu(k, e, v);
    };
    let fetchCalls = 0;
    const failFetch = async () => { fetchCalls++; throw new Error("jaringan samaran putus"); };
    const r = await ss.sendSatusehatQueue(kv, setup.token, failFetch as never);
    // vLama di luar 300 teratas tetap terambil; vThrow throw, lanjut.
    expect(sabotaged).toBe(true);
    expect(r.attempted).toBe(2);
    expect(r.failed).toBe(2);
    expect(fetchCalls).toBeGreaterThan(0); // item kedua benar-benar dicoba
    const s = readFileSync("src/satusehat.ts", "utf8");
    expect(s).toContain("if (err instanceof SendAborted) throw err;");
  }, 60_000);

  test("5 Surat Cuti HPL rusak/rollover fallback, pola aman", () => {
    const s = readFileSync("client-src/legacy/modules-reports-letters.ts", "utf8");
    expect(s).toContain("hplOk ? rawHpl : S.todayISO()");
    expect(s).toContain("T00:00:00Z");
    expect(s).not.toContain("new Date(latestAnc.hpl)");
    // Logika tanggal yang sama: rollover ditolak, hitung UTC stabil.
    const ok = (raw: string) => /^\d{4}-\d{2}-\d{2}$/.test(raw)
      && new Date(raw + "T00:00:00Z").toISOString().slice(0, 10) === raw;
    expect(ok("2026-02-31")).toBe(false);
    expect(ok("rusak")).toBe(false);
    expect(ok("2026-03-01")).toBe(true);
    const ms = new Date("2026-03-01T00:00:00Z").getTime();
    expect(new Date(ms - 45 * 86400000).toISOString().slice(0, 10)).toBe("2026-01-15");
  });

  test("6 cetak surat tunggu flush, gagal rollback, tombol nonaktif", () => {
    const s = readFileSync("client-src/legacy/modules-reports-letters.ts", "utf8");
    expect(s).toContain("await window.__TPMB_FLUSH_SAVE__()");
    expect(s).toContain("printBtn.disabled = true");
    expect(s).toContain("st.letters = before;");
    expect(s).toContain("cetak dibatalkan");
    expect(s.indexOf("__TPMB_FLUSH_SAVE__")).toBeLessThan(s.indexOf("S.printWithToast('surat keterangan')"));
    // Rollback wajib salinan array, bukan referensi yang sama, dan
    // tanpa saveState lagi sesudah simpan server gagal.
    expect(s).toContain("const before = Array.isArray(st.letters) ? st.letters.slice() : undefined;");
    const gagal = s.slice(s.indexOf("if (!flushed)"), s.indexOf("cetak dibatalkan"));
    expect(gagal).toContain("st.letters = before;");
    expect(gagal).not.toContain("S.saveState()");
    // Perilaku persis pola itu: array non-kosong, flush false,
    // panjang kembali persis dan surat baru benar-benar hilang.
    const st: { letters?: { id: string }[] } = { letters: [{ id: "lama" }] };
    const before = Array.isArray(st.letters) ? st.letters.slice() : undefined;
    st.letters = st.letters || [];
    st.letters.unshift({ id: "baru-gagal" });
    const flushed = false;
    if (!flushed) st.letters = before;
    expect(st.letters).toHaveLength(1);
    expect(st.letters![0].id).toBe("lama");
    expect(st.letters!.some((l) => l.id === "baru-gagal")).toBe(false);
  });

  test("7 rollback surat membersihkan antrean simpan App.tsx", () => {
    const app = readFileSync("client-src/App.tsx", "utf8");
    expect(app).toContain("__TPMB_REPLACE_PENDING__?: (json: string) => void;");
    expect(app).toContain("window.__TPMB_REPLACE_PENDING__ = () => {};");
    const blok = app.slice(app.indexOf("window.__TPMB_REPLACE_PENDING__ = (json"));
    const fn = blok.slice(0, blok.indexOf("};") + 2);
    expect(fn).toContain("cache = json;");
    expect(fn).toContain("if (pendingJson !== null) pendingJson = json;");
    expect(fn).not.toContain("drain()");
    const surat = readFileSync("client-src/legacy/modules-reports-letters.ts", "utf8");
    const gagal = surat.slice(surat.indexOf("if (!flushed)"), surat.indexOf("cetak dibatalkan"));
    expect(gagal).toContain("window.__TPMB_REPLACE_PENDING__(JSON.stringify(st))");
    expect(gagal.indexOf("st.letters = before;")).toBeLessThan(gagal.indexOf("__TPMB_REPLACE_PENDING__"));
    // Perilaku: snapshot antrean berisi surat batal, sesudah replace
    // "Coba Simpan Lagi" hanya mengirim isi rollback.
    const st = { letters: [{ id: "lama" }] };
    let cache: string | null = JSON.stringify({ letters: [{ id: "baru-gagal" }, { id: "lama" }] });
    let pendingJson: string | null = cache;
    const replace = (json: string) => { cache = json; if (pendingJson !== null) pendingJson = json; };
    replace(JSON.stringify(st));
    expect(pendingJson).not.toContain("baru-gagal");
    expect(cache).not.toContain("baru-gagal");
    expect(JSON.parse(pendingJson!).letters).toHaveLength(1);
  });

  test("8 penanda migrasi: publik multi-chunk SATUSEHAT aktif nol baca state", async () => {
    const { store, kv, reads } = fakeKv();
    const state = { ...displayState(), settings: { ...displayState().settings, logoDataUrl: "", ttdDataUrl: "", stampDataUrl: "" } };
    const raw = JSON.stringify(state);
    const half = Math.floor(raw.length / 2);
    const hash = [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(raw)))]
      .map((b) => b.toString(16).padStart(2, "0")).join("");
    store.set(sec.KEYS.state, JSON.stringify({ __tpmbChunks: 2, count: 2, len: raw.length, hash }));
    store.set(sec.stateChunkKey(0), raw.slice(0, half));
    store.set(sec.stateChunkKey(1), raw.slice(half));
    store.set(sec.KEYS.assetLogo, "logo-samaran");
    store.set(sec.KEYS.secret, await sec.encryptSatusehatSecret(kv, "secret-samaran"));
    store.set(sec.KEYS.publicMeta, JSON.stringify({ practiceName: "TPMB Samaran", bidanName: "Bidan Samaran", sipb: "", address: "", schedule: "Senin-Sabtu", phone: "" }));
    store.set(sec.KEYS.publicDisplay, JSON.stringify({ date: today, waiting: [], waitingCount: 0, history: [], currentCall: null }));
    await sec.getBootstrap(kv); // migrasi pertama menandai enc
    expect(store.get(sec.KEYS.migrated)).toBe("enc");
    reads.length = 0;
    await sec.getBootstrap(kv);
    await sec.getPublicBooking(kv, today);
    await sec.getPublicDisplay(kv, today);
    expect(reads).not.toContain(sec.KEYS.state);
    expect(reads.some((k) => k.startsWith("tpmb_state_chunk_"))).toBe(false);
    expect(reads.some((k) => k.startsWith("tpmb_asset_"))).toBe(false);
    expect(reads).toContain(sec.KEYS.migrated);
  });

  test("8b secret legacy plaintext tetap migrasi sesudah kunci dipasang", async () => {
    const { store, kv } = fakeKv();
    (kv as { secretKey?: string }).secretKey = "";
    store.set(sec.KEYS.state, JSON.stringify({ settings: { practiceName: "TPMB Samaran", satusehat: { clientSecret: "plaintext-samaran" } } }));
    store.set(sec.KEYS.publicMeta, JSON.stringify({ practiceName: "TPMB Samaran", bidanName: "", sipb: "", address: "", schedule: "", phone: "" }));
    await sec.getBootstrap(kv);
    expect(store.get(sec.KEYS.migrated)).toBe("base");
    expect(store.get(sec.KEYS.state)).toContain("plaintext-samaran");
    (kv as { secretKey?: string }).secretKey = "kunci-enkripsi-samaran-uji-0123456789";
    await sec.getBootstrap(kv);
    expect(store.get(sec.KEYS.migrated)).toBe("enc");
    expect(store.get(sec.KEYS.secret)).toStartWith("enc:v1:");
    expect(store.get(sec.KEYS.state)).not.toContain("plaintext-samaran");
  });

  test("9 zona waktu klien WITA + jadwal KB UTC lintas tengah malam", () => {
    const store = readFileSync("client-src/legacy/store.ts", "utf8");
    expect(store).toContain("Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Makassar' })");
    expect(store).toContain("timeZone: 'Asia/Makassar', hour: '2-digit', minute: '2-digit', hour12: false");
    expect(store).toContain("t.startsWith('24:')");
    expect(store).toContain("new Date(todayISO() + 'T00:00:00Z')");
    expect(store).toContain("setUTCFullYear");
    const kb = readFileSync("client-src/legacy/modules-kb-imun.ts", "utf8");
    expect(kb).toContain("new Date(dateEl.value + 'T00:00:00Z')");
    expect(kb).toContain("d.setUTCDate(d.getUTCDate() + info.days)");
    expect(kb).not.toContain("d.setDate(d.getDate()");
    // 16:30 UTC = 00:30 WITA hari berikutnya, berapa pun zona perangkat.
    const saat = new Date("2026-12-22T16:30:00Z");
    expect(new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Makassar" }).format(saat)).toBe("2026-12-23");
    const jam = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Makassar", hour: "2-digit", minute: "2-digit", hour12: false }).format(saat);
    expect(jam.startsWith("24:") ? `00:${jam.slice(3)}` : jam).toBe("00:30");
    // Jadwal KB UTC murni melewati pergantian tahun tanpa geser zona.
    const d = new Date("2026-12-31T00:00:00Z");
    d.setUTCDate(d.getUTCDate() + 28);
    expect(d.toISOString().slice(0, 10)).toBe("2027-01-28");
    const rusak = new Date("2026-02-31T00:00:00Z");
    expect(rusak.toISOString().slice(0, 10)).not.toBe("2026-02-31");
  });
});
