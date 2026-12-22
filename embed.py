"""Tanam aset public/ ke src/assets-embedded.ts (base64).

Jalankan sesudah `bun build.mjs` langkah client, sebelum build worker:
urutan penuh: bun build.mjs && python3 embed.py && bun build.mjs
(build kedua membundel worker dengan aset terbaru).

Cache aset berversi :
app.js/app.css diberi penanda ?v=<hash isi file> di HTML tertanam dan
peta ASSET_VERSIONS diekspor agar Worker hanya memberi header immutable
bila ?v= cocok dengan hash build ini. Hash dihitung dari isi file di
sini, tidak pernah ditulis manual: isi berubah -> hash berubah -> URL
berubah -> browser mengunduh yang baru.
"""
import base64, hashlib, json, pathlib, re
root = pathlib.Path(__file__).parent
types = {".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8",
         ".css": "text/css; charset=utf-8"}
VERSIONED = ["/assets/app.js", "/assets/app.css"]
entries = {}
versions = {}
for fp in sorted((root / "public").rglob("*")):
    if fp.is_file():
        key = "/" + fp.relative_to(root / "public").as_posix()
        data = fp.read_bytes()
        # Penjaga komentar warisan : komentar
        # HTML penanda di template lama tidak boleh terlihat pengunjung
        # lewat inspeksi elemen. Komentar penjelas codebase (//, /* */)
        # tetap di sumber dan terbuang minify; lisensi /*! */ dipertahankan.
        if b"<!--" in data:
            raise SystemExit(f"GAGAL: komentar HTML warisan di aset build {key} — hapus dari sumber template")
        if key in VERSIONED:
            versions[key] = hashlib.sha256(data).hexdigest()[:8]
        entries[key] = {"type": types.get(fp.suffix, "application/octet-stream"),
                        "b64": base64.b64encode(data).decode()}
# HTML tertanam menunjuk aset berversi hash; public/index.html sumber
# tetap tanpa penanda agar tidak ada hash basi tertulis tangan.
html = base64.b64decode(entries["/index.html"]["b64"]).decode()
for key, ver in versions.items():
    html = html.replace(f'./{key.lstrip("/")}"', f'./{key.lstrip("/")}?v={ver}"')
entries["/index.html"]["b64"] = base64.b64encode(html.encode()).decode()
out = ("// Aset statis tertanam (transport konektor tidak bisa mengatur header Bearer unggah aset).\n"
       "// Dibuat oleh embed.py dari public/ — jangan edit tangan.\n"
       "export const EMBEDDED: Record<string,{type:string;b64:string}> = "
       + json.dumps(entries) + ";\n"
       "// Hash isi aset berversi untuk cache immutable .\n"
       "export const ASSET_VERSIONS: Record<string,string> = "
       + json.dumps(versions) + ";\n")
(root / "src" / "assets-embedded.ts").write_text(out)
print("embedded", {k: len(v["b64"]) for k, v in entries.items()}, "versions", versions)
