// Regresi audit ulang 22 Des 2026 nomor 1-4 (lokal samaran).
// Jalankan: bun test test/regression-auditulang-1-4.test.ts
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import * as sec from "../src/security";

const KEY = "kunci-enkripsi-samaran-uji-0123456789";

function fakeKv(secretKey: string | undefined = KEY) {
  const store = new Map<string, string>();
  const kv = {
    secretKey,
    async read(k: string) { return store.get(k) ?? ""; },
    async write(k: string, v: string) { store.set(k, v); },
    async writeIfUnchanged(k: string, expected: string, v: string) {
      if ((store.get(k) ?? "") !== expected) return false;
      store.set(k, v);
      return true;
    },
    async claimBatch(writes: { key: string; expected: string; value: string }[]) {
      for (const w of writes) if ((store.get(w.key) ?? "") !== w.expected) return false;
      for (const w of writes) store.set(w.key, w.value);
      return true;
    },
  } as sec.Kv;
  store.set(sec.KEYS.state, JSON.stringify({ settings: {}, patients: [] }));
  store.set(sec.KEYS.audit, "[]");
  store.set(sec.KEYS.auth, "{}");
  return { store, kv };
}

describe("audit ulang 1-4", () => {
  test("1 recoverPin: klaim gagal kode tidak hangus; klaim berhasil atomik sesi+audit", async () => {
    const { store, kv } = fakeKv();
    const setup = await sec.setupFirstPin(kv, "246810");
    const { code } = await sec.createRecoveryCode(kv, setup.token);
    const sessionsBefore = store.get(sec.KEYS.sessions);
    const auditBefore = store.get(sec.KEYS.audit);
    // Semua klaim batch gagal (D1 putus di tengah): tidak ada yang berubah.
    const realClaim = kv.claimBatch!;
    kv.claimBatch = async () => false;
    await expect(sec.recoverPin(kv, code)).rejects.toThrow("sedang ramai");
    expect(JSON.parse(store.get(sec.KEYS.auth) || "{}").recovery).toBeTruthy();
    expect(store.get(sec.KEYS.sessions)).toBe(sessionsBefore);
    expect(store.get(sec.KEYS.audit)).toBe(auditBefore);
    // Kode yang sama masih bisa dipakai sesudahnya.
    kv.claimBatch = realClaim;
    const rec = await sec.recoverPin(kv, code);
    expect(rec.recovery).toBe(true);
    expect(rec.expiresAt - Date.now()).toBeLessThanOrEqual(10 * 60 * 1000);
    expect(rec.expiresAt).toBeGreaterThan(Date.now());
    expect(JSON.parse(store.get(sec.KEYS.auth) || "{}").recovery).toBeUndefined();
    const sessions = JSON.parse(store.get(sec.KEYS.sessions) || "[]");
    expect(sessions.length).toBe(1);
    expect(sessions[0].scope).toBe("recovery");
    const audit = JSON.parse(store.get(sec.KEYS.audit) || "[]");
    expect(audit[0].action).toBe("Kode Pemulihan Dipakai");
    // Sekali pakai: pemakaian kedua ditolak.
    await expect(sec.recoverPin(kv, code)).rejects.toThrow("tidak cocok");
  }, 60_000);

  test("2 SKL tercetak WITA, bukan WIB", () => {
    const s = readFileSync("client-src/legacy/modules-reports-letters.ts", "utf8");
    expect(s).toContain("pukul ${esc(latestDel.time)} WITA");
    expect(s).not.toContain("WIB");
  });

  test("3 migrasi plaintext secret tidak menimpa secret baru yang menang balapan", async () => {
    const { store, kv } = fakeKv();
    store.set(sec.KEYS.secret, "secret-lama-samaran");
    const realWrite = kv.writeIfUnchanged!;
    // Bidan mengganti secret tepat sebelum migrasi menulis.
    kv.writeIfUnchanged = async (k, expected, v) => {
      if (k === sec.KEYS.secret) store.set(k, "enc:v1:baru-samaran");
      return realWrite(k, expected, v);
    };
    expect(await sec.readSatusehatSecret(kv)).toBe("secret-lama-samaran");
    expect(store.get(sec.KEYS.secret)).toBe("enc:v1:baru-samaran");
    // Tanpa balapan migrasi tetap mengenkripsi.
    const normal = fakeKv();
    normal.store.set(sec.KEYS.secret, "secret-lama-samaran");
    expect(await sec.readSatusehatSecret(normal.kv)).toBe("secret-lama-samaran");
    expect((normal.store.get(sec.KEYS.secret) ?? "").startsWith("enc:v1:")).toBe(true);
  });

  test("4 selector opname data-diff-for dan data-note-for sama-sama escape", () => {
    const s = readFileSync("client-src/legacy/app.ts", "utf8");
    expect(s).toContain("const escapeCssAttr = (val) =>");
    expect(s).toContain('[data-diff-for="${escapeCssAttr(inp.dataset.id)}"]');
    expect(s).toContain('[data-note-for="${escapeCssAttr(b.id)}"]');
    expect(s).not.toContain('[data-diff-for="${inp.dataset.id}"]');
    expect(s).not.toContain('[data-note-for="${b.id}"]');
  });
});
