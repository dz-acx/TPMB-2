// Regresi akar INTI TPMB (audit independen 21 Des 2026 malam):
// nomor 1,2,3,4,8,9,15. Data samaran, Worker asli, D1 tiruan
// setia: batch() = satu transaksi, run() tunggal berjeda acak.
import { describe, expect, test } from "bun:test";
import worker from "../src/worker";

const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Makassar" }).format(new Date());
const addDays = (iso: string, days: number) => {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
};
const IMG = "data:image/png;base64,iVBORw0KGgo=";

function baseState(): any {
  return {
    settings: {
      practiceName: "TPMB Samaran", bidanName: "Bidan Samaran",
      sipb: "SIPB-SAMARAN", str: "STR-SAMARAN-123",
      address: "Jalan Samaran", phone: "081200000000", schedule: "Senin-Sabtu",
      logoDataUrl: IMG, ttdDataUrl: IMG, stampDataUrl: IMG,
      tariffs: [{ id: "anc", name: "ANC Samaran", category: "Kehamilan", price: 75000 }],
      satusehat: { environment: "sandbox", organizationId: "org-samaran", clientId: "cid-samaran", practitionerIhs: "ihs-samaran", locationId: "loc-samaran" },
    },
    queueDisplay: { currentCall: null, history: [], speechEnabled: true },
    counters: { noRM: 1, invoice: 0, queueByDate: {} },
    patients: [{ id: "pat1", name: "Siti Samaran", noRM: "RM-2026-0001", nik: "3201234567890001", phone: "081200000001", dob: "2000-01-01", sex: "P" }],
    queues: [{ id: "q1", date: today, number: 1, patientId: "pat1", room: "Ruang Bidan Poli KIA", status: "menunggu", serviceName: "ANC Samaran" }],
    ancRecords: [{ id: "anc1", patientId: "pat1", date: today, hpht: addDays(today, -100), hpl: addDays(today, 180), nextVisitDate: addDays(today, 28), note: "awal" }],
    deliveries: [{ id: "del1", patientId: "pat1", date: today, time: "08:00", deliveryType: "Spontan Normal (APN)", babySex: "P", bb: 3000, pb: 50, note: "awal" }],
    nifasRecords: [{ id: "nif1", patientId: "pat1", date: today, time: "09:00", stage: "KF1", temp: "36.6", note: "awal" }],
    letters: [{ id: "let1", type: "consent", number: "SK/2026/12/001", patientId: "pat1", date: today, extra: "awal" }],
    invoices: [{ id: "inv1", invoiceNo: "INV-20261221-001", patientId: "pat1", date: today, items: [{ name: "ANC Samaran", qty: 1, price: 75000 }], total: 75000, paidAmount: 0, method: "", status: "belum_lunas" }],
  };
}

function fakeEnv(state: any = baseState(), opts: { batch?: boolean; bookings?: any[] } = {}) {
  const store = new Map<string, string>();
  store.set("tpmb_pribadi_state_v1", JSON.stringify(state));
  store.set("tpmb_state_version", "0");
  store.set("tpmb_bookings", JSON.stringify(opts.bookings ?? []));
  store.set("tpmb_audit_logs", "[]");
  store.set("tpmb_auth_pins", "{}");
  const exec = (sql: string, args: unknown[]): number => {
    const a = args.map(String);
    if (sql.includes("INSERT INTO settings (key, value) SELECT")) {
      const [key, value] = a;
      const guards = a.slice(4);
      for (let i = 0; i < guards.length; i += 2) {
        if (store.get(guards[i]!) !== guards[i + 1]) return 0;
      }
      const cur = store.get(key!);
      if (cur !== undefined && cur !== "") return 0;
      store.set(key!, value!);
      return 1;
    }
    if (sql.includes("WHERE settings.value = ''")) {
      const [key, value] = a;
      const cur = store.get(key!);
      if (cur !== undefined && cur !== "") return 0;
      store.set(key!, value!);
      return 1;
    }
    if (sql.startsWith("INSERT")) {
      store.set(a[0]!, a[1]!);
      return 1;
    }
    // UPDATE ... SET value=? WHERE key=? AND value=? [AND EXISTS...]
    const [value, key, expected, ...guards] = a;
    if (store.get(key!) !== expected) return 0;
    for (let i = 0; i < guards.length; i += 2) {
      if (store.get(guards[i]!) !== guards[i + 1]) return 0;
    }
    store.set(key!, value!);
    return 1;
  };
  const DB: any = {
    prepare(sql: string) {
      return {
        _sql: sql,
        _args: [] as unknown[],
        bind(...args: unknown[]) { this._args = args; return this; },
        async first() {
          await new Promise((r) => setTimeout(r, Math.random() * 2));
          const v = store.get(String(this._args[0]));
          return v === undefined ? null : { value: v };
        },
        async run() {
          await new Promise((r) => setTimeout(r, Math.random() * 3));
          return { meta: { changes: exec(sql, this._args) } };
        },
      };
    },
  };
  if (opts.batch !== false) {
    DB.batch = async (stmts: any[]) => {
      await new Promise((r) => setTimeout(r, Math.random() * 3));
      // Satu transaksi: semua pernyataan dieksekusi tanpa jeda.
      return stmts.map((st) => ({ meta: { changes: exec(st._sql, st._args) } }));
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
      "cf-connecting-ip": `10.31.${Math.floor(++ipSeq / 250)}.${ipSeq % 250}`,
    },
    body: JSON.stringify({ action, args }),
  }), env);
  const text = await res.text();
  let json: any = null;
  try { json = JSON.parse(text); } catch { /* abaikan */ }
  return { status: res.status, text, json, result: json?.result, error: json?.error as string | undefined };
}

async function seeded(opts: { batch?: boolean; bookings?: any[]; state?: any } = {}) {
  const { env, store } = fakeEnv(opts.state, opts);
  const setup = await call(env, "setupFirstPin", { pin: "246810" });
  expect(setup.status).toBe(200);
  const bidanToken = setup.result.token as string;
  expect((await call(env, "setPin", { token: bidanToken, target: "asisten", pin: "975310" })).status).toBe(200);
  const asisten = await call(env, "login", { role: "asisten", pin: "975310" });
  const asistenToken = asisten.result.token as string;
  const stored = () => JSON.parse(store.get("tpmb_pribadi_state_v1") || "{}");
  const audit = () => JSON.parse(store.get("tpmb_audit_logs") ?? "[]");
  const bookings = () => JSON.parse(store.get("tpmb_bookings") ?? "[]");
  const save = async (token: string, mutate: (st: any) => void) => {
    const base = (await call(env, "getAppState", { token })).result;
    const st = JSON.parse(base.stateJson);
    mutate(st);
    return call(env, "saveAppState", {
      token, stateJson: JSON.stringify(st),
      baseVersion: base.version, baseHash: base.stateHash,
    });
  };
  const saveArgs = async (token: string, mutate: (st: any) => void) => {
    const base = (await call(env, "getAppState", { token })).result;
    const st = JSON.parse(base.stateJson);
    mutate(st);
    return {
      token, stateJson: JSON.stringify(st),
      baseVersion: base.version, baseHash: base.stateHash,
    };
  };
  return { env, store, bidanToken, asistenToken, stored, audit, bookings, save, saveArgs };
}

describe("akar #1 simpan atomik all-or-nothing", () => {
  test("reset Bidan bersamaan simpan Asisten: pasien suntik tidak bangkit sesudah reset", async () => {
    for (const batch of [true, false]) {
      for (let round = 0; round < 6; round++) {
        const { env, bidanToken, asistenToken, stored, saveArgs } = await seeded({ batch });
        const args = await saveArgs(asistenToken, (st) => {
          st.patients.push({ id: "patSuntik", name: "Suntik Samaran", noRM: "RM-2026-0002" });
        });
        const [simpan, reset] = await Promise.all([
          call(env, "saveAppState", args),
          call(env, "resetData", { token: bidanToken }),
        ]);
        expect(reset.status).toBe(200);
        // Apa pun urutan menangnya, sesudah reset pasien suntik tidak ada.
        expect(JSON.stringify(stored())).not.toContain("patSuntik");
        if (simpan.status !== 200) {
          expect([400, 409]).toContain(simpan.status);
        }
      }
    }
  });

  test("simpan ditolak klinis: tidak ada kunci berubah", async () => {
    const { store, asistenToken, save } = await seeded();
    const keys = ["tpmb_pribadi_state_v1", "tpmb_state_version", "tpmb_bookings", "tpmb_audit_logs"];
    const before = keys.map((k) => store.get(k));
    const r = await save(asistenToken, (st) => {
      st.patients.push({ id: "patJahat", name: "Jahat", noRM: "RM-2026-0001" });
      st.bookings = [{ id: "bkgJahat", status: "dikonfirmasi" }];
      st.auditLogs = [{ id: "aud_jahat", module: "Pasien", action: "Tambah", summary: "karangan" }];
    });
    expect(r.status).toBe(400);
    expect(keys.map((k) => store.get(k))).toEqual(before);
  });

  test("dua simpan bersamaan: yang kalah tidak meninggalkan pasien/audit", async () => {
    const { env, bidanToken, asistenToken, stored, audit, saveArgs } = await seeded();
    const a = await saveArgs(bidanToken, (st) => {
      st.patients.push({ id: "patA", name: "A Samaran", noRM: "RM-2026-0002" });
      st.auditLogs = [{ id: "aud_menang_a", module: "Pasien", action: "Tambah", summary: "A" }];
    });
    const b = await saveArgs(asistenToken, (st) => {
      st.patients.push({ id: "patB", name: "B Samaran", noRM: "RM-2026-0003" });
      st.auditLogs = [{ id: "aud_menang_b", module: "Pasien", action: "Tambah", summary: "B" }];
    });
    const [ra, rb] = await Promise.all([
      call(env, "saveAppState", a), call(env, "saveAppState", b),
    ]);
    expect([ra.status, rb.status].sort()).toEqual([200, 409]);
    const winner = ra.status === 200 ? "patA" : "patB";
    const loser = ra.status === 200 ? "patB" : "patA";
    const ids = stored().patients.map((p: any) => p.id);
    expect(ids).toContain(winner);
    expect(ids).not.toContain(loser);
    const auditIds = audit().map((e: any) => e.id);
    expect(auditIds).not.toContain(ra.status === 200 ? "aud_menang_b" : "aud_menang_a");
  });
});

describe("akar #2 generasi sesi/PIN", () => {
  test("kode pemulihan dari sesi lama bersamaan ganti PIN tidak bisa dipakai", async () => {
    for (let round = 0; round < 5; round++) {
      const { env, bidanToken } = await seeded();
      const [buat, ganti] = await Promise.all([
        call(env, "createRecoveryCode", { token: bidanToken }),
        call(env, "setPin", { token: bidanToken, target: "bidan", pin: "135790" }),
      ]);
      expect(ganti.status).toBe(200);
      if (buat.status === 200) {
        const pakai = await call(env, "recoverPin", { code: buat.result.code });
        expect(pakai.status).toBe(400);
      }
    }
  });

  test("sesi lama sesudah PIN berganti tidak bisa simpan", async () => {
    const { env, bidanToken, asistenToken, stored, saveArgs } = await seeded();
    const args = await saveArgs(asistenToken, (st) => {
      st.patients.push({ id: "patSuntik", name: "Suntik", noRM: "RM-2026-0002" });
    });
    expect((await call(env, "setPin", { token: bidanToken, target: "asisten", pin: "864200" })).status).toBe(200);
    const r = await call(env, "saveAppState", args);
    expect(r.status).toBe(400);
    expect(JSON.stringify(stored())).not.toContain("patSuntik");
  });
});

describe("akar #3 restore validasi penuh", () => {
  test("cadangan pasien hantu/NIK-NoRM dobel/tagihan negatif/booking-audit karangan ditolak utuh", async () => {
    const { env, bidanToken, stored, save } = await seeded();
    void save;
    const base = (await call(env, "getAppState", { token: bidanToken })).result;
    const good = JSON.parse(base.stateJson);
    const cases: [string, (st: any) => void][] = [
      ["pasien tanpa nama", (st) => st.patients.push({ id: "patHantu", name: "", noRM: "RM-2026-0009" })],
      ["NIK dobel", (st) => st.patients.push({ id: "patDup", name: "Dup", noRM: "RM-2026-0009", nik: "3201234567890001" })],
      ["NoRM dobel", (st) => st.patients.push({ id: "patDup", name: "Dup", noRM: "RM-2026-0001" })],
      ["tagihan negatif lunas", (st) => st.invoices.push({ id: "invNeg", invoiceNo: "INV-20261221-009", patientId: "pat1", date: today, items: [{ name: "X", qty: 1, price: -5000 }], total: -5000, paidAmount: -5000, method: "Tunai", status: "lunas" })],
      ["ANC hpl karangan", (st) => st.ancRecords.push({ id: "ancJahat", patientId: "pat1", date: today, hpht: addDays(today, -100), hpl: addDays(today, -50), nextVisitDate: addDays(today, 28) })],
      ["booking karangan", (st) => { st.bookings = [{ id: "bkgJahat", name: "J", phone: "123", date: "bukan", status: "menunggu", servicePrice: -1 }]; }],
      ["audit masa depan", (st) => {
        st.auditLogs = [{ id: "aud_masa_depan", module: "Keamanan", action: "Masuk", summary: "karangan", timestamp: "2999-01-01T00:00:00.000Z", date: "2999-01-01", time: "00:01" }];
        st.patients.push({ id: "patBaru", name: "Baru Samaran", noRM: "RM-2026-0002" });
      }],
    ];
    for (const [label, mutate] of cases) {
      const st = JSON.parse(JSON.stringify(good));
      mutate(st);
      const before = JSON.stringify(stored());
      const r = await call(env, "restoreState", { token: bidanToken, stateJson: JSON.stringify(st) });
      if (label === "audit masa depan") {
        // Restore sah jalan, entri audit masa depan tidak ikut masuk.
        expect(r.status).toBe(200);
        const auditNow = JSON.parse((await call(env, "getAppState", { token: bidanToken })).result.stateJson).auditLogs;
        expect(auditNow.map((e: any) => e.id)).not.toContain("aud_masa_depan");
      } else {
        expect(r.status, label).toBe(400);
        expect(JSON.stringify(stored()), label).toBe(before);
      }
    }
  });

  test("booking publik masuk tengah restore tidak hilang", async () => {
    for (let round = 0; round < 6; round++) {
      const { env, bidanToken, bookings } = await seeded();
      const base = (await call(env, "getAppState", { token: bidanToken })).result;
      const st = JSON.parse(base.stateJson);
      st.patients.push({ id: "patRestore", name: "Restore Samaran", noRM: "RM-2026-0002" });
      const [restore, booking] = await Promise.all([
        call(env, "restoreState", { token: bidanToken, stateJson: JSON.stringify(st) }),
        call(env, "submitPublicBooking", {
          name: "Publik Samaran", phone: `0812000010${round}`, date: addDays(today, 1),
          note: "kontrol", website: "",
        }),
      ]);
      expect(restore.status).toBe(200);
      expect(booking.status).toBe(200);
      expect(bookings().some((b: any) => b.name === "Publik Samaran" && b.status === "menunggu")).toBe(true);
    }
  });
});

describe("akar #4 display publik", () => {
  test("ruangan teks bebas ditolak simpan; display hanya inisial+nomor+status hari ini", async () => {
    const { env, asistenToken, save } = await seeded();
    const jahat = await save(asistenToken, (st) => {
      st.queues[0].room = "Siti Samaran diagnosis rahasia 081200000001";
      st.queueDisplay = { currentCall: { queueId: "q1", calledAt: "08:05", calledTimestamp: Date.now() }, history: [], speechEnabled: true };
    });
    expect(jahat.status).toBe(400);
    const sah = await save(asistenToken, (st) => {
      st.queueDisplay = { currentCall: { queueId: "q1", calledAt: "08:05", calledTimestamp: Date.now() }, history: [], speechEnabled: true };
    });
    expect(sah.status).toBe(200);
    const disp = (await call(env, "getPublicDisplay", { date: addDays(today, -1) })).result;
    expect(disp.date).toBe(today);
    expect(disp.currentCall.number).toBe(1);
    expect(disp.currentCall.initials).toBe("S. S.");
    expect(JSON.stringify(disp)).not.toContain("diagnosis");
    expect(JSON.stringify(disp)).not.toContain("081200000001");
    expect(JSON.stringify(disp)).not.toContain("Siti");
  });

  test("ruangan karangan warisan di data tidak tampil ke publik", async () => {
    const state = baseState();
    state.queues[0].room = "Siti diagnosis 081200000001";
    const { env } = await seeded({ state });
    const disp = (await call(env, "getPublicDisplay", { date: today })).result;
    expect(JSON.stringify(disp)).not.toContain("diagnosis");
    expect(disp.waiting[0].room).toBe("");
    expect(disp.waiting[0].status).toBe("menunggu");
  });
});

describe("akar #8 PIN sama lewat race", () => {
  test("dua ganti PIN bersamaan ke nilai sama: tidak pernah sama antar peran", async () => {
    for (let round = 0; round < 4; round++) {
      const { env, bidanToken } = await seeded();
      const sesi2 = await call(env, "login", { role: "bidan", pin: "246810" });
      const [a, b] = await Promise.all([
        call(env, "setPin", { token: bidanToken, target: "bidan", pin: "112233" }),
        call(env, "setPin", { token: sesi2.result.token, target: "asisten", pin: "112233" }),
      ]);
      expect([a.status, b.status]).toContain(200);
      const loginBidan = await call(env, "login", { role: "bidan", pin: "112233" });
      const loginAsisten = await call(env, "login", { role: "asisten", pin: "112233" });
      expect([loginBidan.status, loginAsisten.status].sort()).toEqual([200, 400]);
    }
  });
});

describe("akar #9 audit server dari perubahan nyata", () => {
  test("konfirmasi booking sah teraudit; tolakan karangan tidak masuk", async () => {
    const booking = {
      id: "bkg1", name: "Publik Samaran", phone: "081200000009", serviceName: "",
      serviceCategory: "", servicePrice: 0, date: addDays(today, 1), time: "",
      note: "kontrol", status: "menunggu", createdAt: new Date().toISOString(),
    };
    const { asistenToken, audit, bookings, save } = await seeded({ bookings: [booking] });
    const konfirmasi = await save(asistenToken, (st) => {
      st.bookings = [{ ...booking, status: "dikonfirmasi" }];
      st.auditLogs = [];
    });
    expect(konfirmasi.status).toBe(200);
    expect(bookings()[0].status).toBe("dikonfirmasi");
    expect(audit().some((e: any) => e.module === "Booking Online" && e.action === "Konfirmasi")).toBe(true);
    const karangan = await save(asistenToken, (st) => {
      st.bookings = [{ ...booking, status: "ditolak" }];
      st.auditLogs = [{ id: "aud_tolak_karangan", module: "Booking Online", action: "Tolak", summary: "ditolak karangan" }];
    });
    expect(karangan.status).toBe(200);
    expect(bookings()[0].status).toBe("dikonfirmasi");
    expect(audit().some((e: any) => e.module === "Booking Online" && e.action === "Tolak")).toBe(false);
    expect(audit().map((e: any) => e.id)).not.toContain("aud_tolak_karangan");
  });

  test("suntik 20 audit per simpan dibatasi; riwayat lama tidak terusir", async () => {
    const { store, asistenToken, audit, save } = await seeded();
    const lama = Array.from({ length: 3 }, (_, i) => ({
      id: `aud_lama_${i}`, module: "Pasien", action: "Tambah", summary: `lama ${i}`,
    }));
    store.set("tpmb_audit_logs", JSON.stringify(lama));
    const sebelum = audit().length;
    const r = await save(asistenToken, (st) => {
      st.patients.push({ id: "patBaru", name: "Baru Samaran", noRM: "RM-2026-0002" });
      st.auditLogs = Array.from({ length: 20 }, (_, i) => ({
        id: `aud_suntik_${i}`, module: "Pasien", action: "Tambah", summary: `suntik ${i}`,
      }));
    });
    expect(r.status).toBe(200);
    const sesudah = audit();
    expect(sesudah.length - sebelum).toBeLessThanOrEqual(6);
    for (const e of lama) expect(sesudah.map((x: any) => x.id)).toContain(e.id);
  });

  test("ANC/persalinan/nifas/surat berubah teraudit server tanpa entri klien", async () => {
    const { asistenToken, audit, save } = await seeded();
    const r = await save(asistenToken, (st) => {
      st.ancRecords[0].note = "diubah";
      st.deliveries[0].note = "diubah";
      st.nifasRecords[0].note = "diubah";
      st.letters[0].extra = "diubah";
      st.auditLogs = [];
    });
    expect(r.status).toBe(200);
    const modules = audit().map((e: any) => e.module);
    for (const m of ["ANC", "Persalinan", "Nifas", "Surat"]) {
      expect(modules, m).toContain(m);
    }
    expect(audit().filter((e: any) => ["ANC", "Persalinan", "Nifas", "Surat"].includes(e.module))
      .every((e: any) => e.actorRole === "asisten")).toBe(true);
  });
});

describe("akar #15 saringan Asisten settings/STR", () => {
  test("STR tidak diterima Asisten; kunci settings karangan dibuang dua peran", async () => {
    const { env, bidanToken, asistenToken, stored, save } = await seeded();
    const stA = JSON.parse((await call(env, "getAppState", { token: asistenToken })).result.stateJson);
    expect(stA.settings.str).toBe("");
    const stB = JSON.parse((await call(env, "getAppState", { token: bidanToken })).result.stateJson);
    expect(stB.settings.str).toBe("STR-SAMARAN-123");
    const rA = await save(asistenToken, (st) => {
      st.settings.str = "STR-KARANGAN";
      st.settings.kunciKarangan = "jahat";
      st.patients.push({ id: "patBaru", name: "Baru Samaran", noRM: "RM-2026-0002" });
    });
    expect(rA.status).toBe(200);
    expect(stored().settings.str).toBe("STR-SAMARAN-123");
    expect(stored().settings.kunciKarangan).toBeUndefined();
    const rB = await save(bidanToken, (st) => {
      st.settings.kunciKarangan = "jahat";
      st.settings.satusehat.kunciKarangan = "jahat";
    });
    expect(rB.status).toBe(200);
    expect(stored().settings.kunciKarangan).toBeUndefined();
    expect(stored().settings.satusehat.kunciKarangan).toBeUndefined();
    expect(stored().settings.str).toBe("STR-SAMARAN-123");
  });
});
