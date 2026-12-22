// Ikon TPMB: satu set SVG garis yang digambar untuk aplikasi ini (20 Des
// 2026, perbaikan audit Impeccable + anti-slop R-04).
//
// Emoji lama di 20 menu, judul kartu, dan tombol diganti ikon yang memang
// menunjuk isinya: antrean bergambar tiket, ANC ibu hamil, persalinan bayi
// terbungkus, cold chain kepingan salju. Semua memakai kisi 24, goresan
// 1,8, ujung membulat, dan currentColor, jadi bobotnya sejalan dengan teks
// 600-700 di sebelahnya dan warnanya mengikuti keadaan tombol (normal,
// hover, aktif, nonaktif) tanpa aset terpisah. Ujung membulat dipilih
// karena permukaannya neumorphism yang lembut, bukan karena perpustakaan
// ikon bawaan; alasannya dicatat di DESIGN.md.
//
// Ikon selalu dekoratif di sini: setiap tombol dan menu tetap membawa label
// teksnya, jadi ikon disembunyikan dari teknologi bantu.

const PATHS: Record<string, string> = {
  // ---------------------------------------------------------- 20 menu utama
  home: '<path d="M4 11.2 12 4l8 7.2"/><path d="M6.5 9.5V20h11V9.5"/><path d="M9.8 20v-5.4h4.4V20"/>',
  ticket:
    '<path d="M4 8a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v2.2a2.3 2.3 0 0 0 0 4.6V17a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-2.2a2.3 2.3 0 0 0 0-4.6Z"/><path d="M14.5 6.5v2M14.5 11v2M14.5 15.5v2"/>',
  pasien:
    '<rect x="3.5" y="5" width="17" height="14" rx="2.5"/><circle cx="9" cy="10.2" r="2.1"/><path d="M5.8 16.2c.7-1.5 1.8-2.2 3.2-2.2s2.5.7 3.2 2.2"/><path d="M15.2 9.4h3M15.2 13h3"/>',
  stethoscope:
    '<path d="M6 4v5a4 4 0 0 0 8 0V4"/><path d="M4.6 4h2.8M12.6 4h2.8"/><path d="M10 13v2.6a4.4 4.4 0 0 0 4.4 4.4h.4a4.4 4.4 0 0 0 4.4-4.4v-1.4"/><circle cx="19.2" cy="10.6" r="2.3"/>',
  anc:
    '<circle cx="9.5" cy="4.6" r="2.2"/><path d="M9.5 7.4c-1.7.6-2.6 2-2.6 4v8.6"/><path d="M9.5 7.4c1.2.4 2 1.3 2.3 2.7 2.9.5 4.7 2.3 4.7 4.7 0 2.7-2.3 4.6-5.3 4.6h-4.3"/><path d="M11 20h4.5"/>',
  bayi:
    '<circle cx="12" cy="9" r="4.6"/><path d="M12 4.4c.2-1.2 1.1-1.9 2.2-1.8"/><path d="M9.9 9h.01M14.1 9h.01"/><path d="M10.6 11.4c.5.4 2.3.4 2.8 0"/><path d="M5.5 20.5c.8-3 3.4-4.7 6.5-4.7s5.7 1.7 6.5 4.7Z"/>',
  botol:
    '<path d="M10 3.5h4l-.4 2.4h-3.2Z"/><path d="M9.2 5.9h5.6v2.2H9.2Z"/><path d="M8.6 8.1c-.9 1-1.3 2.2-1.3 3.6v6.1a2.7 2.7 0 0 0 2.7 2.7h4a2.7 2.7 0 0 0 2.7-2.7v-6.1c0-1.4-.4-2.6-1.3-3.6"/><path d="M7.3 14.5h9.4M13.8 17h2.4"/>',
  pil:
    '<path d="m10.6 4.4 8.9 8.9a4.4 4.4 0 0 1-6.2 6.2l-8.9-8.9a4.4 4.4 0 0 1 6.2-6.2Z"/><path d="m7.5 7.5 9 9"/>',
  suntik:
    '<path d="m14.5 4 5.5 5.5M12.8 2.8l8.4 8.4"/><path d="m16.5 6.5-8.7 8.7a2.6 2.6 0 0 0 3.7 3.7l8.7-8.7"/><path d="m13 7 4 4M9.5 10.5l2.5 2.5M6 14l4 4"/><path d="m4.5 16-2 5.5 5.5-2"/>',
  lab:
    '<path d="M9.5 3h5M10.5 3v5.6L5.4 18a2.2 2.2 0 0 0 2 3.2h9.2a2.2 2.2 0 0 0 2-3.2l-5.1-9.4V3"/><path d="M7.6 14.5h8.8"/><path d="M10.4 17.6h.01M13.8 18.9h.01"/>',
  usg:
    '<rect x="3" y="4.5" width="18" height="13" rx="2.5"/><path d="M6.5 11h2.4l1.6-3.2 2.4 6 1.7-2.8h2.9"/><path d="M9 21h6M12 17.5V21"/>',
  pita:
    '<path d="M12 3.5c2.2 0 3.6 1.5 3.6 3.4 0 2.5-2 4.6-3.6 6.4-1.6-1.8-3.6-3.9-3.6-6.4 0-1.9 1.4-3.4 3.6-3.4Z"/><path d="m9.8 11.8-2.6 8.7 3.4-1.7 1.4 2.2 1.4-2.2 3.4 1.7-2.6-8.7"/>',
  spa:
    '<path d="M4 12.5h16a7.5 7.5 0 0 1-7.5 7h-1A7.5 7.5 0 0 1 4 12.5Z"/><path d="M6.5 12.5V6a2 2 0 0 1 4 0"/><circle cx="15" cy="7.5" r="1.6"/><circle cx="18.4" cy="9.8" r="1.1"/>',
  farmasi:
    '<path d="m12 3.2 8 4.2v9.2l-8 4.2-8-4.2V7.4Z"/><path d="m4 7.4 8 4.2 8-4.2M12 11.6v9.2"/>',
  kasir:
    '<rect x="3" y="5.5" width="18" height="13" rx="2.5"/><path d="M3 9.8h18"/><path d="M6.5 15h4.5"/>',
  laporan:
    '<path d="M6 3.5h8.5L19 8v12.5H6Z"/><path d="M14.5 3.5V8H19"/><path d="M9.5 17v-3.5M12.5 17V10M15.5 17v-2.2"/>',
  surat:
    '<path d="M6 3.5h8.5L19 8v12.5H6Z"/><path d="M14.5 3.5V8H19"/><path d="M9 12.5h6.5M9 16h6.5"/>',
  riwayat:
    '<path d="M4.5 12a7.5 7.5 0 1 1 2.2 5.3"/><path d="M4.3 12.5v-4h4"/><path d="M12 8v4.2l3 1.8"/>',
  bridging:
    '<path d="M9.5 14.5a4.2 4.2 0 0 0 6 0l3-3a4.24 4.24 0 0 0-6-6l-1.4 1.4"/><path d="M14.5 9.5a4.2 4.2 0 0 0-6 0l-3 3a4.24 4.24 0 0 0 6 6l1.4-1.4"/>',
  pengaturan:
    '<path d="M5 7h6M15.5 7H19M5 12h2.5M12 12h7M5 17h8.5M18 17h1"/><circle cx="13.2" cy="7" r="2.1"/><circle cx="9.7" cy="12" r="2.1"/><circle cx="15.7" cy="17" r="2.1"/>',

  // ------------------------------------------------------------- aksi & status
  cetak:
    '<path d="M7 8V3.5h10V8"/><rect x="3.5" y="8" width="17" height="8" rx="2"/><path d="M7 13.5h10v7H7Z"/><path d="M17.2 11h.01"/>',
  unduh: '<path d="M12 4v10.5M7.5 10.5 12 15l4.5-4.5"/><path d="M4.5 19.5h15"/>',
  impor: '<path d="M12 15V4.5M7.5 9 12 4.5 16.5 9"/><path d="M4.5 19.5h15"/>',
  ubah:
    '<path d="M15.8 4.6a2 2 0 0 1 2.8 0l.8.8a2 2 0 0 1 0 2.8L9 18.6l-4.2 1.2L6 15.6Z"/><path d="m13.8 6.6 3.6 3.6"/>',
  centang: '<path d="m5 12.5 4.5 4.5L19 7.5"/>',
  "centang-lingkaran": '<circle cx="12" cy="12" r="8.5"/><path d="m8.5 12.4 2.6 2.6 4.6-5.2"/>',
  silang: '<path d="m6.5 6.5 11 11M17.5 6.5l-11 11"/>',
  peringatan:
    '<path d="M12 4.2 21 19.5H3Z"/><path d="M12 10v4.4M12 17.2h.01"/>',
  tanya:
    '<circle cx="12" cy="12" r="8.5"/><path d="M9.6 9.4a2.5 2.5 0 1 1 3.4 2.3c-.7.3-1 .8-1 1.7v.4M12 17h.01"/>',
  kunci:
    '<rect x="5" y="10.5" width="14" height="10" rx="2.5"/><path d="M8 10.5V8a4 4 0 0 1 8 0v2.5"/><path d="M12 14.6v2.2"/>',
  "kunci-buka":
    '<rect x="5" y="10.5" width="14" height="10" rx="2.5"/><path d="M8 10.5V8a4 4 0 0 1 7.7-1.4"/><path d="M12 14.6v2.2"/>',
  kalender:
    '<rect x="3.5" y="5.5" width="17" height="15" rx="2.5"/><path d="M3.5 10h17M8 3.5v4M16 3.5v4"/><path d="M8 14h.01M12 14h.01M16 14h.01M8 17.4h.01M12 17.4h.01"/>',
  layar:
    '<rect x="3" y="5" width="18" height="12.5" rx="2.5"/><path d="M9 21h6M12 17.5V21"/>',
  chat:
    '<path d="M20 11.8a7.6 7.6 0 0 1-7.6 7.6c-1.4 0-2.7-.4-3.8-1L4 19.6l1.3-4.4a7.6 7.6 0 1 1 14.7-3.4Z"/><path d="M8.5 10h7M8.5 13.4h4.5"/>',
  panggil:
    '<path d="M4 10.5v3a1.5 1.5 0 0 0 1.5 1.5h2l9.5 4.5v-15L7.5 9h-2A1.5 1.5 0 0 0 4 10.5Z"/><path d="M7.5 15v3.4a2 2 0 0 0 4 0V16.6M20 9.5a4 4 0 0 1 0 5"/>',
  suara:
    '<path d="M4 10v4h3.5L13 18.5v-13L7.5 10Z"/><path d="M16 9.5a4 4 0 0 1 0 5M18.6 7a7.5 7.5 0 0 1 0 10"/>',
  "suara-mati":
    '<path d="M4 10v4h3.5L13 18.5v-13L7.5 10Z"/><path d="m16.5 9.5 5 5M21.5 9.5l-5 5"/>',
  etiket:
    '<path d="M4 4h7.5L20 12.5a2 2 0 0 1 0 2.8l-4.7 4.7a2 2 0 0 1-2.8 0L4 11.5Z"/><path d="M8 8h.01"/>',
  buku:
    '<path d="M5.5 4A1.5 1.5 0 0 1 7 2.5h12V19H7a1.5 1.5 0 0 0-1.5 1.5Z"/><path d="M5.5 20.5A1.5 1.5 0 0 1 7 19h12"/>',
  papan:
    '<rect x="5.5" y="4.5" width="13" height="16.5" rx="2"/><rect x="9" y="2.8" width="6" height="3.6" rx="1.2"/><path d="M9 11h6M9 14.8h6"/>',
  arsip:
    '<path d="M3.5 7.5A1.5 1.5 0 0 1 5 6h4.6l2 2.4H19a1.5 1.5 0 0 1 1.5 1.5v8.6A1.5 1.5 0 0 1 19 20H5a1.5 1.5 0 0 1-1.5-1.5Z"/>',
  ulang:
    '<path d="M19.5 12a7.5 7.5 0 1 1-2.2-5.3"/><path d="M19.7 3.8v4h-4"/>',
  salju:
    '<path d="M12 3v18M4.2 7.5l15.6 9M19.8 7.5l-15.6 9"/><path d="m9.4 5 2.6 2.6L14.6 5M9.4 19l2.6-2.6 2.6 2.6"/>',
  penggaris:
    '<rect x="3" y="8.5" width="18" height="7" rx="1.5"/><path d="M7 8.5v3M11 8.5v4M15 8.5v3M18.5 8.5v4"/>',
  balok:
    '<rect x="4" y="13" width="7.5" height="7.5" rx="1.5"/><rect x="12.5" y="13" width="7.5" height="7.5" rx="1.5"/><rect x="8.2" y="4.5" width="7.5" height="7.5" rx="1.5"/>',
  cari: '<circle cx="10.8" cy="10.8" r="6.3"/><path d="m15.4 15.4 5.1 5.1"/>',
  menu: '<path d="M4.5 7h15M4.5 12h15M4.5 17h15"/>',
  awan:
    '<path d="M7 18.5a4.5 4.5 0 0 1-.6-8.9A6 6 0 0 1 18 8.4a4.2 4.2 0 0 1-.5 10.1Z"/>',
};

export type IconName = keyof typeof PATHS;

/**
 * Markup SVG satu ikon. `extra` menambah kelas ukuran (mis. "icon-lg").
 * Nama tak dikenal mengembalikan string kosong: label teksnya tetap utuh,
 * lebih baik tanpa ikon daripada ikon asal tempel.
 */
export function iconSvg(name: string, extra = ""): string {
  const body = PATHS[name];
  if (!body) return "";
  return `<svg class="tpmb-icon${extra ? ` ${extra}` : ""}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${body}</svg>`;
}
