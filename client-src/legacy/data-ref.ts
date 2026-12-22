// @ts-nocheck
// Port setia dari aplikasi TPMB Pribadi (agy) berkas data-ref.js — lihat DATA-PLAN.md.
// Data Referensi Klinis TPMB Pribadi
window.TPMB_REF = (function () {
  // ICD-10 pelayanan TPMB. Kode penyulit ANC per trimester mengikuti
  // Lampiran Terminologi ANC SATUSEHAT yang dibaca 20 Des 2026:
  // https://satusehat.kemkes.go.id/platform/docs/id/terminology/lampiran-terminologi/anc/
  // Kelompok lain memakai ICD-10 WHO untuk persalinan, nifas/BBL, KB,
  // imunisasi, anak, dan keluhan umum yang memang dilayani TPMB. Ini daftar
  // pilihan klinis, bukan pengganti penilaian bidan: kode bawaan tiap menu
  // selalu bisa dihapus atau diganti, dan catatan harian tetap boleh
  // tersimpan tanpa kode.
  const ICD10_LIST = [
    { code: 'Z34.0', name: 'Pengawasan kehamilan normal pertama', group: 'ANC normal' },
    { code: 'Z34.8', name: 'Pengawasan kehamilan normal lainnya', group: 'ANC normal' },
    { code: 'Z34.9', name: 'Pengawasan kehamilan normal, tidak spesifik', group: 'ANC normal' },
    { code: 'Z33', name: 'Kehamilan terkonfirmasi', group: 'ANC normal' },
    { code: 'Z36.9', name: 'Skrining antenatal, tidak spesifik', group: 'ANC normal' },
    { code: 'O20.0', name: 'Abortus iminens', group: 'Penyulit ANC', trimester: '1' },
    { code: 'O03.4', name: 'Abortus inkomplit tanpa komplikasi', group: 'Penyulit ANC', trimester: '1' },
    { code: 'O03.9', name: 'Abortus komplit atau tidak spesifik tanpa komplikasi', group: 'Penyulit ANC', trimester: '1' },
    { code: 'O02.0', name: 'Blighted ovum dan mola nonhidatidosa', group: 'Penyulit ANC', trimester: '1' },
    { code: 'O02.1', name: 'Missed abortion / dead conceptus', group: 'Penyulit ANC', trimester: '1' },
    { code: 'O00.1', name: 'Kehamilan tuba / ektopik', group: 'Penyulit ANC', trimester: '1' },
    { code: 'O00.0', name: 'Kehamilan abdominal', group: 'Penyulit ANC', trimester: '1' },
    { code: 'O01.0', name: 'Mola hidatidosa klasik', group: 'Penyulit ANC', trimester: '1' },
    { code: 'O01.1', name: 'Mola hidatidosa inkomplit dan parsial', group: 'Penyulit ANC', trimester: '1' },
    { code: 'O21.0', name: 'Hiperemesis gravidarum ringan / emesis gravidarum', group: 'Penyulit ANC', trimester: '1' },
    { code: 'O21.1', name: 'Hiperemesis gravidarum dengan gangguan metabolik', group: 'Penyulit ANC', trimester: '1' },
    { code: 'O08.0', name: 'Infeksi traktus genital dan panggul sesudah abortus, kehamilan ektopik atau mola', group: 'Penyulit ANC', trimester: '1' },
    { code: 'O08.1', name: 'Perdarahan lambat atau berlebihan sesudah abortus, kehamilan ektopik atau mola', group: 'Penyulit ANC', trimester: '1' },
    { code: 'O08.3', name: 'Syok sesudah abortus, kehamilan ektopik atau mola', group: 'Penyulit ANC', trimester: '1' },
    { code: 'O08.5', name: 'Gangguan metabolik sesudah abortus, kehamilan ektopik atau mola', group: 'Penyulit ANC', trimester: '1' },
    { code: 'O08.6', name: 'Kerusakan organ dan jaringan panggul sesudah abortus, kehamilan ektopik atau mola', group: 'Penyulit ANC', trimester: '1' },
    { code: 'O10.0', name: 'Hipertensi esensial yang sudah ada, menyulitkan kehamilan', group: 'Penyulit ANC', trimester: '2-3' },
    { code: 'O11', name: 'Gangguan hipertensi yang sudah ada dengan proteinuria tumpang tindih', group: 'Penyulit ANC', trimester: '2-3' },
    { code: 'O13', name: 'Hipertensi gestasional tanpa proteinuria bermakna', group: 'Penyulit ANC', trimester: '2-3' },
    { code: 'O14.0', name: 'Preeklamsia sedang', group: 'Penyulit ANC', trimester: '2-3' },
    { code: 'O14.1', name: 'Preeklamsia berat', group: 'Penyulit ANC', trimester: '2-3' },
    { code: 'O14.2', name: 'Sindrom HELLP', group: 'Penyulit ANC', trimester: '2-3' },
    { code: 'O15.0', name: 'Eklamsia pada kehamilan', group: 'Penyulit ANC', trimester: '2-3' },
    { code: 'O22.4', name: 'Hemoroid pada kehamilan', group: 'Penyulit ANC', trimester: '2-3' },
    { code: 'O23.3', name: 'Infeksi bagian lain traktus urinarius pada kehamilan / ISK', group: 'Penyulit ANC', trimester: '2-3' },
    { code: 'O23.5', name: 'Infeksi traktus genital pada kehamilan', group: 'Penyulit ANC', trimester: '2-3' },
    { code: 'O24.3', name: 'Diabetes melitus yang sudah ada, tidak spesifik', group: 'Penyulit ANC', trimester: '2-3' },
    { code: 'O24.4', name: 'Diabetes melitus yang timbul pada kehamilan', group: 'Penyulit ANC', trimester: '2-3' },
    { code: 'O99.2', name: 'Penyakit endokrin, gizi, dan metabolik menyulitkan kehamilan', group: 'Penyulit ANC', trimester: '2-3' },
    { code: 'O25', name: 'Malnutrisi pada kehamilan', group: 'Penyulit ANC', trimester: '2-3' },
    { code: 'O26.2', name: 'Asuhan kehamilan pada abortus berulang', group: 'Penyulit ANC', trimester: '2-3' },
    { code: 'O26.6', name: 'Gangguan hati pada kehamilan, persalinan, dan nifas', group: 'Penyulit ANC', trimester: '2-3' },
    { code: 'O30.0', name: 'Kehamilan kembar dua', group: 'Penyulit ANC', trimester: '2-3' },
    { code: 'O30.1', name: 'Kehamilan kembar tiga', group: 'Penyulit ANC', trimester: '2-3' },
    { code: 'O31.8', name: 'Komplikasi lain khusus kehamilan ganda', group: 'Penyulit ANC', trimester: '2-3' },
    { code: 'O32.1', name: 'Asuhan ibu karena presentasi sungsang', group: 'Penyulit ANC', trimester: '2-3' },
    { code: 'O32.2', name: 'Asuhan ibu karena letak lintang dan oblik', group: 'Penyulit ANC', trimester: '2-3' },
    { code: 'O34.0', name: 'Asuhan ibu karena malformasi kongenital uterus', group: 'Penyulit ANC', trimester: '2-3' },
    { code: 'O34.1', name: 'Asuhan ibu karena tumor korpus uterus', group: 'Penyulit ANC', trimester: '2-3' },
    { code: 'O34.2', name: 'Asuhan ibu karena bekas luka uterus dari operasi sebelumnya', group: 'Penyulit ANC', trimester: '2-3' },
    { code: 'O34.3', name: 'Asuhan ibu karena inkompetensi serviks', group: 'Penyulit ANC', trimester: '2-3' },
    { code: 'O34.8', name: 'Asuhan ibu karena kelainan lain organ panggul', group: 'Penyulit ANC', trimester: '2-3' },
    { code: 'O35.9', name: 'Asuhan ibu karena kelainan atau kerusakan janin yang diduga, tidak spesifik', group: 'Penyulit ANC', trimester: '2-3' },
    { code: 'O36.0', name: 'Asuhan ibu karena isoimunisasi rhesus', group: 'Penyulit ANC', trimester: '2-3' },
    { code: 'O36.2', name: 'Asuhan ibu karena hidrops fetalis', group: 'Penyulit ANC', trimester: '2-3' },
    { code: 'O36.4', name: 'Asuhan ibu karena kematian janin dalam kandungan / IUFD', group: 'Penyulit ANC', trimester: '2-3' },
    { code: 'O36.5', name: 'Asuhan ibu karena pertumbuhan janin buruk / IUGR', group: 'Penyulit ANC', trimester: '2-3' },
    { code: 'O36.6', name: 'Asuhan ibu karena pertumbuhan janin berlebihan / makrosomia', group: 'Penyulit ANC', trimester: '2-3' },
    { code: 'O40', name: 'Polihidramnion', group: 'Penyulit ANC', trimester: '2-3' },
    { code: 'O41.0', name: 'Oligohidramnion', group: 'Penyulit ANC', trimester: '2-3' },
    { code: 'O41.1', name: 'Infeksi kantong dan selaput ketuban / korioamnionitis', group: 'Penyulit ANC', trimester: '2-3' },
    { code: 'O42.2', name: 'Ketuban pecah dini, persalinan ditunda terapi', group: 'Penyulit ANC', trimester: '2-3' },
    { code: 'O42.0', name: 'Ketuban pecah dini, persalinan mulai dalam 24 jam', group: 'Penyulit ANC', trimester: '2-3' },
    { code: 'O42.1', name: 'Ketuban pecah dini, persalinan mulai sesudah 24 jam', group: 'Penyulit ANC', trimester: '2-3' },
    { code: 'O43.2', name: 'Plasenta akreta', group: 'Penyulit ANC', trimester: '2-3' },
    { code: 'O44.1', name: 'Plasenta previa dengan perdarahan', group: 'Penyulit ANC', trimester: '2-3' },
    { code: 'O45.8', name: 'Solusio plasenta lain', group: 'Penyulit ANC', trimester: '2-3' },
    { code: 'O48', name: 'Kehamilan lewat waktu / postterm', group: 'Penyulit ANC', trimester: '2-3' },
    { code: 'O26.9', name: 'Kondisi terkait kehamilan, tidak spesifik', group: 'Penyulit ANC', trimester: '2-3' },
    { code: 'O99.0', name: 'Anemia menyulitkan kehamilan, persalinan, dan nifas', group: 'Penyulit ANC' },
    { code: 'O26.0', name: 'Kenaikan berat badan berlebih pada kehamilan', group: 'Penyulit ANC' },
    { code: 'O26.1', name: 'Kenaikan berat badan rendah pada kehamilan', group: 'Penyulit ANC' },
    { code: 'O47.0', name: 'Persalinan palsu sebelum 37 minggu lengkap', group: 'Penyulit ANC' },
    { code: 'O47.1', name: 'Persalinan palsu pada atau sesudah 37 minggu lengkap', group: 'Penyulit ANC' },
    { code: 'O60.0', name: 'Persalinan prematur tanpa kelahiran', group: 'Persalinan' },
    { code: 'O60.1', name: 'Persalinan prematur dengan kelahiran prematur', group: 'Persalinan' },
    { code: 'O62.0', name: 'Kontraksi uterus primer tidak adekuat', group: 'Persalinan' },
    { code: 'O62.1', name: 'Inersia uterus sekunder', group: 'Persalinan' },
    { code: 'O63.0', name: 'Kala satu memanjang', group: 'Persalinan' },
    { code: 'O63.1', name: 'Kala dua memanjang', group: 'Persalinan' },
    { code: 'O64.0', name: 'Persalinan macet karena rotasi kepala janin tidak lengkap', group: 'Persalinan' },
    { code: 'O64.1', name: 'Persalinan macet karena presentasi sungsang', group: 'Persalinan' },
    { code: 'O65.4', name: 'Persalinan macet karena disproporsi fetopelvik, tidak spesifik', group: 'Persalinan' },
    { code: 'O68.0', name: 'Persalinan menyulitkan karena kelainan denyut jantung janin', group: 'Persalinan' },
    { code: 'O68.2', name: 'Persalinan menyulitkan karena kelainan denyut jantung janin dengan mekonium', group: 'Persalinan' },
    { code: 'O70.0', name: 'Laserasi perineum derajat satu saat persalinan', group: 'Persalinan' },
    { code: 'O70.1', name: 'Laserasi perineum derajat dua saat persalinan', group: 'Persalinan' },
    { code: 'O70.2', name: 'Laserasi perineum derajat tiga saat persalinan', group: 'Persalinan' },
    { code: 'O70.3', name: 'Laserasi perineum derajat empat saat persalinan', group: 'Persalinan' },
    { code: 'O72.0', name: 'Perdarahan kala tiga', group: 'Persalinan' },
    { code: 'O72.1', name: 'Perdarahan pascapersalinan dini lain', group: 'Persalinan' },
    { code: 'O72.2', name: 'Perdarahan pascapersalinan lambat dan sekunder', group: 'Persalinan' },
    { code: 'O73.0', name: 'Plasenta tertahan tanpa perdarahan', group: 'Persalinan' },
    { code: 'O73.1', name: 'Bagian plasenta dan selaput tertahan tanpa perdarahan', group: 'Persalinan' },
    { code: 'O75.7', name: 'Persalinan pervaginam sesudah operasi sesar sebelumnya', group: 'Persalinan' },
    { code: 'O80.0', name: 'Persalinan spontan presentasi kepala', group: 'Persalinan' },
    { code: 'O80.1', name: 'Persalinan spontan presentasi sungsang', group: 'Persalinan' },
    { code: 'O80.8', name: 'Persalinan tunggal spontan lain', group: 'Persalinan' },
    { code: 'O80.9', name: 'Persalinan tunggal spontan, tidak spesifik', group: 'Persalinan' },
    { code: 'O81.4', name: 'Persalinan tunggal dengan vakum', group: 'Persalinan' },
    { code: 'O82.0', name: 'Persalinan sesar elektif', group: 'Persalinan' },
    { code: 'O82.1', name: 'Persalinan sesar darurat', group: 'Persalinan' },
    { code: 'Z37.0', name: 'Hasil persalinan: satu bayi lahir hidup', group: 'Persalinan' },
    { code: 'Z37.1', name: 'Hasil persalinan: satu bayi lahir mati', group: 'Persalinan' },
    { code: 'Z37.2', name: 'Hasil persalinan: kembar, keduanya lahir hidup', group: 'Persalinan' },
    { code: 'Z39.0', name: 'Perawatan dan pemeriksaan segera sesudah melahirkan', group: 'Nifas' },
    { code: 'Z39.1', name: 'Perawatan dan pemeriksaan ibu menyusui', group: 'Nifas' },
    { code: 'Z39.2', name: 'Tindak lanjut nifas rutin', group: 'Nifas' },
    { code: 'O85', name: 'Sepsis nifas', group: 'Nifas' },
    { code: 'O86.0', name: 'Infeksi luka operasi obstetri', group: 'Nifas' },
    { code: 'O86.1', name: 'Infeksi lain traktus genital sesudah persalinan', group: 'Nifas' },
    { code: 'O86.2', name: 'Infeksi traktus urinarius sesudah persalinan', group: 'Nifas' },
    { code: 'O87.1', name: 'Tromboflebitis vena dalam pada nifas', group: 'Nifas' },
    { code: 'O90.1', name: 'Dehisensi luka perineum obstetri', group: 'Nifas' },
    { code: 'O91.0', name: 'Infeksi puting terkait persalinan', group: 'Nifas' },
    { code: 'O91.1', name: 'Abses payudara terkait persalinan', group: 'Nifas' },
    { code: 'O91.2', name: 'Mastitis nonpurulen terkait persalinan', group: 'Nifas' },
    { code: 'O92.1', name: 'Puting retak terkait persalinan', group: 'Nifas' },
    { code: 'O92.4', name: 'Hipogalaktia', group: 'Nifas' },
    { code: 'O92.5', name: 'Laktasi terhambat', group: 'Nifas' },
    { code: 'O92.7', name: 'Gangguan laktasi lain dan tidak spesifik', group: 'Nifas' },
    { code: 'Z38.0', name: 'Bayi tunggal lahir di fasilitas kesehatan', group: 'Bayi baru lahir' },
    { code: 'Z38.1', name: 'Bayi tunggal lahir di luar fasilitas kesehatan', group: 'Bayi baru lahir' },
    { code: 'P07.1', name: 'Berat lahir rendah lain', group: 'Bayi baru lahir' },
    { code: 'P07.3', name: 'Bayi prematur lain', group: 'Bayi baru lahir' },
    { code: 'P08.1', name: 'Bayi besar untuk usia kehamilan lain', group: 'Bayi baru lahir' },
    { code: 'P22.1', name: 'Takipnea sementara bayi baru lahir', group: 'Bayi baru lahir' },
    { code: 'P36.9', name: 'Sepsis bakteri bayi baru lahir, tidak spesifik', group: 'Bayi baru lahir' },
    { code: 'P38', name: 'Omfalitis bayi baru lahir dengan atau tanpa perdarahan ringan', group: 'Bayi baru lahir' },
    { code: 'P59.9', name: 'Ikterus neonatorum, tidak spesifik', group: 'Bayi baru lahir' },
    { code: 'P70.4', name: 'Hipoglikemia neonatus lain', group: 'Bayi baru lahir' },
    { code: 'P92.5', name: 'Kesulitan menyusu pada payudara', group: 'Bayi baru lahir' },
    { code: 'Z30.0', name: 'Konseling dan nasihat umum kontrasepsi', group: 'KB' },
    { code: 'Z30.1', name: 'Pemasangan alat kontrasepsi dalam rahim', group: 'KB' },
    { code: 'Z30.2', name: 'Sterilisasi', group: 'KB' },
    { code: 'Z30.4', name: 'Pengawasan pemakaian kontrasepsi', group: 'KB' },
    { code: 'Z30.5', name: 'Pengawasan alat kontrasepsi dalam rahim', group: 'KB' },
    { code: 'Z30.8', name: 'Asuhan kontrasepsi lain', group: 'KB' },
    { code: 'Z30.9', name: 'Asuhan kontrasepsi, tidak spesifik', group: 'KB' },
    { code: 'Z31.6', name: 'Konseling dan nasihat umum prokreasi', group: 'KB' },
    { code: 'N92.1', name: 'Metroragia dan menometroragia', group: 'KB dan ginekologi' },
    { code: 'N93.8', name: 'Perdarahan uterus dan vagina abnormal lain yang spesifik', group: 'KB dan ginekologi' },
    { code: 'T83.3', name: 'Komplikasi mekanik alat kontrasepsi dalam rahim', group: 'KB' },
    { code: 'Z23', name: 'Kebutuhan imunisasi terhadap penyakit tunggal', group: 'Imunisasi' },
    { code: 'Z24.6', name: 'Kebutuhan imunisasi terhadap hepatitis virus', group: 'Imunisasi' },
    { code: 'Z25.1', name: 'Kebutuhan imunisasi terhadap influenza', group: 'Imunisasi' },
    { code: 'Z27.1', name: 'Kebutuhan imunisasi terhadap difteri, tetanus, dan pertusis kombinasi', group: 'Imunisasi' },
    { code: 'Z27.2', name: 'Kebutuhan imunisasi terhadap difteri, tetanus, pertusis, dan tifoid-paratifoid', group: 'Imunisasi' },
    { code: 'Z27.3', name: 'Kebutuhan imunisasi terhadap difteri, tetanus, pertusis, dan polio', group: 'Imunisasi' },
    { code: 'Z27.4', name: 'Kebutuhan imunisasi terhadap campak, gondongan, dan rubela', group: 'Imunisasi' },
    { code: 'Z27.8', name: 'Kebutuhan imunisasi terhadap kombinasi penyakit infeksi lain', group: 'Imunisasi' },
    { code: 'Z28.0', name: 'Imunisasi tidak dilakukan karena kontraindikasi', group: 'Imunisasi' },
    { code: 'Z00.1', name: 'Pemeriksaan kesehatan rutin anak', group: 'Anak dan umum' },
    { code: 'Z00.0', name: 'Pemeriksaan medis umum', group: 'Anak dan umum' },
    { code: 'Z01.4', name: 'Pemeriksaan ginekologi umum', group: 'KB dan ginekologi' },
    { code: 'Z12.4', name: 'Skrining khusus neoplasma serviks', group: 'KB dan ginekologi' },
    { code: 'Z12.3', name: 'Skrining khusus neoplasma payudara', group: 'KB dan ginekologi' },
    { code: 'E45', name: 'Retardasi perkembangan akibat malnutrisi protein-energi', group: 'Anak dan umum' },
    { code: 'E43', name: 'Malnutrisi protein-energi berat, tidak spesifik', group: 'Anak dan umum' },
    { code: 'E44.0', name: 'Malnutrisi protein-energi sedang', group: 'Anak dan umum' },
    { code: 'J06.9', name: 'Infeksi saluran pernapasan akut atas, tidak spesifik', group: 'Anak dan umum' },
    { code: 'A09', name: 'Diare dan gastroenteritis yang diduga berasal dari infeksi', group: 'Anak dan umum' },
    { code: 'R50.9', name: 'Demam, tidak spesifik', group: 'Anak dan umum' },
    { code: 'N76.0', name: 'Vaginitis akut', group: 'KB dan ginekologi' },
    { code: 'N72', name: 'Penyakit radang serviks uteri', group: 'KB dan ginekologi' },
    { code: 'D50.9', name: 'Anemia defisiensi besi, tidak spesifik', group: 'Anak dan umum' },
    { code: 'I10', name: 'Hipertensi esensial primer', group: 'Anak dan umum' },
    { code: 'E11.9', name: 'Diabetes melitus tipe 2 tanpa komplikasi', group: 'Anak dan umum' },
    { code: 'N39.0', name: 'Infeksi traktus urinarius, lokasi tidak spesifik', group: 'Anak dan umum' }
  ];

  // Kartu Skor Poedji Rochjati (Skor awal ibu hamil = 2)
  const KSPR_FACTORS = [
    { id: 'f1', group: 'Kelompok I (Ada Potensi Gawat Obstetri)', label: 'Terlalu muda hamil I (<= 16 tahun)', score: 4 },
    { id: 'f2', group: 'Kelompok I (Ada Potensi Gawat Obstetri)', label: 'Terlalu tua hamil I (>= 35 tahun)', score: 4 },
    { id: 'f3', group: 'Kelompok I (Ada Potensi Gawat Obstetri)', label: 'Terlalu lambat hamil I, kawin >= 4 tahun', score: 4 },
    { id: 'f4', group: 'Kelompok I (Ada Potensi Gawat Obstetri)', label: 'Terlalu lama hamil lagi (>= 10 tahun)', score: 4 },
    { id: 'f5', group: 'Kelompok I (Ada Potensi Gawat Obstetri)', label: 'Terlalu cepat hamil lagi (< 2 tahun)', score: 4 },
    { id: 'f6', group: 'Kelompok I (Ada Potensi Gawat Obstetri)', label: 'Terlalu banyak anak (4 atau lebih)', score: 4 },
    { id: 'f7', group: 'Kelompok I (Ada Potensi Gawat Obstetri)', label: 'Terlalu tua umur >= 35 tahun', score: 4 },
    { id: 'f8', group: 'Kelompok I (Ada Potensi Gawat Obstetri)', label: 'Terlalu pendek (TB <= 145 cm)', score: 4 },
    { id: 'f9', group: 'Kelompok I (Ada Potensi Gawat Obstetri)', label: 'Pernah gagal kehamilan (abortus/lahir mati)', score: 4 },
    { id: 'f10', group: 'Kelompok I (Ada Potensi Gawat Obstetri)', label: 'Pernah melahirkan dengan tarikan tang/vakum, uri dirogoh, atau infus/transfusi', score: 4 },
    { id: 'f11', group: 'Kelompok I (Ada Potensi Gawat Obstetri)', label: 'Pernah operasi sesar (SC)', score: 8 },
    { id: 'f12', group: 'Kelompok II (Ada Gawat Obstetri)', label: 'Penyakit pada ibu hamil (Kurang darah/Anemia, Malaria, TBC, Payah jantung, DM, PMS)', score: 4 },
    { id: 'f13', group: 'Kelompok II (Ada Gawat Obstetri)', label: 'Bengkak pada muka/tungkai dan tekanan darah tinggi (Preeklamsia ringan)', score: 4 },
    { id: 'f14', group: 'Kelompok II (Ada Gawat Obstetri)', label: 'Hamil kembar 2 atau lebih (Gemelli)', score: 4 },
    { id: 'f15', group: 'Kelompok II (Ada Gawat Obstetri)', label: 'Hamil kembar air (Hidramnion)', score: 4 },
    { id: 'f16', group: 'Kelompok II (Ada Gawat Obstetri)', label: 'Bayi mati dalam kandungan (IUFD)', score: 4 },
    { id: 'f17', group: 'Kelompok II (Ada Gawat Obstetri)', label: 'Kehamilan lebih bulan (Serotinus >= 42 minggu)', score: 4 },
    { id: 'f18', group: 'Kelompok II (Ada Gawat Obstetri)', label: 'Letak sungsang atau letak lintang', score: 8 },
    { id: 'f19', group: 'Kelompok III (Ada Gawat Darurat Obstetri)', label: 'Perdarahan dalam kehamilan ini', score: 8 },
    { id: 'f20', group: 'Kelompok III (Ada Gawat Darurat Obstetri)', label: 'Preeklamsia berat / kejang-kejang (Eklamsia)', score: 8 }
  ];

  // Pertanyaan Skrining WHO MEC (Ya/Tidak)
  const WHO_MEC_QUESTIONS = [
    { id: 'hipertensi_berat', label: 'Tekanan darah >= 160/100 mmHg atau hipertensi dengan penyakit vaskular?' },
    { id: 'hipertensi_sedang', label: 'Tekanan darah 140-159 / 90-99 mmHg?' },
    { id: 'menyusui_6mgg', label: 'Sedang menyusui eksklusif usia bayi < 6 minggu?' },
    { id: 'menyusui_6bln', label: 'Sedang menyusui usia bayi 6 minggu – 6 bulan?' },
    { id: 'kanker_payudara', label: 'Memiliki riwayat atau sedang menderita kanker payudara aktif?' },
    { id: 'dvt_stroke', label: 'Memiliki riwayat trombosis vena dalam (DVT), emboli paru, stroke, atau penyakit jantung iskemik?' },
    { id: 'migrain_aura', label: 'Mengalami sakit kepala migrain dengan aura?' },
    { id: 'perokok_35', label: 'Merokok dan berusia >= 35 tahun?' },
    { id: 'perdarahan_abnormal', label: 'Mengalami perdarahan pervaginam yang belum jelas penyebabnya?' },
    { id: 'pid_infeksi', label: 'Sedang mengalami infeksi panggul (PID) atau servisitis purulen?' },
    { id: 'hamil_dicurigai', label: 'Dicurigai atau dipastikan sedang hamil saat ini?' }
  ];

  function evaluateWhoMec(method, ans) {
    let maxCat = 1;
    const reasons = [];
    const setCat = (cat, msg) => {
      if (cat > maxCat) maxCat = cat;
      reasons.push(`Kat ${cat}: ${msg}`);
    };

    if (ans.hamil_dicurigai && method !== 'Kondom') {
      setCat(4, 'Diduga/dipastikan hamil: tunda kontrasepsi selain kondom.');
    }

    if (method === 'Pil Kombinasi' || method === 'Suntik 1 Bulan') {
      if (ans.menyusui_6mgg) setCat(4, 'Menyusui < 6 minggu kontraindikasi estrogen.');
      else if (ans.menyusui_6bln) setCat(3, 'Menyusui 6 minggu–6 bulan dapat mengurangi produksi ASI.');
      if (ans.hipertensi_berat) setCat(4, 'Hipertensi >= 160/100 mmHg kontraindikasi metode kombinasi.');
      else if (ans.hipertensi_sedang) setCat(3, 'Hipertensi 140-159/90-99 mmHg berisiko kardiovaskular.');
      if (ans.dvt_stroke) setCat(4, 'Riwayat DVT/stroke/jantung iskemik kontraindikasi estrogen.');
      if (ans.migrain_aura) setCat(4, 'Migrain dengan aura meningkatkan risiko stroke.');
      if (ans.perokok_35) setCat(3, 'Perokok usia >= 35 tahun berisiko tromboemboli.');
      if (ans.kanker_payudara) setCat(4, 'Kanker payudara aktif kontraindikasi hormonal.');
    } else if (method === 'Suntik 3 Bulan' || method === 'Pil Progestin' || method === 'Implan') {
      if (ans.kanker_payudara) setCat(4, 'Kanker payudara aktif kontraindikasi hormonal progestin.');
      if (ans.dvt_stroke && method === 'Suntik 3 Bulan') setCat(3, 'Riwayat stroke/penyakit jantung iskemik perlu pertimbangan khusus untuk DMPA.');
      if (ans.hipertensi_berat && method === 'Suntik 3 Bulan') setCat(3, 'Hipertensi >= 160/100 mmHg: pertimbangkan Implan/Pil Progestin/IUD.');
      if (ans.perdarahan_abnormal) setCat(3, 'Perdarahan pervaginam belum jelas penyebabnya: evaluasi dulu.');
      if (ans.menyusui_6mgg && method === 'Suntik 3 Bulan') setCat(3, 'DMPA < 6 minggu pascasalin (WHO MEC Kat 3).');
    } else if (method === 'IUD / AKDR') {
      if (ans.pid_infeksi) setCat(4, 'PID atau servisitis purulen kontraindikasi pemasangan IUD.');
      if (ans.perdarahan_abnormal) setCat(4, 'Perdarahan pervaginam abnormal belum terdiagnosis.');
    }

    const labels = {
      1: 'Kategori 1: Aman digunakan tanpa pembatasan',
      2: 'Kategori 2: Dapat digunakan (manfaat melebihi risiko)',
      3: 'Kategori 3: Tidak dianjurkan (risiko umumnya melebihi manfaat)',
      4: 'Kategori 4: Kontraindikasi mutlak (JANGAN digunakan)'
    };

    const alternatives = [];
    if (maxCat >= 3) {
      if (!ans.pid_infeksi && !ans.perdarahan_abnormal && !ans.hamil_dicurigai) alternatives.push('IUD / AKDR Copper T');
      if (!ans.kanker_payudara && !ans.hamil_dicurigai && !ans.perdarahan_abnormal) alternatives.push('Implan / Pil Progestin');
      alternatives.push('Kondom');
    }

    return {
      category: maxCat,
      label: labels[maxCat],
      reasons,
      alternatives
    };
  }

  // KPSP Terstruktur (sample 6-9 pertanyaan standar per kelompok umur)
  const KPSP_DATA = {
    '3': [
      'Pada waktu bayi telentang, apakah masing-masing lengan dan tungkai bergerak dengan mudah?',
      'Pada waktu bayi telentang, apakah ia melihat dan menatap wajah Anda?',
      'Apakah bayi dapat mengeluarkan suara-suara lain (ngoceh) di samping menangis?',
      'Pada waktu bayi telentang, apakah ia dapat mengikuti gerakan Anda dengan menggerakkan kepalanya dari kanan/kiri ke tengah?',
      'Pada waktu bayi telentang, apakah ia dapat mengikuti gerakan Anda dengan menggerakkan kepalanya dari satu sisi hampir sampai ke sisi yang lain?',
      'Apakah bayi dapat tersenyum ketika Anda tersenyum kepadanya atau mengajaknya bicara?',
      'Pada waktu bayi tengkurap di alas yang datar, apakah ia dapat mengangkat kepalanya seperti gambar menegakkan kepala 45 derajat?',
      'Apakah bayi suka tertawa keras walau tidak digelitik atau diraba-raba?',
      'Apakah bayi dapat membalas tersenyum ketika Anda bicara kepadanya tanpa menyentuhnya?',
      'Apakah bayi dapat memegang mainan yang diletakkan di tangannya selama beberapa detik?'
    ],
    '6': [
      'Pada waktu bayi telentang, apakah ia dapat mengikuti gerakan benda ke kanan dan ke kiri secara penuh?',
      'Apakah bayi dapat mempertahankan posisi kepala dalam keadaan tegak dan stabil saat didudukkan?',
      'Sentuhkan pensil pada punggung tangan/ujung jari bayi, apakah bayi dapat menggenggam pensil itu selama beberapa detik?',
      'Ketika bayi telungkup di alas datar, apakah ia dapat mengangkat dada dengan kedua lengannya sebagai penyangga?',
      'Apakah bayi pernah mengeluarkan suara gembira bernada tinggi atau memekik tetapi bukan menangis?',
      'Apakah bayi pernah berbalik paling sedikit dua kali, dari telentang ke telungkup atau sebaliknya?',
      'Pernahkah Anda melihat bayi tersenyum ketika melihat mainan yang lucu atau gambar yang menarik?',
      'Dapatkah bayi mengarahkan matanya pada benda kecil sebesar kacang?',
      'Dapatkah bayi meraih mainan yang diletakkan agak jauh namun masih dalam jangkauan tangannya?',
      'Pada posisi duduk dengan bantuan, apakah bayi dapat meraih benda di depannya?'
    ],
    '9': [
      'Pada posisi bayi telentang, pegang kedua tangannya lalu tarik perlahan ke posisi duduk. Dapatkah bayi mempertahankan lehernya secara kaku?',
      'Pernahkah Anda melihat bayi memindahkan mainan atau kue kering dari satu tangan ke tangan yang lain?',
      'Tarik perhatian bayi dengan memperlihatkan benda kecil/kismis di atas meja. Dapatkah bayi memungut benda itu dengan ibu jari dan jari telunjuknya?',
      'Apakah bayi dapat duduk sendiri tanpa bersandar selama minimal 60 detik?',
      'Apakah bayi pernah mengeluarkan suara "ma-ma", "da-da", atau "ta-ta" (babbling)?',
      'Jika Anda mengangkat bayi melalui ketiaknya ke posisi berdiri, dapatkah ia menyangga sebagian berat badannya dengan kedua kaki?',
      'Dapatkah bayi mengambil dua kubus/benda kecil, satu di masing-masing tangan secara bersamaan?',
      'Apakah bayi menunjukkan reaksi cemas atau menoleh mencari Anda ketika berada di dekat orang asing?',
      'Apakah bayi menoleh ke arah sumber suara lembut yang dibunyikan di belakang telinganya?',
      'Apakah bayi sudah dapat bermain "cilukba" bersama Anda?'
    ],
    '12': [
      'Jika Anda bersembunyi di belakang sesuatu/di pojok, lalu muncul dan menghilang secara berulang, apakah bayi mencari Anda atau mengharapkan Anda muncul kembali?',
      'Letakkan pensil di telapak tangan bayi. Apakah ia dapat mengambil benda kecil dengan ujung ibu jari dan jari telunjuk?',
      'Apakah bayi dapat berdiri sendiri tanpa berpegangan selama kira-kira 5 detik atau lebih?',
      'Apakah bayi dapat berdiri sendiri tanpa berpegangan selama 30 detik atau lebih?',
      'Tanpa bimbingan, apakah bayi dapat mempertemukan dua kubus kecil yang dipegangnya?',
      'Apakah bayi dapat mengucapkan paling sedikit 1-2 kata yang bermakna (misal "mama", "papa", "dada")?',
      'Apakah bayi dapat mengerti perintah sederhana disertai gerakan tangan, misalnya "sini" atau "dadah"?',
      'Apakah bayi dapat berjalan dengan berpegangan pada perabotan/tangan Anda?',
      'Apakah bayi dapat minum dari cangkir/gelas yang Anda pegangi?',
      'Apakah bayi suka meniru gerakan sederhana seperti bertepuk tangan?'
    ],
    '18': [
      'Tanpa bantuan, apakah anak dapat bertepuk tangan atau melambaikan tangan?',
      'Apakah anak dapat mengatakan minimal 3-6 kata yang mempunyai arti selain "mama" dan "papa"?',
      'Apakah anak dapat berjalan mundur 5 langkah atau lebih tanpa kehilangan keseimbangan?',
      'Apakah anak dapat berjalan naik tangga sambil berpegangan pada satu tangan Anda?',
      'Apakah anak dapat menumpuk 2 buah kubus tanpa jatuh?',
      'Apakah anak dapat menunjuk apa yang diinginkannya tanpa menangis atau merengek?',
      'Apakah anak dapat minum dari cangkir/gelas sendiri tanpa banyak tumpah?',
      'Apakah anak dapat meniru Anda melakukan pekerjaan rumah tangga sederhana (menyapu, mengelap)?',
      'Apakah anak dapat mencoret-coret kertas secara spontan jika diberi pensil/krayon?',
      'Apakah anak dapat berjalan sendiri di seluruh ruangan tanpa sering terjatuh?'
    ],
    '24': [
      'Jika Anda sedang melakukan pekerjaan rumah tangga, apakah anak meniru apa yang Anda lakukan?',
      'Apakah anak dapat meletakkan 1 buah kubus di atas kubus lainnya hingga membentuk menara 4 kubus?',
      'Apakah anak dapat mengucapkan paling sedikit 2 kata yang dirangkai secara spontan (misal "mau minum", "mama makan")?',
      'Apakah anak dapat menendang bola kecil ke depan tanpa berpegangan?',
      'Apakah anak dapat menunjuk minimal 1 bagian tubuhnya saat ditanya (misal mata, hidung, mulut)?',
      'Apakah anak dapat menunjuk minimal 2 gambar benda yang Anda sebutkan namanya di buku?',
      'Apakah anak dapat membuka pakaiannya sendiri seperti celana atau baju berkancing terbuka?',
      'Apakah anak dapat makan sendiri menggunakan sendok tanpa banyak tumpah?',
      'Apakah anak dapat naik tangga sendiri dengan berpegangan pada pegangan tangga?',
      'Apakah anak dapat mengikuti 2 perintah sederhana sekaligus (misal "ambil bola lalu berikan ke ibu")?'
    ],
    '36': [
      'Apakah anak dapat menyusun menara dari 6 atau 8 buah kubus tanpa jatuh?',
      'Apakah anak dapat mengayuh sepeda roda tiga sejauh sedikitnya 3 meter?',
      'Setelah makan, apakah anak mencuci dan mengeringkan tangannya dengan baik sehingga Anda tidak perlu mengulanginya?',
      'Apakah anak dapat mengenakan celana panjang, kemeja, baju atau kaos kaki tanpa dibantu (kecuali mengancingkan)?',
      'Dapatkah anak menyebutkan nama, umur, dan jenis kelaminnya dengan benar?',
      'Apakah anak dapat berbicara menggunakan kalimat yang terdiri dari 3-4 kata atau lebih?',
      'Dapatkah anak berdiri dengan satu kaki selama paling sedikit 1-2 detik tanpa berpegangan?',
      'Dapatkah anak menggambar garis lurus ke bawah meniru contoh Anda?',
      'Apakah anak dapat menyebutkan minimal 2 warna dengan benar?',
      'Apakah anak dapat melompat dengan kedua kaki terangkat bersamaan?'
    ],
    '48': [
      'Dapatkah anak mengancingkan bajunya atau pakaian boneka sendiri?',
      'Apakah anak dapat menyebut 4 warna atau lebih dengan benar?',
      'Dapatkah anak berdiri pada satu kaki tanpa berpegangan selama 5 detik atau lebih?',
      'Dapatkah anak melompat dengan satu kaki beberapa kali tanpa berpegangan?',
      'Dapatkah anak menggambar lingkaran meniru contoh yang Anda buat?',
      'Dapatkah anak menggambar tanda silang (+) meniru contoh Anda?',
      'Apakah anak dapat bercerita tentang pengalamannya sehingga orang lain mengerti?',
      'Apakah anak dapat bermain bersama teman sebayanya dan mengikuti aturan permainan sederhana?',
      'Dapatkah anak menghitung sampai 5 atau lebih dengan menunjuk benda satu per satu?',
      'Apakah anak dapat menangkap bola besar yang dilemparkan dari jarak sekitar 1 meter?'
    ],
    '60': [
      'Dapatkah anak melompat-lompat dengan satu kaki secara bergantian (skipping)?',
      'Dapatkah anak menggambar orang yang terdiri dari sedikitnya 3-6 bagian tubuh (kepala, badan, tangan, kaki)?',
      'Dapatkah anak menggambar segi empat meniru contoh Anda?',
      'Apakah anak dapat mengerti arti kata berlawanan (misal: "Kalau es dingin, api itu...")?',
      'Apakah anak dapat menyebutkan kegunaan dari 3 benda (misal: sendok, kursi, pensil)?',
      'Apakah anak dapat berpakaian lengkap sendiri tanpa bantuan?',
      'Apakah anak dapat menggosok gigi sendiri tanpa dibantu?',
      'Apakah anak dapat menghitung 10 benda dengan benar?',
      'Dapatkah anak berdiri dengan satu kaki selama 10 detik tanpa berpegangan?',
      'Apakah anak dapat mengenal minimal 4-6 huruf atau angka sederhana?'
    ]
  };

  // Tabel referensi sederhana WHO Child Growth Standards (Median & SD)
  // Format: [usia_bulan, bb_L_med, bb_L_sd, bb_P_med, bb_P_sd, tb_L_med, tb_L_sd, tb_P_med, tb_P_sd]
  const WHO_AGE_TABLE = [
    [0, 3.3, 0.45, 3.2, 0.42, 49.9, 1.9, 49.1, 1.9],
    [1, 4.5, 0.55, 4.2, 0.52, 54.7, 2.0, 53.7, 2.0],
    [2, 5.6, 0.65, 5.1, 0.60, 58.4, 2.1, 57.1, 2.1],
    [3, 6.4, 0.72, 5.8, 0.68, 61.4, 2.2, 59.8, 2.2],
    [6, 7.9, 0.85, 7.3, 0.82, 67.6, 2.4, 65.7, 2.4],
    [9, 8.9, 0.92, 8.2, 0.90, 72.0, 2.5, 70.1, 2.5],
    [12, 9.6, 1.00, 8.9, 0.98, 75.7, 2.6, 74.0, 2.6],
    [18, 10.9, 1.15, 10.2, 1.12, 82.3, 2.9, 80.7, 2.9],
    [24, 12.2, 1.28, 11.5, 1.25, 87.8, 3.2, 86.4, 3.2],
    [36, 14.3, 1.55, 13.9, 1.52, 96.1, 3.7, 95.1, 3.7],
    [48, 16.3, 1.85, 16.1, 1.85, 103.3, 4.2, 102.7, 4.2],
    [60, 18.3, 2.15, 18.2, 2.20, 110.0, 4.6, 109.4, 4.7]
  ];

  // Referensi BB/TB sederhana berdasarkan panjang/tinggi badan (cm): [tb_cm, bb_L_med, bb_L_sd, bb_P_med, bb_P_sd]
  const WHO_WH_TABLE = [
    [45, 2.4, 0.25, 2.5, 0.25],
    [50, 3.3, 0.32, 3.4, 0.32],
    [55, 4.5, 0.42, 4.5, 0.42],
    [60, 5.9, 0.52, 5.8, 0.52],
    [65, 7.2, 0.62, 7.0, 0.62],
    [70, 8.4, 0.72, 8.2, 0.72],
    [75, 9.5, 0.80, 9.2, 0.80],
    [80, 10.5, 0.88, 10.2, 0.88],
    [85, 11.6, 0.96, 11.3, 0.96],
    [90, 12.8, 1.05, 12.5, 1.05],
    [95, 14.0, 1.15, 13.7, 1.15],
    [100, 15.3, 1.25, 15.0, 1.25],
    [105, 16.7, 1.40, 16.5, 1.40],
    [110, 18.3, 1.55, 18.2, 1.55]
  ];

  function interpolateTable(table, key) {
    if (key <= table[0][0]) return table[0];
    if (key >= table[table.length - 1][0]) return table[table.length - 1];
    for (let i = 0; i < table.length - 1; i++) {
      const a = table[i];
      const b = table[i + 1];
      if (key >= a[0] && key <= b[0]) {
        const t = (key - a[0]) / (b[0] - a[0]);
        return a.map((v, idx) => v + t * (b[idx] - v));
      }
    }
    return table[0];
  }

  function calcZScore(sex, ageMonths, weightKg, heightCm) {
    const rowAge = interpolateTable(WHO_AGE_TABLE, Math.max(0, Math.min(60, ageMonths)));
    const isBoy = sex === 'L';
    const wMed = isBoy ? rowAge[1] : rowAge[3];
    const wSd = isBoy ? rowAge[2] : rowAge[4];
    const hMed = isBoy ? rowAge[5] : rowAge[7];
    const hSd = isBoy ? rowAge[6] : rowAge[8];

    const zBBU = weightKg ? (weightKg - wMed) / wSd : null;
    const zTBU = heightCm ? (heightCm - hMed) / hSd : null;

    let zBBTB = null;
    if (weightKg && heightCm) {
      const rowWH = interpolateTable(WHO_WH_TABLE, Math.max(45, Math.min(110, heightCm)));
      const whMed = isBoy ? rowWH[1] : rowWH[3];
      const whSd = isBoy ? rowWH[2] : rowWH[4];
      zBBTB = (weightKg - whMed) / whSd;
    }

    const statusTBU = zTBU === null ? '-' : zTBU < -3 ? 'Sangat Pendek (Severely Stunted)' : zTBU < -2 ? 'Pendek (Stunted)' : zTBU <= 3 ? 'Normal' : 'Tinggi';
    const statusBBU = zBBU === null ? '-' : zBBU < -3 ? 'Berat Badan Sangat Kurang' : zBBU < -2 ? 'Berat Badan Kurang' : zBBU <= 1 ? 'Berat Badan Normal' : 'Risiko Berat Badan Lebih';
    const statusBBTB = zBBTB === null ? '-' : zBBTB < -3 ? 'Gizi Buruk (Severely Wasted)' : zBBTB < -2 ? 'Gizi Kurang (Wasted)' : zBBTB <= 1 ? 'Gizi Baik (Normal)' : zBBTB <= 2 ? 'Berisiko Gizi Lebih' : zBBTB <= 3 ? 'Gizi Lebih (Overweight)' : 'Obesitas';

    return {
      zBBU: zBBU !== null ? Number(zBBU.toFixed(2)) : null,
      zTBU: zTBU !== null ? Number(zTBU.toFixed(2)) : null,
      zBBTB: zBBTB !== null ? Number(zBBTB.toFixed(2)) : null,
      statusBBU,
      statusTBU,
      statusBBTB
    };
  }

  const VACCINE_LIST = [
    'Hb0 (0-7 hari)',
    'BCG',
    'Polio Tetes 1 (OPV 1)',
    'Polio Tetes 2 (OPV 2)',
    'Polio Tetes 3 (OPV 3)',
    'Polio Tetes 4 (OPV 4)',
    'DPT-HB-Hib 1',
    'DPT-HB-Hib 2',
    'DPT-HB-Hib 3',
    'DPT-HB-Hib Lanjutan',
    'PCV 1',
    'PCV 2',
    'PCV 3',
    'IPV 1',
    'IPV 2',
    'MR (Campak Rubela)',
    'MR Lanjutan',
    'TT / Td Ibu Hamil'
  ];

  const LAB_TESTS = [
    { id: 'hb', name: 'Hemoglobin (Hb)', unit: 'g/dL', ref: '>= 11.0 g/dL (Ibu hamil) / 12.0–16.0 g/dL', type: 'number', placeholder: 'Misal: 11.8' },
    { id: 'goldar', name: 'Golongan Darah', unit: '', ref: 'A / B / AB / O (Rhesus +/-)', type: 'select', options: ['A (+)', 'A (-)', 'B (+)', 'B (-)', 'AB (+)', 'AB (-)', 'O (+)', 'O (-)'] },
    { id: 'protein_urine', name: 'Protein Urine', unit: '', ref: 'Negatif', type: 'select', options: ['Negatif', '+1 (Positif 1)', '+2 (Positif 2)', '+3 (Positif 3)', '+4 (Positif 4)'] },
    { id: 'gds', name: 'Gula Darah Sewaktu (GDS)', unit: 'mg/dL', ref: '< 140 mg/dL (Normal)', type: 'number', placeholder: 'Misal: 105' },
    { id: 'hbsag', name: 'HBsAg', unit: '', ref: 'Non-Reaktif', type: 'select', options: ['Non-Reaktif', 'Reaktif'] },
    { id: 'sifilis', name: 'Sifilis', unit: '', ref: 'Non-Reaktif', type: 'select', options: ['Non-Reaktif', 'Reaktif'] },
    { id: 'hiv', name: 'HIV', unit: '', ref: 'Non-Reaktif', type: 'select', options: ['Non-Reaktif', 'Reaktif'] },
    { id: 'plano', name: 'Tes Kehamilan (Plano)', unit: '', ref: 'Negatif / Positif sesuai indikasi', type: 'select', options: ['Negatif', 'Positif'] }
  ];

  const WELLNESS_SERVICES = [
    { id: 'w1', name: 'Baby Spa', defaultPrice: 120000, room: 'Ruang Baby Spa & Home Care' },
    { id: 'w2', name: 'Pijat Bayi', defaultPrice: 75000, room: 'Ruang Baby Spa & Home Care' },
    { id: 'w3', name: 'Pijat Laktasi / Oksitosin', defaultPrice: 100000, room: 'Ruang Baby Spa & Home Care' },
    { id: 'w4', name: 'Cukur Bayi', defaultPrice: 60000, room: 'Ruang Baby Spa & Home Care' },
    { id: 'w5', name: 'Tindik Telinga Bayi', defaultPrice: 75000, room: 'Ruang Baby Spa & Home Care' },
    { id: 'w6', name: 'Home Care Ibu / Bayi', defaultPrice: 150000, room: 'Ruang Baby Spa & Home Care' }
  ];

  const DRUG_FORMS = ['tablet', 'kapsul', 'sirup', 'vial', 'ampul', 'strip', 'tube', 'set', 'pcs', 'botol', 'sachet', 'suppositoria', 'tetes', 'salep'];

  const DEFAULT_DRUGS = [
    { id: 'd1', name: 'Paracetamol 500 mg', form: 'tablet', category: 'Obat', defaultPrice: 500 },
    { id: 'd2', name: 'Paracetamol Sirup 120 mg/5 ml', form: 'sirup', category: 'Obat', defaultPrice: 12000 },
    { id: 'd3', name: 'Amoxicillin 500 mg', form: 'kapsul', category: 'Obat', defaultPrice: 1500 },
    { id: 'd4', name: 'Amoxicillin Sirup 125 mg/5 ml', form: 'sirup', category: 'Obat', defaultPrice: 15000 },
    { id: 'd5', name: 'Asam Mefenamat 500 mg', form: 'tablet', category: 'Obat', defaultPrice: 1200 },
    { id: 'd6', name: 'Ibuprofen 400 mg', form: 'tablet', category: 'Obat', defaultPrice: 1000 },
    { id: 'd7', name: 'Tablet Fe (Ferro Sulfat 60 mg)', form: 'tablet', category: 'Vitamin/Suplemen', defaultPrice: 500 },
    { id: 'd8', name: 'Asam Folat 400 mcg', form: 'tablet', category: 'Vitamin/Suplemen', defaultPrice: 500 },
    { id: 'd9', name: 'Kalsium Laktat 500 mg', form: 'tablet', category: 'Vitamin/Suplemen', defaultPrice: 800 },
    { id: 'd10', name: 'Vitamin A 200.000 IU', form: 'kapsul', category: 'Vitamin/Suplemen', defaultPrice: 5000 },
    { id: 'd11', name: 'Vitamin K1 (Fitomenadion) 10 mg/ml', form: 'ampul', category: 'Obat', defaultPrice: 25000 },
    { id: 'd12', name: 'Oksitosin 10 IU/ml', form: 'ampul', category: 'Obat', defaultPrice: 15000 },
    { id: 'd13', name: 'Metilergometrin 0,2 mg', form: 'tablet', category: 'Obat', defaultPrice: 2000 },
    { id: 'd14', name: 'Misoprostol 200 mcg', form: 'tablet', category: 'Obat', defaultPrice: 8000 },
    { id: 'd15', name: 'Nifedipin 10 mg', form: 'tablet', category: 'Obat', defaultPrice: 1000 },
    { id: 'd16', name: 'Cefadroxil 500 mg', form: 'kapsul', category: 'Obat', defaultPrice: 2500 },
    { id: 'd17', name: 'Domperidon 10 mg', form: 'tablet', category: 'Obat', defaultPrice: 800 },
    { id: 'd18', name: 'Antasida DOEN', form: 'tablet', category: 'Obat', defaultPrice: 500 },
    { id: 'd19', name: 'Oralit 200 ml', form: 'sachet', category: 'Obat', defaultPrice: 1500 },
    { id: 'd20', name: 'Zink 20 mg', form: 'tablet', category: 'Vitamin/Suplemen', defaultPrice: 1000 },
    { id: 'd21', name: 'Pil KB Kombinasi', form: 'strip', category: 'Alkon KB', defaultPrice: 15000 },
    { id: 'd22', name: 'Pil KB Progestin (Menyusui)', form: 'strip', category: 'Alkon KB', defaultPrice: 15000 },
    { id: 'd23', name: 'Suntik KB 1 Bulan (Mesigyna)', form: 'vial', category: 'Alkon KB', defaultPrice: 25000 },
    { id: 'd24', name: 'Suntik KB 3 Bulan (DMPA)', form: 'vial', category: 'Alkon KB', defaultPrice: 20000 },
    { id: 'd25', name: 'Implan KB 2 Batang', form: 'set', category: 'Alkon KB', defaultPrice: 150000 },
    { id: 'd26', name: 'IUD / AKDR Copper T 380A', form: 'set', category: 'Alkon KB', defaultPrice: 150000 },
    { id: 'd27', name: 'Kondom', form: 'pcs', category: 'Alkon KB', defaultPrice: 5000 },
    { id: 'd28', name: 'Salep / Krim Antiseptik', form: 'tube', category: 'Obat', defaultPrice: 18000 }
  ];

  const DEFAULT_VACCINES = [
    'Hb0 (0-7 hari)', 'BCG', 'Polio Tetes 1 (OPV 1)', 'Polio Tetes 2 (OPV 2)', 'Polio Tetes 3 (OPV 3)', 'Polio Tetes 4 (OPV 4)',
    'DPT-HB-Hib 1', 'DPT-HB-Hib 2', 'DPT-HB-Hib 3', 'DPT-HB-Hib Lanjutan', 'PCV 1', 'PCV 2', 'PCV 3', 'IPV 1', 'IPV 2',
    'MR (Campak Rubela)', 'MR Lanjutan', 'TT / Td Ibu Hamil'
  ].map((name, i) => ({ id: 'v' + (i + 1), name }));

  const DEFAULT_TARIFFS = [
    { id: 't1', name: 'Pemeriksaan ANC Terpadu', category: 'ANC', price: 75000 },
    { id: 't2', name: 'Pertolongan Persalinan Normal (APN)', category: 'Persalinan', price: 1500000 },
    { id: 't3', name: 'Kontrol Nifas / BBL', category: 'Nifas', price: 50000 },
    { id: 't4', name: 'KB Suntik 1 Bulan', category: 'KB', price: 35000 },
    { id: 't5', name: 'KB Suntik 3 Bulan', category: 'KB', price: 35000 },
    { id: 't6', name: 'Pemasangan IUD / Implan', category: 'KB', price: 250000 },
    { id: 't7', name: 'Imunisasi Bayi/Anak', category: 'Imunisasi', price: 50000 },
    { id: 't8', name: 'Pemeriksaan Lab PMB (Hb / Protein Urine / GolDar)', category: 'Lab', price: 30000 },
    { id: 't9', name: 'Konsultasi & Pemeriksaan Umum Bidan', category: 'Umum', price: 50000 },
    { id: 't10', name: 'USG Kebidanan Dasar', category: 'USG', price: 150000 },
    { id: 't11', name: 'Skrining IVA Test & SADANIS', category: 'Skrining', price: 75000 },
    { id: 't12', name: 'Baby Spa', category: 'Wellness / Home Care', price: 120000 },
    { id: 't13', name: 'Pijat Bayi', category: 'Wellness / Home Care', price: 75000 },
    { id: 't14', name: 'Pijat Laktasi / Oksitosin', category: 'Wellness / Home Care', price: 100000 },
    { id: 't15', name: 'Cukur Bayi', category: 'Wellness / Home Care', price: 60000 },
    { id: 't16', name: 'Tindik Telinga Bayi', category: 'Wellness / Home Care', price: 75000 },
    { id: 't17', name: 'Home Care Ibu / Bayi', category: 'Wellness / Home Care', price: 150000 }
  ];

  return {
    ICD10_LIST,
    KSPR_FACTORS,
    WHO_MEC_QUESTIONS,
    evaluateWhoMec,
    KPSP_DATA,
    calcZScore,
    VACCINE_LIST,
    LAB_TESTS,
    WELLNESS_SERVICES,
    DEFAULT_TARIFFS,
    DEFAULT_DRUGS,
    DEFAULT_VACCINES,
    DRUG_FORMS
  };
})();
