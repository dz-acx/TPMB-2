// Regresi akar SATUSEHAT temuan 5 (21 Des 2026, lokal samaran).
// Sandbox tidak mencemari Production, kirim bersamaan tidak saling
// menimpa, edit sesudah terkirim terdeteksi, hasil cari NIK
// diverifikasi orangnya. Fetch tiruan, Kemenkes tidak dihubungi.
// Jalankan: bun test test/regression-akar-satusehat.test.ts
import { describe, expect, test } from "bun:test";
import * as sec from "../src/security";
import * as ss from "../src/satusehat";

const KEY = "kunci-enkripsi-samaran-uji-0123456789";
const PATIENTS: Record<string, { id: string; name: string }> = {
  "3200000000000001": { id: "ihs-siti-samaran", name: "Siti Samaran" },
  "3200000000000002": { id: "ihs-ani-samaran", name: "Ani Samaran" },
};

function visit(id: string, patientId: string): any {
  return {
    id, patientId, date: "2026-11-20", time: "09:00",
    subjective: "Kontrol", objective: "Baik", assessment: "", plan: "",
    isExternalRx: false, rxItems: [], ttv: {},
    icd10: [{ code: "Z34.9", name: "Pengawasan kehamilan normal, tidak spesifik", primary: true }],
  };
}

async function harness() {
  const store = new Map<string, string>();
  const kv = {
    secretKey: KEY,
    async read(k: string) { return store.get(k) ?? ""; },
    async write(k: string, v: string) { store.set(k, v); },
    async writeIfUnchanged(k: string, expected: string, v: string) {
      if ((store.get(k) ?? "") !== expected) return false;
      store.set(k, v);
      return true;
    },
  } as sec.Kv;
  const state: any = {
    settings: { practiceName: "TPMB Samaran", bidanName: "Bidan Samaran", sipb: "SIPB-SAMARAN" },
    patients: [
      { id: "ibuA", name: "Siti Samaran", noRM: "RM-1", nik: "3200000000000001", dob: "2000-01-01", sex: "P" },
      { id: "ibuB", name: "Ani Samaran", noRM: "RM-2", nik: "3200000000000002", dob: "1998-05-05", sex: "P" },
    ],
    visits: [visit("visA", "ibuA"), visit("visB", "ibuB")],
  };
  store.set(sec.KEYS.state, JSON.stringify(state));
  store.set(sec.KEYS.bookings, "[]");
  store.set(sec.KEYS.audit, "[]");
  store.set(sec.KEYS.auth, "{}");
  const setup = await sec.setupFirstPin(kv, "246810");
  const token = setup.token;
  ss.clearSatusehatTokenCache();
  const config = (environment: "sandbox" | "production") => ss.saveSatusehatConfig(kv, token, {
    environment, organizationId: "org-samaran", clientId: "client-samaran",
    practitionerIhs: "ihs-bidan-samaran", locationId: "loc-samaran",
  });
  await config("sandbox");
  await sec.setSatusehatSecret(kv, token, "secret-samaran-9876");
  const item = async (key: string) => {
    const status = await ss.getSatusehatStatus(kv, token);
    return { status, item: status.items.find((x) => x.key === key)! };
  };
  const storedEntry = (key: string) =>
    JSON.parse(store.get(sec.KEYS.satusehatQueue) || "[]").find((e: any) => e.key === key);
  const editState = (fn: (s: any) => void) => {
    const current = JSON.parse(store.get(sec.KEYS.state)!);
    fn(current);
    store.set(sec.KEYS.state, JSON.stringify(current));
  };
  return { store, kv, token, config, item, storedEntry, editState };
}

function fakeFetch(opts: {
  delayMs?: number;
  patientMode?: () => string;
  failConditionOnce?: { value: boolean };
} = {}) {
  const calls: { url: string; method: string; body: any }[] = [];
  let encounterPosts = 0;
  let resourcePosts = 0;
  const fetchImpl = async (url: string, init?: any) => {
    const u = String(url);
    const rawBody = init?.body ? String(init.body) : "";
    const body = rawBody.startsWith("{") ? JSON.parse(rawBody) : null;
    calls.push({ url: u, method: init?.method || "GET", body });
    const json = (data: any, status = 200) => new Response(JSON.stringify(data), { status });
    if (u.includes("/accesstoken")) return json({ access_token: "token-samaran", expires_in: 3600 });
    if (u.includes("/Patient?")) {
      const nik = decodeURIComponent(u).split("|")[1] || "";
      const person = PATIENTS[nik]!;
      const mode = opts.patientMode?.() || "benar";
      const resource = (id: string, identNik: string, name: string) => ({
        resource: {
          id,
          identifier: [{ system: "https://fhir.kemkes.go.id/id/nik", value: identNik }],
          name: [{ text: name }],
        },
      });
      if (mode === "nik-salah") return json({ entry: [resource("ihs-orang-lain", "3200000000000999", person.name)] });
      if (mode === "nama-salah") return json({ entry: [resource("ihs-orang-lain", nik, "Orang Lain Samaran")] });
      if (mode === "tanpa-bukti") return json({ entry: [{ resource: { id: "ihs-tanpa-bukti" } }] });
      if (mode === "dobel") return json({ entry: [resource(person.id, nik, person.name), resource("ihs-kembar", nik, person.name)] });
      if (mode === "pertama-salah") {
        return json({ entry: [resource("ihs-orang-lain", "3200000000000999", "Orang Lain Samaran"), resource(person.id, nik, person.name)] });
      }
      return json({ entry: [resource(person.id, nik, person.name)] });
    }
    if (u.endsWith("/Encounter") && init?.method === "POST") {
      const postNo = ++encounterPosts;
      if (opts.delayMs) await new Promise((r) => setTimeout(r, opts.delayMs));
      const env = u.includes("api-satusehat-stg") ? "sandbox" : "production";
      return json({ id: `enc-${env}-${postNo}` }, 201);
    }
    if (init?.method === "PUT") return json({ id: "enc" });
    if (opts.failConditionOnce?.value && body?.resourceType === "Condition") {
      opts.failConditionOnce.value = false;
      return json({ issue: [{ diagnostics: "gagal tiruan" }] }, 500);
    }
    resourcePosts++;
    return json({ id: `res-${resourcePosts}` }, 201);
  };
  return { fetchImpl: fetchImpl as never, calls, encounters: () => encounterPosts };
}

describe("akar SATUSEHAT temuan 5", () => {
  test("Sandbox terkirim tidak mengunci/menodai Production, Encounter terpisah", async () => {
    const h = await harness();
    const fake = fakeFetch();
    await ss.queueSatusehat(h.kv, h.token, "soap:visA");
    const sandbox = await ss.sendSatusehat(h.kv, h.token, "soap:visA", fake.fetchImpl);
    expect(sandbox.item.status).toBe("sent");
    expect(sandbox.item.environment).toBe("sandbox");
    expect(sandbox.item.resourceIds["Encounter"]).toBe("enc-sandbox-1");

    await h.config("production");
    const before = await h.item("soap:visA");
    expect(before.item.status).toBe("ready");
    expect(before.item.environment).toBe("production");
    expect(before.item.resourceIds).toEqual({});
    expect(before.item.changed).toBe(false);
    expect(before.status.counts.sent).toBe(0);
    expect(before.item.notes.join(" ")).toContain("Sudah terkirim ke Sandbox");

    await ss.queueSatusehat(h.kv, h.token, "soap:visA");
    const production = await ss.sendSatusehat(h.kv, h.token, "soap:visA", fake.fetchImpl);
    expect(production.item.status).toBe("sent");
    expect(production.item.resourceIds["Encounter"]).toBe("enc-production-2");
    expect(fake.encounters()).toBe(2);
    expect(fake.calls.some((c) => c.url.startsWith("https://api-satusehat.kemkes.go.id/fhir-r4/v1/Encounter"))).toBe(true);

    const entry = h.storedEntry("soap:visA");
    expect(entry.envs.sandbox.resourceIds.Encounter).toBe("enc-sandbox-1");
    expect(entry.envs.production.resourceIds.Encounter).toBe("enc-production-2");
    expect(entry.envs.sandbox.sentFingerprint).toBeTruthy();
    expect(entry.envs.production.sentFingerprint).toBeTruthy();

    await h.config("sandbox");
    const back = await h.item("soap:visA");
    expect(back.item.status).toBe("sent");
    expect(back.item.resourceIds["Encounter"]).toBe("enc-sandbox-1");
    const again = await ss.sendSatusehat(h.kv, h.token, "soap:visA", fake.fetchImpl);
    expect(again.item.status).toBe("sent");
    expect(fake.encounters()).toBe(2);
  }, 60_000);

  test("edit klinis/diagnosis sesudah terkirim = changed, kirim ulang Encounter baru", async () => {
    const h = await harness();
    const fake = fakeFetch();
    await ss.queueSatusehat(h.kv, h.token, "soap:visA");
    await ss.sendSatusehat(h.kv, h.token, "soap:visA", fake.fetchImpl);

    h.editState((s) => { s.visits[0].subjective = "Kontrol, keluhan berubah"; });
    let view = await h.item("soap:visA");
    expect(view.item.status).toBe("changed");
    expect(view.item.changed).toBe(true);
    expect(view.status.counts.changed).toBe(1);
    expect(view.status.counts.sent).toBe(0);
    h.editState((s) => { s.visits[0].subjective = "Kontrol"; });
    view = await h.item("soap:visA");
    expect(view.item.status).toBe("sent");
    // Ganti kredensial/organisasi bukan edit isi kunjungan.
    await ss.saveSatusehatConfig(h.kv, h.token, {
      environment: "sandbox", organizationId: "org-lain-samaran",
      clientId: "client-lain-samaran", practitionerIhs: "ihs-lain-samaran",
      locationId: "loc-lain-samaran",
    });
    view = await h.item("soap:visA");
    expect(view.item.status).toBe("sent");
    await h.config("sandbox");

    const prepared = await ss.saveSatusehatPreparation(h.kv, h.token, "soap:visA", "09:00", [
      { code: "Z00.0", name: "Pemeriksaan medis umum", primary: true },
    ]);
    expect(prepared.status).toBe("changed");
    await expect(ss.sendSatusehat(h.kv, h.token, "soap:visA", fake.fetchImpl))
      .rejects.toThrow("antrean");
    expect(fake.encounters()).toBe(1);

    await ss.queueSatusehat(h.kv, h.token, "soap:visA");
    const unqueued = await ss.unqueueSatusehat(h.kv, h.token, "soap:visA");
    expect(unqueued.status).toBe("changed");
    await ss.queueSatusehat(h.kv, h.token, "soap:visA");
    const resent = await ss.sendSatusehat(h.kv, h.token, "soap:visA", fake.fetchImpl);
    expect(resent.item.status).toBe("sent");
    expect(resent.item.resourceIds["Encounter"]).toBe("enc-sandbox-2");
    expect(resent.item.history.map((x) => x.message).join(" ")).toContain("Encounter lama enc-sandbox-1");
    expect(fake.encounters()).toBe(2);
  }, 60_000);

  test("antre + kirim dua kunjungan bersamaan tidak saling menimpa", async () => {
    const h = await harness();
    const fake = fakeFetch({ delayMs: 30 });
    await Promise.all([
      ss.queueSatusehat(h.kv, h.token, "soap:visA"),
      ss.queueSatusehat(h.kv, h.token, "soap:visB"),
    ]);
    expect(h.storedEntry("soap:visA").envs.sandbox.state).toBe("queued");
    expect(h.storedEntry("soap:visB").envs.sandbox.state).toBe("queued");

    const [a, b] = await Promise.all([
      ss.sendSatusehat(h.kv, h.token, "soap:visA", fake.fetchImpl),
      ss.sendSatusehat(h.kv, h.token, "soap:visB", fake.fetchImpl),
    ]);
    expect(a.item.status).toBe("sent");
    expect(b.item.status).toBe("sent");
    expect(a.item.resourceIds["Encounter"]).not.toBe(b.item.resourceIds["Encounter"]);
    expect(h.storedEntry("soap:visA").envs.sandbox.state).toBe("sent");
    expect(h.storedEntry("soap:visB").envs.sandbox.state).toBe("sent");
    expect(h.storedEntry("soap:visA").envs.sandbox.attempts).toBe(1);
    expect(h.storedEntry("soap:visB").envs.sandbox.attempts).toBe(1);
    expect(fake.encounters()).toBe(2);
  }, 60_000);

  test("hasil cari NIK orang lain/tanpa bukti/dobel tidak dipakai", async () => {
    const h = await harness();
    let mode = "nik-salah";
    const fake = fakeFetch({ patientMode: () => mode });
    await ss.queueSatusehat(h.kv, h.token, "soap:visA");
    for (const bad of ["nik-salah", "nama-salah", "tanpa-bukti", "dobel"]) {
      mode = bad;
      const result = await ss.sendSatusehat(h.kv, h.token, "soap:visA", fake.fetchImpl);
      expect(result.item.status).toBe("failed");
      expect(result.item.resourceIds).toEqual({});
      expect(fake.encounters()).toBe(0);
    }
    expect((await h.item("soap:visA")).item.lastError).toContain("lebih dari satu");

    mode = "pertama-salah";
    const ok = await ss.sendSatusehat(h.kv, h.token, "soap:visA", fake.fetchImpl);
    expect(ok.item.status).toBe("sent");
    const encounter = fake.calls.find((c) => c.url.endsWith("/Encounter") && c.method === "POST")!;
    expect(encounter.body.subject.reference).toBe("Patient/ihs-siti-samaran");
    expect(fake.encounters()).toBe(1);
  }, 60_000);

  test("warisan lama: lingkungan jelas hanya untuk itu, tanpa lingkungan tidak dipercaya", async () => {
    const h = await harness();
    h.store.set(sec.KEYS.satusehatQueue, JSON.stringify([
      {
        key: "soap:visA", service: "soap", recordId: "visA", state: "sent",
        attempts: 1, lastError: "", queuedAt: "", updatedAt: "2026-12-20T00:00:00.000Z",
        environment: "sandbox", resourceIds: { Encounter: "enc-lama-sandbox" }, history: [],
      },
      {
        key: "soap:visB", service: "soap", recordId: "visB", state: "sent",
        attempts: 1, lastError: "", queuedAt: "", updatedAt: "2026-12-20T00:00:00.000Z",
        environment: "", resourceIds: { Encounter: "enc-tanpa-lingkungan" }, history: [],
      },
    ]));
    const fake = fakeFetch();
    await h.config("production");
    let view = await h.item("soap:visA");
    expect(view.item.status).toBe("ready");
    expect(view.item.resourceIds).toEqual({});
    view = await h.item("soap:visB");
    expect(view.item.status).toBe("ready");
    expect(view.item.resourceIds).toEqual({});

    await ss.queueSatusehat(h.kv, h.token, "soap:visA");
    const sent = await ss.sendSatusehat(h.kv, h.token, "soap:visA", fake.fetchImpl);
    expect(sent.item.resourceIds["Encounter"]).toBe("enc-production-1");

    await h.config("sandbox");
    view = await h.item("soap:visA");
    // Warisan Sandbox tanpa sidik isi tidak bisa dibuktikan sama.
    expect(view.item.status).toBe("changed");
    expect(view.item.resourceIds["Encounter"]).toBe("enc-lama-sandbox");
    await ss.queueSatusehat(h.kv, h.token, "soap:visB");
    expect(h.storedEntry("soap:visB").legacyUnknown.resourceIds.Encounter)
      .toBe("enc-tanpa-lingkungan");
    expect(h.storedEntry("soap:visB").envs.sandbox.resourceIds).toEqual({});
  }, 60_000);

  test("terkirim sebagian lalu isi berubah = changed, tidak dicampur ke Encounter lama", async () => {
    const h = await harness();
    const fail = { value: true };
    const fake = fakeFetch({ failConditionOnce: fail });
    await ss.queueSatusehat(h.kv, h.token, "soap:visA");
    const first = await ss.sendSatusehat(h.kv, h.token, "soap:visA", fake.fetchImpl);
    expect(first.item.status).toBe("failed");
    expect(first.item.resourceIds["Encounter"]).toBe("enc-sandbox-1");

    h.editState((s) => { s.visits[0].subjective = "Keluhan diganti sesudah gagal"; });
    const view = await h.item("soap:visA");
    expect(view.item.status).toBe("changed");
    expect(view.item.changed).toBe(true);

    await ss.queueSatusehat(h.kv, h.token, "soap:visA");
    const resent = await ss.sendSatusehat(h.kv, h.token, "soap:visA", fake.fetchImpl);
    expect(resent.item.status).toBe("sent");
    expect(resent.item.resourceIds["Encounter"]).toBe("enc-sandbox-2");
    expect(fake.encounters()).toBe(2);
  }, 60_000);
});
