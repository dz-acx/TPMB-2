// 100x property-checker ANC 10T/KSPR (21 Des 2026, lanjutan
// kasir+stok, antrean+jadwal, persalinan+nifas, KB WHO MEC).
// Jalankan: bun test test/property-anc-kspr.test.ts
// Invarian atas logika server ASLI (saveAppState, D1 tiruan,
// data samaran), catatan baru/berubah saja; warisan lama tak
// berubah tidak dikunci:
//   pasien nyata, tanggal kunjungan sah tidak masa depan, jam
//   sah, label K1-K6 saja (tidak dipaksa trimester: K1 bisa
//   di tempat lain, K2/K3 di sini), HPL persis
//   HPHT+280, ukWeeks persis minggu penuh HPHT ke kunjungan,
//   TD/BB/TB/LILA/TFU/DJJ/Hb masuk akal, TT dan protein urine
//   dari pilihan layar, Fe bilangan wajar, checklist 10T hanya
//   dari daftar layar tanpa dobel, faktor KSPR hanya dari daftar
//   layar tanpa dobel, skor KSPR sama 2 + jumlah faktor
//   tersimpan, kelompok KRR/KRT/KRST sesuai skor, kontrol
//   berikutnya tidak sebelum kunjungan, tidak dobel
//   pasien+tanggal, ICD-10 dari daftar 164 kode layar dengan
//   tepat satu utama bila diisi.
// 5.000 kasus acak berbenih tetap: sah wajib diterima, rusak
// wajib ditolak tanpa mengubah isi tersimpan.
import { describe, expect, test } from "bun:test";
import worker from "../src/worker";

const TODAY = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Makassar" }).format(new Date());
const addDays = (iso: string, days: number) => {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
};
const daysBetween = (a: string, b: string) =>
  Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86400000);
const TEN_T = [
  "1. Timbang BB & Ukur TB", "2. Ukur Tekanan Darah",
  "3. Nilai Status Gizi (LILA)", "4. Ukur TFU",
  "5. Tentukan Presentasi & DJJ", "6. Skrining Status Imunisasi TT",
  "7. Pemberian Tablet Fe", "8. Tes Laboratorium (Hb/Goldar/Triple E)",
  "9. Tata Laksana / Penanganan Kasus", "10. Temu Wicara / Konseling",
];
// Cermin KSPR_FACTORS layar (data-ref.ts): label -> skor.
const KSPR: Record<string, number> = {
  "Terlalu muda hamil I (<= 16 tahun)": 4,
  "Terlalu tua hamil I (>= 35 tahun)": 4,
  "Terlalu lambat hamil I, kawin >= 4 tahun": 4,
  "Terlalu lama hamil lagi (>= 10 tahun)": 4,
  "Terlalu cepat hamil lagi (< 2 tahun)": 4,
  "Terlalu banyak anak (4 atau lebih)": 4,
  "Terlalu tua umur >= 35 tahun": 4,
  "Terlalu pendek (TB <= 145 cm)": 4,
  "Pernah gagal kehamilan (abortus/lahir mati)": 4,
  "Pernah melahirkan dengan tarikan tang/vakum, uri dirogoh, atau infus/transfusi": 4,
  "Pernah operasi sesar (SC)": 8,
  "Penyakit pada ibu hamil (Kurang darah/Anemia, Malaria, TBC, Payah jantung, DM, PMS)": 4,
  "Bengkak pada muka/tungkai dan tekanan darah tinggi (Preeklamsia ringan)": 4,
  "Hamil kembar 2 atau lebih (Gemelli)": 4,
  "Hamil kembar air (Hidramnion)": 4,
  "Bayi mati dalam kandungan (IUFD)": 4,
  "Kehamilan lebih bulan (Serotinus >= 42 minggu)": 4,
  "Letak sungsang atau letak lintang": 8,
  "Perdarahan dalam kehamilan ini": 8,
  "Preeklamsia berat / kejang-kejang (Eklamsia)": 8,
};
// Cermin ICD10_LIST layar (164 kode).
const ICD10: Record<string, string> = {
  "Z34.0": "Pengawasan kehamilan normal pertama",
  "Z34.8": "Pengawasan kehamilan normal lainnya",
  "Z34.9": "Pengawasan kehamilan normal, tidak spesifik",
  "Z33": "Kehamilan terkonfirmasi",
  "Z36.9": "Skrining antenatal, tidak spesifik",
  "O20.0": "Abortus iminens",
  "O03.4": "Abortus inkomplit tanpa komplikasi",
  "O03.9": "Abortus komplit atau tidak spesifik tanpa komplikasi",
  "O02.0": "Blighted ovum dan mola nonhidatidosa",
  "O02.1": "Missed abortion / dead conceptus",
  "O00.1": "Kehamilan tuba / ektopik",
  "O00.0": "Kehamilan abdominal",
  "O01.0": "Mola hidatidosa klasik",
  "O01.1": "Mola hidatidosa inkomplit dan parsial",
  "O21.0": "Hiperemesis gravidarum ringan / emesis gravidarum",
  "O21.1": "Hiperemesis gravidarum dengan gangguan metabolik",
  "O08.0": "Infeksi traktus genital dan panggul sesudah abortus, kehamilan ektopik atau mola",
  "O08.1": "Perdarahan lambat atau berlebihan sesudah abortus, kehamilan ektopik atau mola",
  "O08.3": "Syok sesudah abortus, kehamilan ektopik atau mola",
  "O08.5": "Gangguan metabolik sesudah abortus, kehamilan ektopik atau mola",
  "O08.6": "Kerusakan organ dan jaringan panggul sesudah abortus, kehamilan ektopik atau mola",
  "O10.0": "Hipertensi esensial yang sudah ada, menyulitkan kehamilan",
  "O11": "Gangguan hipertensi yang sudah ada dengan proteinuria tumpang tindih",
  "O13": "Hipertensi gestasional tanpa proteinuria bermakna",
  "O14.0": "Preeklamsia sedang",
  "O14.1": "Preeklamsia berat",
  "O14.2": "Sindrom HELLP",
  "O15.0": "Eklamsia pada kehamilan",
  "O22.4": "Hemoroid pada kehamilan",
  "O23.3": "Infeksi bagian lain traktus urinarius pada kehamilan / ISK",
  "O23.5": "Infeksi traktus genital pada kehamilan",
  "O24.3": "Diabetes melitus yang sudah ada, tidak spesifik",
  "O24.4": "Diabetes melitus yang timbul pada kehamilan",
  "O99.2": "Penyakit endokrin, gizi, dan metabolik menyulitkan kehamilan",
  "O25": "Malnutrisi pada kehamilan",
  "O26.2": "Asuhan kehamilan pada abortus berulang",
  "O26.6": "Gangguan hati pada kehamilan, persalinan, dan nifas",
  "O30.0": "Kehamilan kembar dua",
  "O30.1": "Kehamilan kembar tiga",
  "O31.8": "Komplikasi lain khusus kehamilan ganda",
  "O32.1": "Asuhan ibu karena presentasi sungsang",
  "O32.2": "Asuhan ibu karena letak lintang dan oblik",
  "O34.0": "Asuhan ibu karena malformasi kongenital uterus",
  "O34.1": "Asuhan ibu karena tumor korpus uterus",
  "O34.2": "Asuhan ibu karena bekas luka uterus dari operasi sebelumnya",
  "O34.3": "Asuhan ibu karena inkompetensi serviks",
  "O34.8": "Asuhan ibu karena kelainan lain organ panggul",
  "O35.9": "Asuhan ibu karena kelainan atau kerusakan janin yang diduga, tidak spesifik",
  "O36.0": "Asuhan ibu karena isoimunisasi rhesus",
  "O36.2": "Asuhan ibu karena hidrops fetalis",
  "O36.4": "Asuhan ibu karena kematian janin dalam kandungan / IUFD",
  "O36.5": "Asuhan ibu karena pertumbuhan janin buruk / IUGR",
  "O36.6": "Asuhan ibu karena pertumbuhan janin berlebihan / makrosomia",
  "O40": "Polihidramnion",
  "O41.0": "Oligohidramnion",
  "O41.1": "Infeksi kantong dan selaput ketuban / korioamnionitis",
  "O42.2": "Ketuban pecah dini, persalinan ditunda terapi",
  "O42.0": "Ketuban pecah dini, persalinan mulai dalam 24 jam",
  "O42.1": "Ketuban pecah dini, persalinan mulai sesudah 24 jam",
  "O43.2": "Plasenta akreta",
  "O44.1": "Plasenta previa dengan perdarahan",
  "O45.8": "Solusio plasenta lain",
  "O48": "Kehamilan lewat waktu / postterm",
  "O26.9": "Kondisi terkait kehamilan, tidak spesifik",
  "O99.0": "Anemia menyulitkan kehamilan, persalinan, dan nifas",
  "O26.0": "Kenaikan berat badan berlebih pada kehamilan",
  "O26.1": "Kenaikan berat badan rendah pada kehamilan",
  "O47.0": "Persalinan palsu sebelum 37 minggu lengkap",
  "O47.1": "Persalinan palsu pada atau sesudah 37 minggu lengkap",
  "O60.0": "Persalinan prematur tanpa kelahiran",
  "O60.1": "Persalinan prematur dengan kelahiran prematur",
  "O62.0": "Kontraksi uterus primer tidak adekuat",
  "O62.1": "Inersia uterus sekunder",
  "O63.0": "Kala satu memanjang",
  "O63.1": "Kala dua memanjang",
  "O64.0": "Persalinan macet karena rotasi kepala janin tidak lengkap",
  "O64.1": "Persalinan macet karena presentasi sungsang",
  "O65.4": "Persalinan macet karena disproporsi fetopelvik, tidak spesifik",
  "O68.0": "Persalinan menyulitkan karena kelainan denyut jantung janin",
  "O68.2": "Persalinan menyulitkan karena kelainan denyut jantung janin dengan mekonium",
  "O70.0": "Laserasi perineum derajat satu saat persalinan",
  "O70.1": "Laserasi perineum derajat dua saat persalinan",
  "O70.2": "Laserasi perineum derajat tiga saat persalinan",
  "O70.3": "Laserasi perineum derajat empat saat persalinan",
  "O72.0": "Perdarahan kala tiga",
  "O72.1": "Perdarahan pascapersalinan dini lain",
  "O72.2": "Perdarahan pascapersalinan lambat dan sekunder",
  "O73.0": "Plasenta tertahan tanpa perdarahan",
  "O73.1": "Bagian plasenta dan selaput tertahan tanpa perdarahan",
  "O75.7": "Persalinan pervaginam sesudah operasi sesar sebelumnya",
  "O80.0": "Persalinan spontan presentasi kepala",
  "O80.1": "Persalinan spontan presentasi sungsang",
  "O80.8": "Persalinan tunggal spontan lain",
  "O80.9": "Persalinan tunggal spontan, tidak spesifik",
  "O81.4": "Persalinan tunggal dengan vakum",
  "O82.0": "Persalinan sesar elektif",
  "O82.1": "Persalinan sesar darurat",
  "Z37.0": "Hasil persalinan: satu bayi lahir hidup",
  "Z37.1": "Hasil persalinan: satu bayi lahir mati",
  "Z37.2": "Hasil persalinan: kembar, keduanya lahir hidup",
  "Z39.0": "Perawatan dan pemeriksaan segera sesudah melahirkan",
  "Z39.1": "Perawatan dan pemeriksaan ibu menyusui",
  "Z39.2": "Tindak lanjut nifas rutin",
  "O85": "Sepsis nifas",
  "O86.0": "Infeksi luka operasi obstetri",
  "O86.1": "Infeksi lain traktus genital sesudah persalinan",
  "O86.2": "Infeksi traktus urinarius sesudah persalinan",
  "O87.1": "Tromboflebitis vena dalam pada nifas",
  "O90.1": "Dehisensi luka perineum obstetri",
  "O91.0": "Infeksi puting terkait persalinan",
  "O91.1": "Abses payudara terkait persalinan",
  "O91.2": "Mastitis nonpurulen terkait persalinan",
  "O92.1": "Puting retak terkait persalinan",
  "O92.4": "Hipogalaktia",
  "O92.5": "Laktasi terhambat",
  "O92.7": "Gangguan laktasi lain dan tidak spesifik",
  "Z38.0": "Bayi tunggal lahir di fasilitas kesehatan",
  "Z38.1": "Bayi tunggal lahir di luar fasilitas kesehatan",
  "P07.1": "Berat lahir rendah lain",
  "P07.3": "Bayi prematur lain",
  "P08.1": "Bayi besar untuk usia kehamilan lain",
  "P22.1": "Takipnea sementara bayi baru lahir",
  "P36.9": "Sepsis bakteri bayi baru lahir, tidak spesifik",
  "P38": "Omfalitis bayi baru lahir dengan atau tanpa perdarahan ringan",
  "P59.9": "Ikterus neonatorum, tidak spesifik",
  "P70.4": "Hipoglikemia neonatus lain",
  "P92.5": "Kesulitan menyusu pada payudara",
  "Z30.0": "Konseling dan nasihat umum kontrasepsi",
  "Z30.1": "Pemasangan alat kontrasepsi dalam rahim",
  "Z30.2": "Sterilisasi",
  "Z30.4": "Pengawasan pemakaian kontrasepsi",
  "Z30.5": "Pengawasan alat kontrasepsi dalam rahim",
  "Z30.8": "Asuhan kontrasepsi lain",
  "Z30.9": "Asuhan kontrasepsi, tidak spesifik",
  "Z31.6": "Konseling dan nasihat umum prokreasi",
  "N92.1": "Metroragia dan menometroragia",
  "N93.8": "Perdarahan uterus dan vagina abnormal lain yang spesifik",
  "T83.3": "Komplikasi mekanik alat kontrasepsi dalam rahim",
  "Z23": "Kebutuhan imunisasi terhadap penyakit tunggal",
  "Z24.6": "Kebutuhan imunisasi terhadap hepatitis virus",
  "Z25.1": "Kebutuhan imunisasi terhadap influenza",
  "Z27.1": "Kebutuhan imunisasi terhadap difteri, tetanus, dan pertusis kombinasi",
  "Z27.2": "Kebutuhan imunisasi terhadap difteri, tetanus, pertusis, dan tifoid-paratifoid",
  "Z27.3": "Kebutuhan imunisasi terhadap difteri, tetanus, pertusis, dan polio",
  "Z27.4": "Kebutuhan imunisasi terhadap campak, gondongan, dan rubela",
  "Z27.8": "Kebutuhan imunisasi terhadap kombinasi penyakit infeksi lain",
  "Z28.0": "Imunisasi tidak dilakukan karena kontraindikasi",
  "Z00.1": "Pemeriksaan kesehatan rutin anak",
  "Z00.0": "Pemeriksaan medis umum",
  "Z01.4": "Pemeriksaan ginekologi umum",
  "Z12.4": "Skrining khusus neoplasma serviks",
  "Z12.3": "Skrining khusus neoplasma payudara",
  "E45": "Retardasi perkembangan akibat malnutrisi protein-energi",
  "E43": "Malnutrisi protein-energi berat, tidak spesifik",
  "E44.0": "Malnutrisi protein-energi sedang",
  "J06.9": "Infeksi saluran pernapasan akut atas, tidak spesifik",
  "A09": "Diare dan gastroenteritis yang diduga berasal dari infeksi",
  "R50.9": "Demam, tidak spesifik",
  "N76.0": "Vaginitis akut",
  "N72": "Penyakit radang serviks uteri",
  "D50.9": "Anemia defisiensi besi, tidak spesifik",
  "I10": "Hipertensi esensial primer",
  "E11.9": "Diabetes melitus tipe 2 tanpa komplikasi",
  "N39.0": "Infeksi traktus urinarius, lokasi tidak spesifik",
};
const ksprScore = (factors: string[]) =>
  2 + factors.reduce((s, f) => s + (KSPR[f] ?? 0), 0);
const ksprGroup = (score: number) => score >= 12 ? "KRST" : score >= 6 ? "KRT" : "KRR";
const labelForUk = (uk: number) => uk < 14 ? "K1" : uk < 28 ? "K3" : "K4";
function anc(over: any = {}): any {
  const date = over.date ?? TODAY;
  const hpht = over.hpht ?? addDays(/\d{4}-\d{2}-\d{2}/.test(date) && date !== "2026-02-30" ? date : TODAY, -140);
  const uk = Math.floor(daysBetween(hpht, date) / 7);
  const factors = over.ksprFactors ?? [];
  const score = ksprScore(factors);
  return {
    id: "ancX", patientId: "pat1", date, time: "09:00",
    visitLabel: labelForUk(uk), gpa: "G2P1A0", hpht,
    hpl: hpht ? addDays(hpht, 280) : "", ukWeeks: hpht ? String(uk) : "",
    td: "120/80", bbtb: "58 / 156", lila: "24.5", tfu: "20",
    djj: "140", presentasi: "Kepala", tt: "", fe: 30, hb: "11.5",
    proteinUrine: "-", checklist10T: [...TEN_T],
    ksprFactors: factors, ksprScore: score, ksprGroup: ksprGroup(score),
    nextVisitDate: addDays(Number.isNaN(Date.parse(date)) || date === "2026-02-30" ? TODAY : date, 28), note: "",
    icd10: [{ code: "Z34.9", name: "Pengawasan kehamilan normal, tidak spesifik", primary: true }],
    ...over,
  };
}
function baseState(): any {
  const patients: any[] = [
    { id: "pat1", name: "Siti Samaran", noRM: "RM-2026-0001", phone: "081200000001" },
    { id: "pat2", name: "Dewi Contoh", noRM: "RM-2026-0002", phone: "081200000002" },
  ];
  for (let i = 3; i <= 62; i++) {
    patients.push({ id: `ibu${i}`, name: `Ibu Samaran ${i}`, noRM: `RM-2026-${String(i).padStart(4, "0")}`, phone: `0812000000${String(i).padStart(2, "0")}` });
  }
  return {
    settings: {
      practiceName: "TPMB Samaran", bidanName: "Bidan Samaran",
      schedule: "Senin - Sabtu, 08:00 - 20:00", tariffs: [], satusehat: {},
    },
    queueDisplay: { currentCall: null, history: [] },
    counters: { noRM: 62, invoice: 0, queueByDate: {} },
    patients, queues: [], immunizations: [], invoices: [],
    deliveries: [], nifasRecords: [], kbRecords: [],
    ancRecords: [
      // Warisan lama mustahil, tak berubah: tidak boleh mengunci.
      anc({ id: "ancLama", patientId: "hantu", date: "2025-02-30", hpht: "2024-11-01", hpl: "2025-08-08", ukWeeks: "17", ksprScore: 99, ksprGroup: "KRR" }),
      // Warisan belum dinilai: skor kosong, tanpa faktor.
      anc({ id: "ancBelum", patientId: "pat2", date: "2025-06-01", hpht: "2025-01-13", ksprFactors: undefined, ksprScore: "", ksprGroup: "" }),
    ],
    pharmacyBatches: [], stockMovements: [], stockOpnameLogs: [],
  };
}
function fakeEnv(state: any) {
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
          const v = store.get(String(this._args[0]));
          return v === undefined ? null : { value: v };
        },
        async run() {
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
async function call(env: never, action: string, args: Record<string, unknown> = {}) {
  const res = await worker.fetch(new Request("https://uji.local/actions", {
    method: "POST",
    headers: { "content-type": "application/json", origin: "https://uji.local", "cf-connecting-ip": `10.13.${Math.floor(++ipSeq / 250) % 250}.${ipSeq % 250}` },
    body: JSON.stringify({ action, args }),
  }), env);
  const text = await res.text();
  let json: any = null;
  try { json = JSON.parse(text); } catch { /* null */ }
  return { status: res.status, result: json?.result, error: json?.error as string | undefined };
}
function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const LEGACY = new Set(["ancLama", "ancBelum"]);
function checkInvariants(st: any, label: string) {
  const patientIds = new Set(st.patients.map((p: any) => p.id));
  const seen = new Set<string>();
  for (const r of st.ancRecords) {
    if (LEGACY.has(r.id)) continue;
    if (!patientIds.has(r.patientId)) throw new Error(`${label}: ANC pasien hantu ${r.id}`);
    if (!(r.date <= TODAY)) throw new Error(`${label}: ANC masa depan ${r.id} ${r.date}`);
    if (r.hpht) {
      if (r.hpl !== addDays(r.hpht, 280)) throw new Error(`${label}: HPL bukan HPHT+280 ${r.id}`);
      const uk = Math.floor(daysBetween(r.hpht, r.date) / 7);
      if (Number(r.ukWeeks) !== uk) throw new Error(`${label}: UK ${r.ukWeeks} != ${uk} ${r.id}`);
      if (!["K1", "K2", "K3", "K4", "K5", "K6"].includes(r.visitLabel)) {
        throw new Error(`${label}: label ${r.visitLabel} bukan K1-K6 ${r.id}`);
      }
    } else if (r.hpl || r.ukWeeks) {
      throw new Error(`${label}: tanpa HPHT tapi HPL/UK terisi ${r.id}`);
    }
    for (const t of r.checklist10T) {
      if (!TEN_T.includes(t)) throw new Error(`${label}: 10T karangan ${t} ${r.id}`);
    }
    if (new Set(r.checklist10T).size !== r.checklist10T.length) throw new Error(`${label}: 10T dobel ${r.id}`);
    for (const f of r.ksprFactors) {
      if (!(f in KSPR)) throw new Error(`${label}: faktor KSPR karangan ${f} ${r.id}`);
    }
    if (new Set(r.ksprFactors).size !== r.ksprFactors.length) throw new Error(`${label}: faktor KSPR dobel ${r.id}`);
    const score = ksprScore(r.ksprFactors);
    if (r.ksprScore !== score) throw new Error(`${label}: skor KSPR ${r.ksprScore} != ${score} ${r.id}`);
    if (r.ksprGroup !== ksprGroup(score)) throw new Error(`${label}: kelompok KSPR ${r.ksprGroup} != ${ksprGroup(score)} ${r.id}`);
    if (r.nextVisitDate && r.nextVisitDate < r.date) throw new Error(`${label}: kontrol sebelum kunjungan ${r.id}`);
    const primaries = (r.icd10 ?? []).filter((c: any) => c.primary).length;
    if ((r.icd10 ?? []).length && primaries !== 1) throw new Error(`${label}: ICD utama ${primaries} ${r.id}`);
    const k = `${r.patientId}|${r.date}`;
    if (seen.has(k)) throw new Error(`${label}: ANC dobel ${k}`);
    seen.add(k);
  }
}

describe("100x property ANC 10T/KSPR, 5000 kasus acak", () => {
  test("invarian pegang, operasi rusak ditolak utuh, warisan lama tidak mengunci", async () => {
    const { env, store } = fakeEnv(baseState());
    const setup = await call(env, "setupFirstPin", { pin: "246810" });
    expect(setup.status).toBe(200);
    const token = setup.result.token as string;
    const rnd = mulberry32(20261225);
    const pick = <T,>(xs: T[]) => xs[Math.floor(rnd() * xs.length)] as T;
    const int = (lo: number, hi: number) => lo + Math.floor(rnd() * (hi - lo + 1));
    let version: unknown = null, hash: unknown = null;
    const refresh = async () => {
      const base = (await call(env, "getAppState", { token })).result;
      version = base.version; hash = base.stateHash;
      return JSON.parse(base.stateJson);
    };
    let st = await refresh();
    let accepted = 0, rejected = 0;
    const save = async (mutate: (s: any) => void) => {
      const beforeRaw = store.get("tpmb_pribadi_state_v1");
      const next = JSON.parse(JSON.stringify(st));
      mutate(next);
      next.auditLogs = [];
      const r = await call(env, "saveAppState", { token, stateJson: JSON.stringify(next), baseVersion: version, baseHash: hash });
      if (r.status === 200) {
        accepted++;
        st = await refresh();
        checkInvariants(st, `kasus terima #${accepted}`);
      } else {
        rejected++;
        if (store.get("tpmb_pribadi_state_v1") !== beforeRaw) throw new Error("penolakan mengubah isi tersimpan");
      }
      return r;
    };
    const pastiTolak = async (label: string, mutate: (s: any) => void) => {
      const r = await save(mutate);
      if (r.status === 200) throw new Error(`kasus pasti diterima: ${label}`);
    };
    const pastiTerima = async (label: string, mutate: (s: any) => void) => {
      const r = await save(mutate);
      if (r.status !== 200) throw new Error(`kasus pasti ditolak: ${label}: ${r.error}`);
    };
    let seq = 0;
    // Catatan sah unik: pasien bergilir, tanggal mundur bergilir.
    const sah = (over: any = {}) => {
      seq++;
      const date = over.date ?? addDays(TODAY, -seq);
      return anc({ id: `aS${seq}`, patientId: `ibu${3 + (seq % 60)}`, date, ...over });
    };

    // Warisan lama: edit catatan saja tetap jalan.
    await pastiTerima("edit note warisan mustahil", (s) => {
      s.ancRecords.find((r: any) => r.id === "ancLama").note = "koreksi catatan";
    });
    await pastiTerima("edit note warisan belum dinilai", (s) => {
      s.ancRecords.find((r: any) => r.id === "ancBelum").note = "koreksi catatan";
    });
    // Rusak satu sisi.
    await pastiTolak("pasien hantu", (s) => s.ancRecords.unshift(anc({ id: "aP1", patientId: "hantu" })));
    await pastiTolak("tanggal masa depan", (s) => s.ancRecords.unshift(sah({ date: addDays(TODAY, 1) })));
    await pastiTolak("tanggal rusak", (s) => s.ancRecords.unshift(sah({ date: "2026-02-30" })));
    await pastiTolak("jam rusak", (s) => s.ancRecords.unshift(sah({ time: "25:99" })));
    await pastiTolak("label karangan", (s) => s.ancRecords.unshift(sah({ visitLabel: "K9" })));
    await pastiTolak("label kosong", (s) => s.ancRecords.unshift(sah({ visitLabel: "" })));
    // Label dilonggarkan (pemilik 21 Des 2026): K1 bisa di tempat
    // lain, K2/K3 di sini; K1 terlambat trimester 2/3 diterima.
    // sah() bawaan UK 20 minggu (trimester 2).
    await pastiTerima("label K1 di trimester 2", (s) => s.ancRecords.unshift(sah({ visitLabel: "K1" })));
    await pastiTerima("label K2 tanpa K1 lokal trimester 2", (s) => s.ancRecords.unshift(sah({ visitLabel: "K2" })));
    await pastiTerima("label K6 di trimester 2", (s) => s.ancRecords.unshift(sah({ visitLabel: "K6" })));
    await pastiTolak("HPHT sesudah kunjungan", (s) => s.ancRecords.unshift(sah({ hpht: addDays(TODAY, 7) })));
    await pastiTolak("HPL salah", (s) => {
      const r = sah(); r.hpl = addDays(r.hpl, 1); s.ancRecords.unshift(r);
    });
    await pastiTolak("UK dinaikkan", (s) => s.ancRecords.unshift(sah({ ukWeeks: "30" })));
    await pastiTolak("UK diturunkan", (s) => s.ancRecords.unshift(sah({ ukWeeks: "5" })));
    await pastiTolak("UK mustahil lewat 45 minggu", (s) => {
      const date = addDays(TODAY, -10);
      s.ancRecords.unshift(anc({ id: "aP2", patientId: "ibu10", date, hpht: addDays(date, -322), visitLabel: "K6" }));
    });
    await pastiTolak("tanpa HPHT tapi HPL diisi", (s) => s.ancRecords.unshift(sah({ hpht: "", hpl: "2027-03-01", ukWeeks: "" })));
    await pastiTolak("TD terbalik", (s) => s.ancRecords.unshift(sah({ td: "80/120" })));
    await pastiTolak("BB/TB mustahil", (s) => s.ancRecords.unshift(sah({ bbtb: "5 / 300" })));
    await pastiTolak("LILA mustahil", (s) => s.ancRecords.unshift(sah({ lila: "99" })));
    await pastiTolak("TFU mustahil", (s) => s.ancRecords.unshift(sah({ tfu: "99" })));
    await pastiTolak("DJJ mustahil", (s) => s.ancRecords.unshift(sah({ djj: "20" })));
    await pastiTolak("Hb mustahil", (s) => s.ancRecords.unshift(sah({ hb: "99" })));
    await pastiTolak("Fe negatif", (s) => s.ancRecords.unshift(sah({ fe: -5 })));
    await pastiTolak("TT karangan", (s) => s.ancRecords.unshift(sah({ tt: "TT9" })));
    await pastiTolak("protein urine karangan", (s) => s.ancRecords.unshift(sah({ proteinUrine: "+9" })));
    await pastiTolak("GPA karangan", (s) => s.ancRecords.unshift(sah({ gpa: "hamil" })));
    await pastiTolak("10T karangan", (s) => s.ancRecords.unshift(sah({ checklist10T: [...TEN_T, "11. Karangan"] })));
    await pastiTolak("10T dobel", (s) => s.ancRecords.unshift(sah({ checklist10T: [TEN_T[0], TEN_T[0]] })));
    await pastiTolak("faktor KSPR karangan", (s) => s.ancRecords.unshift(sah({ ksprFactors: ["Faktor karangan"] })));
    await pastiTolak("faktor KSPR dobel", (s) => {
      const f = Object.keys(KSPR)[0];
      s.ancRecords.unshift(sah({ ksprFactors: [f, f], ksprScore: 10, ksprGroup: "KRT" }));
    });
    // Skor disamarkan: faktor berat, skor ditulis rendah.
    await pastiTolak("skor KSPR disamarkan jadi 2", (s) => s.ancRecords.unshift(sah({
      ksprFactors: ["Pernah operasi sesar (SC)", "Perdarahan dalam kehamilan ini"],
      ksprScore: 2, ksprGroup: "KRR",
    })));
    await pastiTolak("kelompok KSPR disamarkan", (s) => s.ancRecords.unshift(sah({
      ksprFactors: ["Pernah operasi sesar (SC)", "Perdarahan dalam kehamilan ini"],
      ksprScore: 18, ksprGroup: "KRR",
    })));
    await pastiTolak("tanpa faktor catatan baru skor diisi", (s) => {
      const r = sah(); delete r.ksprFactors; s.ancRecords.unshift(r);
    });
    await pastiTolak("kontrol sebelum kunjungan", (s) => {
      const r = sah(); r.nextVisitDate = addDays(r.date, -1); s.ancRecords.unshift(r);
    });
    await pastiTolak("ICD karangan", (s) => s.ancRecords.unshift(sah({
      icd10: [{ code: "X99.9", name: "Karangan", primary: true }],
    })));
    await pastiTolak("ICD nama tidak cocok kode", (s) => s.ancRecords.unshift(sah({
      icd10: [{ code: "Z34.9", name: "Nama lain", primary: true }],
    })));
    await pastiTolak("ICD dua utama", (s) => s.ancRecords.unshift(sah({
      icd10: [
        { code: "Z34.9", name: "Pengawasan kehamilan normal, tidak spesifik", primary: true },
        { code: "O99.0", name: "Anemia menyulitkan kehamilan, persalinan, dan nifas", primary: true },
      ],
    })));
    await pastiTolak("ICD tanpa utama", (s) => s.ancRecords.unshift(sah({
      icd10: [{ code: "Z34.9", name: "Pengawasan kehamilan normal, tidak spesifik", primary: false }],
    })));
    await pastiTolak("ICD dobel kode", (s) => s.ancRecords.unshift(sah({
      icd10: [
        { code: "Z34.9", name: "Pengawasan kehamilan normal, tidak spesifik", primary: true },
        { code: "Z34.9", name: "Pengawasan kehamilan normal, tidak spesifik", primary: false },
      ],
    })));

    // Sah: batas UK persis, label K longgar, skor persis.
    const ukRec = (ukDays: number, label: string) => {
      const date = addDays(TODAY, -seq - 400);
      seq++;
      return anc({
        id: `aU${seq}`, patientId: `ibu${3 + (seq % 60)}`, date,
        hpht: addDays(date, -ukDays), visitLabel: label,
      });
    };
    await pastiTerima("UK 13 minggu K1", (s) => s.ancRecords.unshift(ukRec(13 * 7 + 6, "K1")));
    await pastiTerima("UK 14 minggu K1 terlambat", (s) => s.ancRecords.unshift(ukRec(14 * 7, "K1")));
    await pastiTerima("UK 14 minggu K2 tanpa K1 lokal", (s) => s.ancRecords.unshift(ukRec(14 * 7, "K2")));
    await pastiTerima("UK 27 minggu K3", (s) => s.ancRecords.unshift(ukRec(27 * 7 + 6, "K3")));
    await pastiTerima("UK 28 minggu K3", (s) => s.ancRecords.unshift(ukRec(28 * 7, "K3")));
    await pastiTerima("UK 30 minggu K1 terlambat trimester 3", (s) => s.ancRecords.unshift(ukRec(30 * 7, "K1")));
    await pastiTerima("UK 30 minggu K2 K1 di tempat lain", (s) => s.ancRecords.unshift(ukRec(30 * 7, "K2")));
    await pastiTerima("UK 10 minggu K3 tanpa K1 K2 lokal", (s) => s.ancRecords.unshift(ukRec(10 * 7, "K3")));
    await pastiTerima("UK 28 minggu K6", (s) => s.ancRecords.unshift(ukRec(28 * 7, "K6")));
    await pastiTerima("UK 42 minggu serotinus K6", (s) => s.ancRecords.unshift(ukRec(42 * 7, "K6")));
    await pastiTerima("tanpa HPHT HPL UK kosong", (s) => s.ancRecords.unshift(sah({
      hpht: "", hpl: "", ukWeeks: "", visitLabel: "K1",
    })));
    await pastiTerima("ICD kosong tetap bisa simpan", (s) => s.ancRecords.unshift(sah({ icd10: [] })));
    await pastiTerima("10T sebagian", (s) => s.ancRecords.unshift(sah({ checklist10T: TEN_T.slice(0, 3) })));
    await pastiTerima("10T kosong", (s) => s.ancRecords.unshift(sah({ checklist10T: [] })));

    // Sapu faktor KSPR tunggal: skor dan kelompok wajib cocok.
    for (const [factor, points] of Object.entries(KSPR)) {
      await pastiTerima(`faktor ${factor}`, (s) => s.ancRecords.unshift(sah({ ksprFactors: [factor] })));
      await pastiTolak(`faktor ${factor} skor dikurangi`, (s) => s.ancRecords.unshift(sah({
        ksprFactors: [factor], ksprScore: 2 + points - 4, ksprGroup: ksprGroup(2 + points - 4),
      })));
    }
    // Sapu 10T tunggal.
    for (const t of TEN_T) {
      await pastiTerima(`10T ${t}`, (s) => s.ancRecords.unshift(sah({ checklist10T: [t] })));
    }
    // Dobel pasien+tanggal.
    const first = sah();
    await pastiTerima("catatan pertama untuk dobel", (s) => s.ancRecords.unshift(first));
    await pastiTolak("ANC dobel pasien tanggal", (s) => s.ancRecords.unshift(
      anc({ id: "aDup", patientId: first.patientId, date: first.date, hpht: first.hpht }),
    ));
    // Edit satu kolom catatan sah jadi rusak.
    await pastiTolak("edit skor saja diturunkan", (s) => {
      s.ancRecords.find((x: any) => x.id === first.id).ksprScore = 99;
    });
    await pastiTolak("edit TFU saja mustahil", (s) => {
      s.ancRecords.find((x: any) => x.id === first.id).tfu = "99";
    });
    await pastiTolak("edit tanggal saja masa depan", (s) => {
      s.ancRecords.find((x: any) => x.id === first.id).date = addDays(TODAY, 2);
    });
    await pastiTolak("edit checklist saja karangan", (s) => {
      s.ancRecords.find((x: any) => x.id === first.id).checklist10T = ["11. Karangan"];
    });
    await pastiTolak("edit ICD saja karangan", (s) => {
      s.ancRecords.find((x: any) => x.id === first.id).icd10 =
        [{ code: "X99.9", name: "Karangan", primary: true }];
    });
    await pastiTolak("edit faktor saja tanpa skor", (s) => {
      s.ancRecords.find((x: any) => x.id === first.id).ksprFactors =
        ["Pernah operasi sesar (SC)"];
    });
    await pastiTolak("edit TD saja terbalik", (s) => {
      s.ancRecords.find((x: any) => x.id === first.id).td = "80/120";
    });
    await pastiTolak("edit kontrol saja sebelum kunjungan", (s) => {
      const r = s.ancRecords.find((x: any) => x.id === first.id);
      r.nextVisitDate = addDays(r.date, -1);
    });
    await pastiTolak("edit hapus faktor skor dikosongkan", (s) => {
      const r = s.ancRecords.find((x: any) => x.id === first.id);
      delete r.ksprFactors; r.ksprScore = ""; r.ksprGroup = "";
    });
    // Sapu 164 kode ICD layar sebagai diagnosis utama.
    for (const [code, name] of Object.entries(ICD10)) {
      await pastiTerima(`ICD ${code}`, (s) => s.ancRecords.unshift(sah({
        icd10: [{ code, name, primary: true }],
      })));
    }
    await pastiTerima("edit TFU sah", (s) => {
      s.ancRecords.find((x: any) => x.id === first.id).tfu = "21";
    });

    const CASES = Number(process.env.PROPERTY_CASES ?? 5000);
    const used = new Set<string>(st.ancRecords
      .map((r: any) => `${r.patientId}|${r.date}`));
    const factorNames = Object.keys(KSPR);
    const icdPool = [
      { code: "Z34.0", name: "Pengawasan kehamilan normal pertama" },
      { code: "Z34.8", name: "Pengawasan kehamilan normal lainnya" },
      { code: "Z34.9", name: "Pengawasan kehamilan normal, tidak spesifik" },
      { code: "O99.0", name: "Anemia menyulitkan kehamilan, persalinan, dan nifas" },
      { code: "O14.0", name: "Preeklamsia sedang" },
    ];
    for (let i = 0; i < CASES; i++) {
      const kind = int(0, 9);
      if (kind <= 6) {
        const patientId = pick(["pat1", "pat2", `ibu${int(3, 62)}`]);
        let date = addDays(TODAY, -int(0, 900));
        let guard = 0;
        while (used.has(`${patientId}|${date}`) && guard++ < 60) date = addDays(TODAY, -int(0, 900));
        if (used.has(`${patientId}|${date}`)) continue;
        const ukDays = int(0, 308);
        const uk = Math.floor(ukDays / 7);
        const factors = factorNames.filter(() => rnd() < 0.08);
        const icd = pick(icdPool);
        const rec = anc({
          id: `anc${i}`, patientId, date, hpht: addDays(date, -ukDays),
          visitLabel: pick(["K1", "K2", "K3", "K4", "K5", "K6"]),
          ksprFactors: factors,
          checklist10T: TEN_T.filter(() => rnd() < 0.8),
          td: (() => { const sys = int(100, 150); return `${sys}/${int(60, sys - 20)}`; })(),
          bbtb: `${int(40, 90)} / ${int(145, 170)}`,
          lila: String(int(20, 35)), tfu: String(Math.min(45, uk + int(0, 4))),
          djj: uk < 12 ? "" : String(int(120, 160)),
          tt: pick(["", "TT1", "TT2", "TT3", "TT4", "TT5"]),
          fe: int(0, 90), hb: String(int(9, 14)),
          proteinUrine: pick(["-", "+1", "+2", "+3"]),
          nextVisitDate: addDays(date, int(0, 42)),
          icd10: [{ ...icd, primary: true }],
        });
        const rusak = int(0, 13);
        let wajibTolak = false;
        if (rusak === 1) { rec.ksprScore = rec.ksprScore + 4; wajibTolak = true; }
        if (rusak === 2) { rec.patientId = "hantu"; wajibTolak = true; }
        if (rusak === 3) { rec.date = addDays(TODAY, int(1, 60)); wajibTolak = true; }
        if (rusak === 4) { rec.hpl = addDays(rec.hpl, pick([-7, 7])); wajibTolak = true; }
        if (rusak === 5) { rec.ukWeeks = String(Number(rec.ukWeeks) + 3); wajibTolak = true; }
        if (rusak === 6) { rec.ksprFactors = [...rec.ksprFactors, "Faktor karangan"]; wajibTolak = true; }
        if (rusak === 7) { rec.td = "80/120"; wajibTolak = true; }
        if (rusak === 8) { rec.checklist10T = [...rec.checklist10T, "11. Karangan"]; wajibTolak = true; }
        if (rusak === 9) { rec.visitLabel = pick(["K9", "K0", "", "k1"]); wajibTolak = true; }
        if (rusak === 10) { rec.icd10 = [{ code: "X99.9", name: "Karangan", primary: true }]; wajibTolak = true; }
        if (rusak === 11) { rec.djj = "20"; wajibTolak = true; }
        if (rusak === 12) { rec.nextVisitDate = addDays(rec.date, -int(1, 30)); wajibTolak = true; }
        const r = await save((s) => s.ancRecords.unshift(rec));
        if (wajibTolak && r.status === 200) throw new Error(`kasus ${i}: ANC rusak ${rusak} diterima`);
        if (!wajibTolak) {
          if (r.status !== 200) throw new Error(`kasus ${i}: ANC sah ditolak: ${r.error}`);
          used.add(`${rec.patientId}|${rec.date}`);
        }
      } else if (kind === 7) {
        const target = pick(st.ancRecords.filter((r: any) => !LEGACY.has(r.id)));
        const r = await save((s) => s.ancRecords.unshift({ ...JSON.parse(JSON.stringify(target)), id: `ancDup${i}` }));
        if (r.status === 200) throw new Error(`kasus ${i}: ANC dobel diterima`);
      } else if (kind === 8) {
        const target = pick(st.ancRecords.filter((r: any) => !LEGACY.has(r.id)));
        const rusak = rnd() < 0.5;
        const r = await save((s) => {
          s.ancRecords.find((x: any) => x.id === target.id).tfu = rusak ? "99" : String(int(15, 40));
        });
        if (rusak && r.status === 200) throw new Error(`kasus ${i}: edit TFU mustahil diterima`);
        if (!rusak && r.status !== 200) throw new Error(`kasus ${i}: edit TFU sah ditolak: ${r.error}`);
      } else {
        const target = pick(st.ancRecords);
        const r = await save((s) => {
          s.ancRecords.find((x: any) => x.id === target.id).note = `catatan ${i}`;
        });
        if (r.status !== 200) throw new Error(`kasus ${i}: edit note ditolak: ${r.error}`);
      }
    }
    console.log(`property ANC KSPR: terima=${accepted} tolak=${rejected} anc=${st.ancRecords.length}`);
    expect(accepted).toBeGreaterThan(CASES / 10);
    expect(rejected).toBeGreaterThan(CASES / 10);
  }, 300000);
});
