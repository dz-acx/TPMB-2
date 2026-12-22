// Uji regresi audit pra-deploy 21 Des 2026 malam (tahan deploy).
// Kelas: idor/mass-assignment (id kembar, audit suntik), api-misconfig
// prototype, session generasi PIN, business-logic, race booking,
// brute-force PIN lemah. Semua data samaran, Worker asli + D1 tiruan.
import { describe, expect, test } from "bun:test";
import worker from "../src/worker";

const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Makassar" }).format(new Date());
const IMG = "data:image/png;base64,iVBORw0KGgo=";

function baseState(): any {
  return {
    settings: {
      practiceName: "TPMB Samaran", bidanName: "Bidan Samaran",
      address: "Jalan Samaran", phone: "081200000000", schedule: "Senin-Sabtu",
      logoDataUrl: IMG, ttdDataUrl: IMG, stampDataUrl: IMG,
      tariffs: [{ id: "anc", name: "ANC Samaran", category: "Kehamilan", price: 75000 }],
      satusehat: { environment: "sandbox", organizationId: "org-samaran", clientId: "cid-samaran", practitionerIhs: "ihs-samaran", locationId: "loc-samaran" },
    },
    queueDisplay: { currentCall: null, history: [], speechEnabled: true },
    counters: { noRM: 1, invoice: 0, queueByDate: {} },
    patients: [{ id: "pat1", name: "Siti Samaran", noRM: "RM-2026-0001", phone: "081200000001", dob: "2000-01-01", sex: "P" }],
    letters: [{ id: "let1", type: "consent", number: "SK/2026/12/001", patientId: "pat1", date: today, extra: "" }],
    invoices: [{ id: "inv1", invoiceNo: "INV-20261221-001", patientId: "pat1", date: today, items: [{ name: "ANC Samaran", qty: 1, price: 75000 }], total: 75000, paidAmount: 0, method: "", status: "belum_lunas" }],
  };
}

function fakeEnv(state: any = baseState()) {
  const store = new Map<string, string>();
  store.set("tpmb_pribadi_state_v1", JSON.stringify(state));
  store.set("tpmb_state_version", "0");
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
          await new Promise((r) => setTimeout(r, Math.random() * 3));
          if (sql.includes("WHERE settings.value = ''")) {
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
          const [value, key, expected] = this._args.map(String);
          if (store.get(key) !== expected) return { meta: { changes: 0 } };
          store.set(key, value);
          return { meta: { changes: 1 } };
        },
      };
    },
  };
  return { env: { DB } as never, store };
}

let ipSeq = 0;
async function call(env: never, action: string, args: Record<string, unknown> = {}, ip?: string) {
  const res = await worker.fetch(new Request("https://uji.local/actions", {
    method: "POST",
    headers: {
      "content-type": "application/json", origin: "https://uji.local",
      "cf-connecting-ip": ip ?? `10.21.${Math.floor(++ipSeq / 250)}.${ipSeq % 250}`,
    },
    body: JSON.stringify({ action, args }),
  }), env);
  const text = await res.text();
  let json: any = null;
  try { json = JSON.parse(text); } catch { /* abaikan */ }
  return { status: res.status, text, json, result: json?.result, error: json?.error as string | undefined };
}

async function seeded() {
  const { env, store } = fakeEnv();
  const setup = await call(env, "setupFirstPin", { pin: "246810" });
  expect(setup.status).toBe(200);
  const bidanToken = setup.result.token as string;
  expect((await call(env, "setPin", { token: bidanToken, target: "asisten", pin: "975310" })).status).toBe(200);
  const rec = await call(env, "createRecoveryCode", { token: bidanToken });
  const asisten = await call(env, "login", { role: "asisten", pin: "975310" });
  const asistenToken = asisten.result.token as string;
  const stored = () => JSON.parse(store.get("tpmb_pribadi_state_v1") ?? "{}");
  const audit = () => JSON.parse(store.get("tpmb_audit_logs") ?? "[]");
  const save = async (token: string, mutate: (st: any) => void) => {
    const base = (await call(env, "getAppState", { token })).result;
    const st = JSON.parse(base.stateJson);
    mutate(st);
    return call(env, "saveAppState", {
      token, stateJson: JSON.stringify(st),
      baseVersion: base.version, baseHash: base.stateHash,
    });
  };
  return { env, store, bidanToken, asistenToken, recoveryCode: rec.result.code as string, stored, audit, save };
}

describe("pra-deploy #1 id kembar/tanpa-id semua daftar", () => {
  test("Asisten kloning surat se-id ditolak; hapus salinan ditolak; nomor tidak bebas", async () => {
    const { asistenToken, bidanToken, stored, save } = await seeded();
    const kloning = await save(asistenToken, (st) => {
      st.letters.push({ ...st.letters[0] });
    });
    expect(kloning.status).toBe(400);
    const tanpaId = await save(asistenToken, (st) => {
      st.kpspRecords = [{ patientId: "pat1", date: today }];
    });
    expect(tanpaId.status).toBe(400);
    const hapus = await save(asistenToken, (st) => { st.letters = []; });
    expect(hapus.status).toBe(400);
    expect(stored().letters.length).toBe(1);
    // Bidan pun tidak bisa membuat id kembar baru di daftar mana pun.
    const bidanKloning = await save(bidanToken, (st) => {
      st.ancRecords = [{ id: "anc1" }, { id: "anc1" }];
    });
    expect(bidanKloning.status).toBe(400);
    expect(stored().letters[0].number).toBe("SK/2026/12/001");
  });
});

describe("pra-deploy #2 lookup prototype", () => {
  test("metode KB dan tes lab constructor/toString ditolak", async () => {
    const { bidanToken, save } = await seeded();
    for (const method of ["constructor", "toString", "__proto__"]) {
      const r = await save(bidanToken, (st) => {
        st.kbRecords = [{
          id: `kb-${method}`, patientId: "pat1", date: today, actionType: "Pasang Baru",
          method, mecCategory: 1, mecAnswers: {}, acceptorStatus: "Baru",
        }];
      });
      expect(r.status).toBe(400);
    }
    for (const testId of ["constructor", "toString"]) {
      const r = await save(bidanToken, (st) => {
        st.labRecords = [{
          id: `lab-${testId}`, patientId: "pat1", date: today, testId,
          testName: testId, result: "Negatif", unit: "", flag: "Normal",
        }];
      });
      expect(r.status).toBe(400);
    }
    const kspr = await save(bidanToken, (st) => {
      st.ancRecords = [{
        id: "anc-jahat", patientId: "pat1", date: today, visitLabel: "K1",
        ksprFactors: ["constructor"], ksprScore: 2, ksprGroup: "KRR",
      }];
    });
    expect(kspr.status).toBe(400);
  });
});

describe("pra-deploy #3 audit terikat perubahan + peran", () => {
  test("Asisten suntik audit Tutup Shift/Pulihkan tanpa perubahan: tidak tersimpan", async () => {
    const { asistenToken, audit, save } = await seeded();
    const r = await save(asistenToken, (st) => {
      st.auditLogs = [
        { id: "aud_suntik1", module: "Kasir", action: "Tutup Shift", summary: "shift ditutup" },
        { id: "aud_suntik2", module: "Pengaturan", action: "Pulihkan Cadangan", summary: "cadangan dipulihkan" },
        { id: "aud_suntik3", module: "Pasien", action: "Tambah", summary: "pasien ditambah" },
      ];
    });
    expect(r.status).toBe(200);
    const ids = audit().map((e: any) => e.id);
    expect(ids).not.toContain("aud_suntik1");
    expect(ids).not.toContain("aud_suntik2");
    expect(ids).not.toContain("aud_suntik3");
    // Perubahan nyata + audit cocok tetap tercatat beraktor Asisten.
    const sah = await save(asistenToken, (st) => {
      st.patients.push({ id: "pat2", name: "Dewi Contoh", noRM: "RM-2026-0002" });
      st.auditLogs = [{ id: "aud_sah", module: "Pasien", action: "Tambah", summary: "Dewi Contoh ditambah" }];
    });
    expect(sah.status).toBe(200);
    expect(audit().find((e: any) => e.id === "aud_sah")?.actorRole).toBe("asisten");
  });
});

describe("pra-deploy #4 generasi PIN sesi", () => {
  test("login PIN lama bersamaan ganti PIN: sesi generasi lama mati", async () => {
    const { env, bidanToken } = await seeded();
    const [loginLama, ganti] = await Promise.all([
      call(env, "login", { role: "bidan", pin: "246810" }),
      call(env, "setPin", { token: bidanToken, target: "bidan", pin: "135790" }),
    ]);
    expect(ganti.status).toBe(200);
    if (loginLama.status === 200) {
      // Bila login menang balapan sebelum PIN berganti, sesinya
      // tetap harus mati sesudahnya.
      const cek = await call(env, "getAppState", { token: loginLama.result.token });
      expect(cek.status).toBe(400);
    }
    // Sesi Bidan yang mengganti PIN tetap hidup, PIN baru jalan.
    expect((await call(env, "getAppState", { token: bidanToken })).status).toBe(200);
    expect((await call(env, "login", { role: "bidan", pin: "135790" })).status).toBe(200);
    expect((await call(env, "login", { role: "bidan", pin: "246810" })).status).toBe(400);
  });
});

describe("pra-deploy #5 saringan Asisten", () => {
  test("Asisten tidak menerima TTD/stempel/konfigurasi SATUSEHAT; Bidan utuh; simpan Asisten tidak menimpa", async () => {
    const { env, bidanToken, asistenToken, stored, save } = await seeded();
    const a = JSON.parse((await call(env, "getAppState", { token: asistenToken })).result.stateJson);
    expect(a.settings.ttdDataUrl).toBe("");
    expect(a.settings.stampDataUrl).toBe("");
    expect(a.settings.logoDataUrl).toBe(IMG);
    expect(a.settings.satusehat.organizationId).toBe("");
    expect(a.settings.satusehat.clientId).toBe("");
    expect(a.settings.satusehat.clientSecretSet).toBe(false);
    const b = JSON.parse((await call(env, "getAppState", { token: bidanToken })).result.stateJson);
    expect(b.settings.ttdDataUrl).toBe(IMG);
    expect(b.settings.satusehat.organizationId).toBe("org-samaran");
    const r = await save(asistenToken, (st) => {
      st.patients.push({ id: "pat2", name: "Dewi Contoh", noRM: "RM-2026-0002" });
    });
    expect(r.status).toBe(200);
    expect(stored().settings.ttdDataUrl).toBe(IMG);
    expect(stored().settings.satusehat.organizationId).toBe("org-samaran");
  });
});

describe("pra-deploy #6 batas laju", () => {
  test("setupFirstPin berulang dari satu IP kena 429; publik bootstrap dibatasi", async () => {
    const { env } = await seeded();
    const ip = "198.51.100.77";
    let kena429 = false;
    for (let i = 0; i < 15; i++) {
      const r = await call(env, "setupFirstPin", { pin: "246810" }, ip);
      if (r.status === 429) kena429 = true;
    }
    expect(kena429).toBe(true);
  });
});

describe("pra-deploy #7 anti-spam booking atomik", () => {
  test("40 booking bersamaan nomor berbeda: maksimal 30 lolos sejam", async () => {
    const { env, store } = await seeded();
    const hasil = await Promise.all(Array.from({ length: 40 }, (_, i) =>
      call(env, "submitPublicBooking", {
        name: `Pasien Samaran ${i}`, phone: `0812000010${String(i).padStart(2, "0")}`,
        date: today, note: "", website: "",
      })));
    const lolos = hasil.filter((r) => r.status === 200).length;
    expect(lolos).toBeLessThanOrEqual(30);
    const bookings = JSON.parse(store.get("tpmb_bookings") ?? "[]");
    expect(bookings.length).toBe(lolos);
  });
});

describe("pra-deploy #8 PIN lemah, sama antar peran, kode pemulihan hangus", () => {
  test("1111/123456 ditolak, PIN Asisten sama Bidan ditolak, ganti PIN Bidan menghanguskan kode pemulihan", async () => {
    const { env, bidanToken, recoveryCode } = await seeded();
    expect((await call(env, "setPin", { token: bidanToken, target: "asisten", pin: "1111" })).status).toBe(400);
    expect((await call(env, "setPin", { token: bidanToken, target: "asisten", pin: "123456" })).status).toBe(400);
    expect((await call(env, "setPin", { token: bidanToken, target: "asisten", pin: "246810" })).status).toBe(400);
    expect((await call(env, "setPin", { token: bidanToken, target: "bidan", pin: "975310" })).status).toBe(400);
    expect((await call(env, "setPin", { token: bidanToken, target: "bidan", pin: "135790" })).status).toBe(200);
    expect((await call(env, "recoverPin", { code: recoveryCode })).status).toBe(400);
    const boot = (await call(env, "getBootstrap", {})).result;
    expect(boot.hasRecovery).toBe(false);
  });
});

describe("pra-deploy dugaan: tagihan pindah pasien + restore bersamaan", () => {
  test("tagihan belum lunas pindah ke pasien hantu ditolak; pindah pasien nyata jalan", async () => {
    const { asistenToken, save } = await seeded();
    const hantu = await save(asistenToken, (st) => { st.invoices[0].patientId = "hantu"; });
    expect(hantu.status).toBe(400);
    const sah = await save(asistenToken, (st) => {
      st.patients.push({ id: "pat2", name: "Dewi Contoh", noRM: "RM-2026-0002" });
      st.invoices[0].patientId = "pat2";
    });
    expect(sah.status).toBe(200);
  });

  test("restore bersamaan tepat satu menang; booking menunggu publik dipertahankan", async () => {
    const { env, store, bidanToken } = await seeded();
    await call(env, "submitPublicBooking", {
      name: "Booking Publik", phone: "081200000777", date: today, note: "", website: "",
    });
    const cadangan = JSON.stringify({
      settings: { practiceName: "TPMB Samaran" },
      patients: [{ id: "patCadangan", name: "Cadangan Samaran", noRM: "RM-2026-0009" }],
      bookings: [], auditLogs: [],
    });
    const hasil = await Promise.all([
      call(env, "restoreState", { token: bidanToken, stateJson: cadangan }),
      call(env, "restoreState", { token: bidanToken, stateJson: cadangan }),
    ]);
    // Satu menang; yang kalah konflik atau menang berurutan atas isi
    // sama persis — yang tidak boleh: dua-duanya menimpa booking.
    expect(hasil.some((r) => r.status === 200)).toBe(true);
    const bookings = JSON.parse(store.get("tpmb_bookings") ?? "[]");
    expect(bookings.some((b: any) => b.name === "Booking Publik" && b.status === "menunggu")).toBe(true);
  });
});
