// Regresi audit Cloudflare tahap 1+2 (21 Des 2026 malam, lokal).
// (1) batas laju tidak clear semua, (4) antrean maks 5 + timeout,
// (5) klaim atomik anti dobel Encounter, (8) preview URL mati,
// (2) enkripsi secret SATUSEHAT kunci samaran. Data samaran saja.
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import worker, { __rateLimitedForTest } from "../src/worker";
import * as sec from "../src/security";
import * as ss from "../src/satusehat";

const KEY = "kunci-enkripsi-samaran-uji-0123456789";
function fakeKv(secretKey?: string) {
  const store = new Map<string, string>();
  return {
    store,
    kv: {
      secretKey,
      async read(k: string) { return store.get(k) ?? ""; },
      async write(k: string, v: string) { store.set(k, v); },
      async writeIfUnchanged(k: string, expected: string, v: string) {
        if ((store.get(k) ?? "") !== expected) return false;
        store.set(k, v);
        return true;
      },
    } as sec.Kv,
  };
}

describe("cloudflare tahap 1+2", () => {
  test("1 batas laju: banjir banyak kunci tidak mereset hitungan lama", () => {
    const victim = "uji:korban";
    for (let i = 0; i < 5; i++) __rateLimitedForTest(victim, 5, 600_000);
    expect(__rateLimitedForTest(victim, 5, 600_000)).toBe(true);
    for (let i = 0; i < 6000; i++) __rateLimitedForTest(`uji:banjir:${i}`, 5, 600_000);
    // Dulu clear() membuat korban bebas lagi; sekarang tetap terbatas.
    expect(__rateLimitedForTest(victim, 5, 600_000)).toBe(true);
    // Banjir satu kunci: array dibatasi, tetap terbatas, tidak meledak.
    for (let i = 0; i < 10000; i++) __rateLimitedForTest("uji:satu-ip", 3, 600_000);
    expect(__rateLimitedForTest("uji:satu-ip", 3, 600_000)).toBe(true);
  });

  test("8 preview URL mati di wrangler + deploy.py", () => {
    expect(readFileSync("wrangler.toml", "utf8")).toContain("preview_urls = false");
    expect(readFileSync("deploy.py", "utf8")).toContain("previews_enabled:false");
  });

  test("2 enkripsi secret: simpan terenkripsi, baca utuh, kunci salah galat jelas", async () => {
    const { store, kv } = fakeKv(KEY);
    store.set(sec.KEYS.state, JSON.stringify({ settings: {}, patients: [] }));
    const setup = await sec.setupFirstPin(kv, "246810");
    await sec.setSatusehatSecret(kv, setup.token, "secret-samaran-9876");
    const stored = store.get(sec.KEYS.secret) ?? "";
    expect(stored.startsWith("enc:v1:")).toBe(true);
    expect(stored).not.toContain("secret-samaran");
    expect(await sec.readSatusehatSecret(kv)).toBe("secret-samaran-9876");
    const wrong = fakeKv("kunci-salah-samaran-0123456789abcdef");
    wrong.store.set(sec.KEYS.secret, stored);
    await expect(sec.readSatusehatSecret(wrong.kv)).rejects.toThrow("tidak cocok");
  });

  test("2 tanpa kunci: simpan secret ditolak, plaintext lama dimigrasi saat kunci ada", async () => {
    const noKey = fakeKv(undefined);
    noKey.store.set(sec.KEYS.state, JSON.stringify({ settings: {}, patients: [] }));
    const setup = await sec.setupFirstPin(noKey.kv, "246810");
    await expect(sec.setSatusehatSecret(noKey.kv, setup.token, "secret-samaran"))
      .rejects.toThrow("belum bisa disimpan");
    expect(noKey.store.get(sec.KEYS.secret) ?? "").toBe("");
    // Plaintext lama + kunci tersedia -> terbaca dan tersimpan ulang terenkripsi.
    const legacy = fakeKv(KEY);
    legacy.store.set(sec.KEYS.secret, "secret-lama-samaran");
    expect(await sec.readSatusehatSecret(legacy.kv)).toBe("secret-lama-samaran");
    expect((legacy.store.get(sec.KEYS.secret) ?? "").startsWith("enc:v1:")).toBe(true);
  });

  test("4+5 antrean maks 5, timeout fetch, klaim atomik satu Encounter", async () => {
    // State samaran: 7 kunjungan SOAP lengkap ICD, antre semua.
    const visits = Array.from({ length: 7 }, (_, i) => ({
      id: `vis${i}`, patientId: "ibuA", date: "2026-11-20", time: "09:00",
      subjective: "Kontrol", objective: "Baik", assessment: "", plan: "",
      isExternalRx: false, rxItems: [], ttv: {},
      icd10: [{ code: "Z34.9", name: "Pengawasan kehamilan normal, tidak spesifik", primary: true }],
    }));
    const { store, kv } = fakeKv(KEY);
    store.set(sec.KEYS.state, JSON.stringify({
      settings: { practiceName: "TPMB Samaran", bidanName: "Bidan Samaran", sipb: "SIPB-SAMARAN" },
      patients: [{ id: "ibuA", name: "Siti Samaran", noRM: "RM-1", nik: "3200000000000001", dob: "2000-01-01", sex: "P" }],
      visits,
    }));
    store.set(sec.KEYS.bookings, "[]");
    store.set(sec.KEYS.audit, "[]");
    store.set(sec.KEYS.auth, "{}");
    const setup = await sec.setupFirstPin(kv, "246810");
    const token = setup.token;
    await ss.saveSatusehatConfig(kv, token, {
      environment: "sandbox", organizationId: "org-samaran", clientId: "client-samaran",
      practitionerIhs: "ihs-samaran", locationId: "loc-samaran",
    });
    await sec.setSatusehatSecret(kv, token, "secret-samaran-9876");
    for (let i = 0; i < 7; i++) await ss.queueSatusehat(kv, token, `soap:vis${i}`);

    let encounterPosts = 0;
    const fakeFetch = async (url: string, init?: any) => {
      const u = String(url);
      const json = (body: any, status = 200) => new Response(JSON.stringify(body), { status });
      if (u.includes("/accesstoken")) return json({ access_token: "tok-samaran", expires_in: 3600 });
      if (u.includes("/Patient?")) return json({ entry: [{ resource: {
        id: "ihs-pasien",
        identifier: [{ system: "https://fhir.kemkes.go.id/id/nik", value: "3200000000000001" }],
        name: [{ text: "Siti Samaran" }],
      } }] });
      if (u.endsWith("/Encounter") && init?.method === "POST") {
        encounterPosts++;
        await new Promise((r) => setTimeout(r, 30));
        return json({ id: `enc-${encounterPosts}` }, 201);
      }
      if (init?.method === "PUT") return json({ id: "enc" });
      return json({ id: `res-${Math.random().toString(36).slice(2, 8)}` }, 201);
    };
    // Dua kirim bersamaan kunci sama: tepat satu jalan, satu ditolak klaim.
    const both = await Promise.allSettled([
      ss.sendSatusehat(kv, token, "soap:vis0", fakeFetch as never),
      ss.sendSatusehat(kv, token, "soap:vis0", fakeFetch as never),
    ]);
    expect(both.filter((x) => x.status === "fulfilled").length).toBe(1);
    expect(encounterPosts).toBe(1);
    // Antrean: sisa 6, sekali kirim maks 5.
    const queue = await ss.sendSatusehatQueue(kv, token, fakeFetch as never);
    expect(queue.attempted).toBe(5);
    expect(queue.sent).toBe(5);
    // Timeout: fetch menggantung sampai abort.
    ss.__setFetchTimeoutForTest(50);
    try {
      const hangFetch = (_url: string, init?: any) => new Promise<Response>((_res, rej) => {
        init?.signal?.addEventListener("abort", () => rej(new Error("aborted")));
      });
      ss.clearSatusehatTokenCache();
      const timed = await ss.sendSatusehat(kv, token, "soap:vis6", hangFetch as never);
      expect(timed.item.status).toBe("failed");
      expect(timed.item.lastError).toContain("15 detik");
    } finally {
      ss.__setFetchTimeoutForTest(15_000);
    }
  }, 60_000);
});

describe("cloudflare tahap 3 batch atomik", () => {
  test("simpan: isi+versi satu claimBatch, konflik tidak mengubah apa pun", async () => {
    const { store, kv } = fakeKv(KEY);
    const calls: string[] = [];
    (kv as any).claimBatch = async (writes: any[]) => {
      calls.push("claimBatch");
      if (writes.some((w) => (store.get(w.key) ?? "") !== w.expected)) return false;
      for (const w of writes) store.set(w.key, w.value);
      return true;
    };
    store.set(sec.KEYS.state, JSON.stringify({ settings: { practiceName: "TPMB Samaran" }, patients: [] }));
    store.set(sec.KEYS.stateVersion, "0");
    store.set(sec.KEYS.bookings, "[]");
    store.set(sec.KEYS.audit, "[]");
    store.set(sec.KEYS.auth, "{}");
    const setup = await sec.setupFirstPin(kv, "246810");
    calls.length = 0; // setupFirstPin kini atomik claimAll; hitung batch simpan saja
    const next = JSON.stringify({ settings: { practiceName: "TPMB Samaran Baru" }, patients: [] });
    const saved = await sec.saveAppState(kv, setup.token, next, 0);
    expect(saved.version).toBe(1);
    expect(calls).toEqual(["claimBatch"]);
    expect(store.get(sec.KEYS.stateVersion)).toBe("1");
    expect(store.get(sec.KEYS.state)).toContain("Baru");
    // Versi basi: konflik, isi dan versi utuh.
    await expect(sec.saveAppState(kv, setup.token, next, 0)).rejects.toThrow("KONFLIK_VERSI");
    expect(store.get(sec.KEYS.stateVersion)).toBe("1");
  });

  test("reset: semua kunci satu claimBatch bersyarat", async () => {
    const { store, kv } = fakeKv(KEY);
    const batches: { key: string; expected: string; value: string }[][] = [];
    (kv as any).claimBatch = async (writes: { key: string; expected: string; value: string }[]) => {
      batches.push(writes);
      if (writes.some((w) => (store.get(w.key) ?? "") !== w.expected)) return false;
      for (const w of writes) store.set(w.key, w.value);
      return true;
    };
    store.set(sec.KEYS.state, JSON.stringify({ settings: {}, patients: [] }));
    store.set(sec.KEYS.stateVersion, "3");
    store.set(sec.KEYS.bookings, "[]");
    store.set(sec.KEYS.audit, "[]");
    store.set(sec.KEYS.auth, "{}");
    const setup = await sec.setupFirstPin(kv, "246810");
    batches.length = 0; // setupFirstPin kini atomik claimAll; hitung batch reset saja
    const res = await sec.resetData(kv, setup.token);
    expect(res.version).toBe(4);
    expect(batches.length).toBe(1);
    expect(batches[0]!.map((w) => w.key)).toContain(sec.KEYS.audit);
    expect(batches[0]!.map((w) => w.key)).toContain(sec.KEYS.sessions);
    expect(store.get(sec.KEYS.state)).toBe("");
    expect(store.get(sec.KEYS.stateVersion)).toBe("4");
  });
});
