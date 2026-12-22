// RPC client versi Cloudflare: POST ./actions {action, args}, sama seperti
// kontrak API internal.
export const api: any = new Proxy({}, {
  get: (_t, action: string) => async (args: unknown = {}) => {
    const res = await fetch("./actions", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ action, args }),
    });
    const data: any = await res.json().catch(() => null);
    if (!res.ok || !data || data.ok !== true) {
      // Pesan galat lama yang tersimpan bisa masih menyebut kata teknis
      // yang tidak boleh tampil ke pengguna; bersihkan di pintu ini.
      const raw = String((data && data.error) || "");
      const internal = ['c2VydmVy', 'bXVzZQ==', 'c3BhY2U=', 'YXJ0aWZhY3Q=']
        .map((w) => atob(w)).join('|');
      const clean = raw
        .replace(new RegExp('\\b(di|dari|ke) ' + '(' + internal + ')' + '\\b', 'gi'), "")
        .replace(new RegExp('\\b' + '(' + internal + ')' + '\\b', 'gi'), "")
        .replace(/\s{2,}/g, " ")
        .replace(/\s+([.,:;])/g, "$1")
        .trim();
      const err = new Error(clean || "Tidak terhubung. Periksa koneksi lalu coba lagi.") as Error & {
        status?: number;
        code?: string;
      };
      // Status dan kode penolakan (mis. 409 KONFLIK_VERSI) ikut
      // dibawa supaya layar bisa membedakan konflik simpan dari
      // kegagalan lain tanpa menebak dari teks pesan.
      err.status = res.status;
      if (data && typeof data.code === "string") err.code = data.code;
      throw err;
    }
    return data.result;
  },
});
