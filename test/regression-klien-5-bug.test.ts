// Regresi 5 bug klien + deploy.py (22 Des 2026): teks batch SATUSEHAT,
// toast booking tanpa jam, selector opname ter-escape, rollover tanggal,
// sanitasi deploy.py. Sumber dibaca apa adanya; data tidak disentuh.
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";

const read = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");

describe("5 bug klien + deploy.py", () => {
  test("teks batch SATUSEHAT 5, bukan 20", () => {
    const s = read("client-src/legacy/modules-tahap4.ts");
    expect(s).toContain("memproses maksimal 5 kunjungan");
    expect(s).not.toContain("memproses maksimal 20 kunjungan");
  });

  test("toast booking: jam hanya bila time terisi", () => {
    const s = read("client-src/App.tsx");
    expect(s).toContain('${first?.time ? ` jam ${first.time}` : ""}');
    expect(s).not.toContain('jam ${first?.time ?? ""}');
  });

  test("selector opname memakai CSS.escape", () => {
    const s = read("client-src/legacy/app.ts");
    expect(s).toContain("CSS.escape(String(b.id))");
    expect(s).not.toContain('[data-note-for="${b.id}"]');
  });

  test("rollover tanggal ditolak di kedua tempat", () => {
    for (const p of ["client-src/legacy/modules-tahap4.ts", "client-src/legacy/store.ts"]) {
      expect(read(p)).toContain("toISOString().slice(0, 10) !==");
    }
    // Semantik pemeriksaannya: 2026-02-31 bergeser ke 3 Maret, jadi tak cocok.
    const d = new Date("2026-02-31T00:00:00Z");
    expect(d.toISOString().slice(0, 10)).not.toBe("2026-02-31");
    const ok = new Date("2026-02-28T00:00:00Z");
    expect(ok.toISOString().slice(0, 10)).toBe("2026-02-28");
  });

  test("deploy.py validasi + json.dumps, tanpa interpolasi mentah", () => {
    const s = read("deploy.py");
    expect(s).toContain("def validate_config");
    expect(s).toContain("validate_config(allow_empty_db=args.dry_run)");
    expect(s).toContain("json.dumps(DB_ID)");
    expect(s).toContain("json.dumps(SCRIPT)");
    expect(s).not.toContain("{DB_ID}");
    expect(s).not.toContain("{SCRIPT}");
  });
});
