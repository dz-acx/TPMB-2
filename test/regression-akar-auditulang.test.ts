// Regresi celah audit ulang TPMB (21 Des 2026 malam): A,J,C wajib
// + B,D,E,F,I,K,L,M,18. Lokal samaran, fetch tiruan, tanpa deploy,
// tanpa produksi, Kemenkes tidak dihubungi.
// Jalankan: bun test test/regression-akar-auditulang.test.ts
import { describe, expect, test } from "bun:test";
import * as sec from "../src/security";
import * as ss from "../src/satusehat";

const KEY = "kunci-enkripsi-samaran-uji-0123456789";
const NIK = "3200000000000001";
const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Makassar" }).format(new Date());
const plusDays = (n: number) => {
  const d = new Date(`${today}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

function baseState(): any {
  return {
    settings: {
      practiceName: "TPMB Samaran", bidanName: "Bidan Samaran", sipb: "SIPB-SAMARAN",
      tariffs: [{ id: "anc", name: "ANC Samaran", category: "Kehamilan", price: 75000 }],
      satusehat: { environment: "sandbox", organizationId: "", clientId: "", practitionerIhs: "", locationId: "" },
    },
    patients: [{ id: "ibu", name: "Siti Samaran", noRM: "RM-1", nik: NIK, dob: "2000-01-01", sex: "P" }],
    visits: [{
      id: "vis1", patientId: "ibu", date: "2026-11-20", time: "09:00",
      subjective: "Kontrol", objective: "Baik", rxItems: [], ttv: {},
      icd10: [{ code: "Z34.9", name: "Pengawasan kehamilan normal, tidak spesifik", primary: true }],
    }],
    invoices: [], shiftClosings: [], bookings: [], auditLogs: [],
  };
}

async function harness(state: any = baseState(), secretKey: string | null = KEY) {
  const store = new Map<string, string>();
  const kv = {
    secretKey: secretKey ?? undefined,
    async read(k: string) { return store.get(k) ?? ""; },
    async write(k: string, v: string) { store.set(k, v); },
    async writeIfUnchanged(k: string, expected: string, v: string) {
      if ((store.get(k) ?? "") !== expected) return false;
      store.set(k, v);
      return true;
    },
  } as sec.Kv;
  store.set(sec.KEYS.state, JSON.stringify(state));
  store.set(sec.KEYS.stateVersion, "0");
  store.set(sec.KEYS.bookings, "[]");
  store.set(sec.KEYS.audit, "[]");
  store.set(sec.KEYS.auth, "{}");
  const setup = await sec.setupFirstPin(kv, "246810");
  const token = setup.token;
  const get = async (tok = token) => {
    const r = await sec.getAppState(kv, tok);
    return { ...r, state: JSON.parse(r.stateJson || "{}") };
  };
  const save = async (mutate: (st: any) => void, tok = token) => {
    const base = await get(tok);
    mutate(base.state);
    return sec.saveAppState(kv, tok, JSON.stringify(base.state), base.version, base.stateHash);
  };
  const audit = () => JSON.parse(store.get(sec.KEYS.audit) || "[]");
  return { store, kv, token, get, save, audit };
}

async function satusehatHarness() {
  const h = await harness();
  ss.clearSatusehatTokenCache();
  await ss.saveSatusehatConfig(h.kv, h.token, {
    environment: "sandbox", organizationId: "org-samaran", clientId: "client-samaran",
    practitionerIhs: "ihs-bidan-samaran", locationId: "loc-samaran",
  });
  await sec.setSatusehatSecret(h.kv, h.token, "secret-samaran-9876");
  await ss.queueSatusehat(h.kv, h.token, "soap:vis1");
  return h;
}

describe("audit ulang A,J,C wajib", () => {
  test("A: PIN sama Asisten ditolak tanpa membakar sesi pemulihan; PIN lain lalu bisa", async () => {
    const h = await harness();
    await sec.setPin(h.kv, h.token, "asisten", "975310");
    const { code } = await sec.createRecoveryCode(h.kv, h.token);
    const rec = await sec.recoverPin(h.kv, code);
    await expect(sec.setPin(h.kv, rec.token, "bidan", "975310"))
      .rejects.toThrow("tidak boleh sama dengan PIN peran lain");
    // Sesi pemulihan masih hidup: coba lagi PIN sama tetap ditolak
    // dengan alasan yang sama, bukan sesi mati.
    await expect(sec.setPin(h.kv, rec.token, "bidan", "975310"))
      .rejects.toThrow("tidak boleh sama dengan PIN peran lain");
    const done = await sec.setPin(h.kv, rec.token, "bidan", "135790");
    expect(done.hasBidan).toBe(true);
    const login = await sec.login(h.kv, "bidan", "135790");
    expect(login.role).toBe("bidan");
    // Sesi pemulihan hangus sesudah berhasil.
    await expect(sec.setPin(h.kv, rec.token, "bidan", "864200"))
      .rejects.toThrow("Sesi tidak berlaku");
  }, 60_000);

  test("J: reset di tengah kirim, antrean tidak bangkit dan audit kirim tidak masuk data baru", async () => {
    const h = await satusehatHarness();
    let release!: () => void;
    const gate = new Promise<void>((r) => { release = r; });
    let encounterSeen!: () => void;
    const atEncounter = new Promise<void>((r) => { encounterSeen = r; });
    const fetchImpl = async (url: string, init?: any) => {
      const u = String(url);
      const json = (data: any, status = 200) => new Response(JSON.stringify(data), { status });
      if (u.includes("/accesstoken")) return json({ access_token: "token-samaran", expires_in: 3600 });
      if (u.includes("/Patient?")) return json({ entry: [{ resource: {
        id: "ihs-siti-samaran",
        identifier: [{ system: "https://fhir.kemkes.go.id/id/nik", value: NIK }],
        name: [{ text: "Siti Samaran" }],
      } }] });
      if (u.endsWith("/Encounter") && init?.method === "POST") {
        encounterSeen();
        await gate;
        return json({ id: "enc-samaran-1" }, 201);
      }
      return json({ id: "res-samaran" }, 201);
    };
    const sending = ss.sendSatusehat(h.kv, h.token, "soap:vis1", fetchImpl as never);
    const settled = sending.then(
      () => "selesai",
      (err: Error) => err.message,
    );
    await atEncounter;
    await sec.resetData(h.kv, h.token);
    release();
    expect(await settled).toContain("direset atau PIN diganti di tengah kirim");
    expect(h.store.get(sec.KEYS.satusehatQueue)).toBe("[]");
    expect(h.audit().some((e: any) => e.action === "Reset Data")).toBe(true);
    expect(h.audit().some((e: any) => e.action.startsWith("Kirim SATUSEHAT"))).toBe(false);
  }, 60_000);

  test("J: ganti PIN di tengah kirim, finalisasi tidak tercatat", async () => {
    const h = await satusehatHarness();
    let release!: () => void;
    const gate = new Promise<void>((r) => { release = r; });
    let encounterSeen!: () => void;
    const atEncounter = new Promise<void>((r) => { encounterSeen = r; });
    const fetchImpl = async (url: string, init?: any) => {
      const u = String(url);
      const json = (data: any, status = 200) => new Response(JSON.stringify(data), { status });
      if (u.includes("/accesstoken")) return json({ access_token: "token-samaran", expires_in: 3600 });
      if (u.includes("/Patient?")) return json({ entry: [{ resource: {
        id: "ihs-siti-samaran",
        identifier: [{ system: "https://fhir.kemkes.go.id/id/nik", value: NIK }],
        name: [{ text: "Siti Samaran" }],
      } }] });
      if (u.endsWith("/Encounter") && init?.method === "POST") {
        encounterSeen();
        await gate;
        return json({ id: "enc-samaran-1" }, 201);
      }
      return json({ id: "res-samaran" }, 201);
    };
    const sending = ss.sendSatusehat(h.kv, h.token, "soap:vis1", fetchImpl as never);
    const settled = sending.then(() => "selesai", (err: Error) => err.message);
    await atEncounter;
    await sec.setPin(h.kv, h.token, "bidan", "135790");
    release();
    expect(await settled).toContain("direset atau PIN diganti di tengah kirim");
    const queue = JSON.parse(h.store.get(sec.KEYS.satusehatQueue) || "[]");
    expect(queue[0].envs.sandbox.state).not.toBe("sent");
    expect(queue[0].envs.sandbox.resourceIds).toEqual({});
    expect(h.audit().some((e: any) => e.action.startsWith("Kirim SATUSEHAT"))).toBe(false);
  }, 60_000);

  test("C: chunk tidak membelah surrogate emoji, gabung identik sesudah UTF-8", async () => {
    for (const prefix of ["", "x"]) {
      const h = await harness();
      const note = prefix + "😀".repeat(400_000);
      await h.save((st) => { st.patients[0].note = note; });
      const manifest = JSON.parse(h.store.get(sec.KEYS.state)!);
      expect(manifest.__tpmbChunks).toBe(2);
      const enc = new TextEncoder();
      const dec = new TextDecoder();
      const chunks = Array.from({ length: manifest.count },
        (_, i) => h.store.get(sec.stateChunkKey(i)) ?? "");
      for (const chunk of chunks) {
        // Separuh surrogate yang tersimpan sendiri rusak di UTF-8.
        expect(dec.decode(enc.encode(chunk))).toBe(chunk);
      }
      const back = await h.get();
      expect(back.state.patients[0].note).toBe(note);
    }
  }, 60_000);
});

describe("audit ulang sisanya yang murah", () => {
  test("B: ringkasan audit klien tidak menekan audit server", async () => {
    const h = await harness();
    await h.save((st) => {
      st.patients.push({ id: "ibu2", name: "Ani Samaran", noRM: "RM-2", nik: "3200000000000002", dob: "1998-05-05", sex: "P" });
      st.auditLogs = [{
        id: "aud_klien_1", module: "Pasien", action: "Tambah",
        summary: "karangan manis klien",
      }];
    });
    const entries = h.audit().filter((e: any) => e.module === "Pasien");
    expect(entries.some((e: any) => e.summary === "karangan manis klien")).toBe(true);
    expect(entries.some((e: any) =>
      String(e.id).startsWith("aud_srv_") && e.summary.includes("1 catatan ditambah"))).toBe(true);
  }, 60_000);

  test("D: chunk sisa di luar manifest ditoleransi simpan membesar", async () => {
    const h = await harness();
    const big = (ch: string) => (st: any) => {
      st.patients = [1, 2, 3].map((i) => ({
        id: `pat${i}`, name: `Pasien Samaran ${i}`, noRM: `RM-${i}`,
        nik: `320000000000000${i}`, dob: "2000-01-01", sex: "P",
        note: ch.repeat(900_000),
      }));
    };
    await h.save(big("a"));
    expect(JSON.parse(h.store.get(sec.KEYS.state)!).__tpmbChunks).toBe(2);
    await h.save((st) => { st.patients = st.patients.slice(0, 1); st.patients[0].note = ""; });
    // Sisa lama di luar manifest/satu baris, seperti crash lama.
    h.store.set(sec.stateChunkKey(3), "sisa-lama-3");
    h.store.set(sec.stateChunkKey(5), "sisa-lama-5");
    await h.save(big("b"));
    const back = await h.get();
    expect(back.state.patients.length).toBe(3);
    expect(back.state.patients[2].note).toBe("b".repeat(900_000));
  }, 60_000);

  test("E: plafon qty/harga/tarif anti Infinity/null", async () => {
    const h = await harness();
    const invoice = (qty: any, price: any) => (st: any) => {
      st.invoices = [{
        id: "inv1", invoiceNo: "INV-1", patientId: "ibu", date: today,
        items: [{ name: "ANC Samaran", qty, price }],
        total: 0, paidAmount: 0, method: "", status: "belum_lunas",
      }];
    };
    await expect(h.save(invoice(100_001, 1000))).rejects.toThrow("batas wajar");
    await expect(h.save(invoice(1, 2_000_000_000_000))).rejects.toThrow("batas wajar");
    await expect(h.save(invoice(null, 1000))).rejects.toThrow("item tagihan");
    await expect(h.save(invoice(1, null))).rejects.toThrow("item tagihan");
    await expect(h.save(invoice(1e308, 1e308))).rejects.toThrow("batas wajar");
    await expect(h.save((st) => { st.settings.tariffs[0].price = 2_000_000_000_000; }))
      .rejects.toThrow("batas wajar");
    await expect(h.save((st) => { st.settings.tariffs[0].price = null; }))
      .rejects.toThrow("tarif");
    // Nilai wajar tetap jalan dan totalnya angka sungguhan.
    await h.save(invoice(2, 75000));
    const back = await h.get();
    expect(back.state.invoices[0].total).toBe(150000);
  }, 60_000);

  test("F: restore shift karangan direkonsiliasi, audit id dobel dedupe", async () => {
    const h = await harness();
    const backup = (mutate: (st: any) => void) => {
      const st = baseState();
      st.invoices = [{
        id: "inv1", invoiceNo: "INV-1", patientId: "ibu", date: plusDays(-1),
        items: [{ name: "ANC Samaran", qty: 1, price: 75000 }],
        total: 75000, paidAmount: 75000, method: "Tunai", status: "lunas",
        locked: true, shiftId: "shf1", corrections: [],
      }];
      st.shiftClosings = [{
        id: "shf1", date: plusDays(-1), time: "20:00", cashierName: "Bidan Samaran",
        txCount: 1, byMethod: { Tunai: 75000, QRIS: 0, Transfer: 0, Lainnya: 0 },
        total: 75000,
      }];
      mutate(st);
      return JSON.stringify(st);
    };
    await expect(sec.restoreState(h.kv, h.token, backup((st) => {
      st.shiftClosings[0].total = 999_999;
    }))).rejects.toThrow("tutup kasir yang tidak cocok");
    await expect(sec.restoreState(h.kv, h.token, backup((st) => {
      st.invoices[0].shiftId = "shf-karangan";
    }))).rejects.toThrow("tutup kasir");
    const auditEntry = {
      id: "aud_dobel", module: "Pasien", action: "Tambah", summary: "lama",
      timestamp: `${plusDays(-1)}T01:00:00.000Z`, date: plusDays(-1), time: "09:00",
    };
    await sec.restoreState(h.kv, h.token, backup((st) => {
      st.auditLogs = [auditEntry, { ...auditEntry, summary: "dobel" }];
    }));
    expect(h.audit().filter((e: any) => e.id === "aud_dobel").length).toBe(1);
    const back = await h.get();
    expect(back.state.shiftClosings[0].total).toBe(75000);
  }, 60_000);

  test("L: booking publik penuh ditolak ramah, menunggu tidak dihapus diam-diam", async () => {
    const h = await harness();
    const pending = Array.from({ length: sec.MAX_PENDING_BOOKINGS }, (_, i) => ({
      id: `bkg${i}`, name: `Pasien Samaran ${i}`, phone: "081200000001",
      serviceName: "", serviceCategory: "", servicePrice: 0,
      date: plusDays(1), time: "", note: "", status: "menunggu",
      createdAt: new Date().toISOString(),
    }));
    h.store.set(sec.KEYS.bookings, JSON.stringify(pending));
    await expect(sec.submitPublicBooking(h.kv, {
      name: "Baru Samaran", phone: "081200000099", date: plusDays(1),
      note: "kontrol", website: "",
    })).rejects.toThrow("Antrean booking sedang penuh");
    expect(JSON.parse(h.store.get(sec.KEYS.bookings)!).length)
      .toBe(sec.MAX_PENDING_BOOKINGS);
    // Restore booking menunggu melewati batas juga ditolak ramah.
    const st = baseState();
    st.bookings = [...pending, { ...pending[0], id: "bkg-lebih" }];
    await expect(sec.restoreState(h.kv, h.token, JSON.stringify(st)))
      .rejects.toThrow("booking yang menunggu terlalu banyak");
  }, 60_000);

  test("M+K: rotasi secret membuang token cache; diagnostik Kemkes tersapu NIK/token/secret", async () => {
    const h = await satusehatHarness();
    const oauthBodies: string[] = [];
    let oauthCount = 0;
    const fetchImpl = async (url: string, init?: any) => {
      const u = String(url);
      const json = (data: any, status = 200) => new Response(JSON.stringify(data), { status });
      if (u.includes("/accesstoken")) {
        oauthCount++;
        oauthBodies.push(String(init?.body ?? ""));
        return json({ access_token: `token-rahasia-${oauthCount}`, expires_in: 3600 });
      }
      // Kemenkes memantulkan NIK, secret, dan token di detail galat.
      return json({ issue: [{ diagnostics:
        `NIK ${NIK} secret secret-samaran-9876 Bearer token-rahasia-${oauthCount} access_token=token-rahasia-${oauthCount}` }] }, 500);
    };
    const first = await ss.sendSatusehat(h.kv, h.token, "soap:vis1", fetchImpl as never);
    expect(first.item.status).toBe("failed");
    const diag = JSON.stringify({
      lastError: first.item.lastError, history: first.item.history, audit: h.audit(),
    });
    expect(diag).not.toContain(NIK);
    expect(diag).not.toContain("secret-samaran-9876");
    expect(diag).not.toContain("token-rahasia-1");

    await sec.setSatusehatSecret(h.kv, h.token, "secret-baru-1234");
    const second = await ss.sendSatusehat(h.kv, h.token, "soap:vis1", fetchImpl as never);
    expect(second.item.status).toBe("failed");
    expect(oauthCount).toBe(2);
    expect(decodeURIComponent(oauthBodies[1]!)).toContain("secret-baru-1234");
    expect(JSON.stringify(second.item)).not.toContain("secret-baru-1234");
    expect(JSON.stringify(second.item)).not.toContain("token-rahasia-2");
  }, 60_000);

  test("I+18: batas panjang secret/config ramah; galat tanpa kata Workers Secret/nama env", async () => {
    const h = await harness();
    await expect(sec.setSatusehatSecret(h.kv, h.token, "x".repeat(2000)))
      .rejects.toThrow("Client secret terlalu panjang");
    await expect(ss.saveSatusehatConfig(h.kv, h.token, {
      environment: "sandbox", organizationId: "org", clientId: "x".repeat(600),
      practitionerIhs: "ihs", locationId: "loc",
    })).rejects.toThrow("Client ID terlalu panjang");

    const noKey = await harness(baseState(), null);
    const err = await sec.setSatusehatSecret(noKey.kv, noKey.token, "secret-samaran")
      .then(() => "", (e: Error) => e.message);
    expect(err).toContain("belum bisa disimpan");
    expect(err).not.toContain("Workers Secret");
    expect(err).not.toContain("SATUSEHAT_SECRET_KEY");
  }, 60_000);
});
