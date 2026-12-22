"""Uji kering deploy.py (temuan 6+16+18): tanpa API Cloudflare.

Jalankan: python3 test/deploy-integrity.test.py
"""
import fcntl
import hashlib
import importlib.util
import json
import pathlib
import subprocess
import sys
import tempfile
import unittest

ROOT = pathlib.Path(__file__).resolve().parent.parent
spec = importlib.util.spec_from_file_location("deploy", ROOT / "deploy.py")
deploy = importlib.util.module_from_spec(spec)
spec.loader.exec_module(deploy)


def make_fixture(base):
    root = pathlib.Path(base)
    (root / "src").mkdir(parents=True)
    (root / "client-src").mkdir()
    (root / "public" / "assets").mkdir(parents=True)
    (root / "dist").mkdir()
    (root / "src" / "worker.ts").write_text("export default {};\n")
    (root / "client-src" / "main.tsx").write_text("export {};\n")
    (root / "public" / "index.html").write_text("<html></html>\n")
    (root / "build.mjs").write_text("// build\n")
    (root / "embed.py").write_text("# embed\n")
    (root / "package.json").write_text("{}\n")
    (root / "bun.lock").write_text("{}\n")
    (root / "dist" / "worker.js").write_text("console.log('tpmb');\n" * 50)
    hashes = {str(p.relative_to(root)): deploy.sha256_hex(p.read_bytes())
              for p in deploy.source_files(root)}
    (root / "dist" / "source-hashes.json").write_text(json.dumps(hashes))
    return root


def run_dry(root):
    return subprocess.run(
        [sys.executable, str(ROOT / "deploy.py"), "--dry-run", "--root", str(root)],
        capture_output=True, text=True, timeout=60)


class DeployIntegrityTest(unittest.TestCase):
    def test_metadata_keep_bindings_preview_observability(self):
        meta = deploy.metadata()
        self.assertEqual(meta["keep_bindings"], ["secret_text", "plain_text"])
        self.assertIs(meta["preview_urls"], False)
        self.assertTrue(meta["observability"]["logs"]["enabled"])
        self.assertTrue(meta["observability"]["issues"]["enabled"])
        self.assertFalse(meta["observability"]["traces"]["enabled"])

    def test_preview_off_before_put_and_hash_before_put(self):
        manifest = deploy.make_manifest(b"console.log(1);" * 100, "a" * 32)
        first = deploy.build_first_chunk_code(manifest, "LOCK:x:1")
        final = deploy.build_final_code(manifest, "LOCK:x:1")
        self.assertIn("previews_enabled:false", first)
        self.assertIn('"keep_bindings":["secret_text","plain_text"]', final.replace(" ", ""))
        self.assertIn('"preview_urls":false', final.replace(" ", ""))
        # Verifikasi hash harus mendahului PUT di kode execute akhir.
        self.assertLess(final.index("hash chunk"), final.index("method:'PUT'"))
        self.assertLess(final.index("hash worker.js"), final.index("method:'PUT'"))

    def test_hash_salah_ditolak(self):
        data = b"worker-code" * 5000
        manifest = deploy.make_manifest(data, "b" * 32)
        rows = [manifest["deploy_id"] + ":" + c for c in manifest["chunks"]]
        self.assertEqual(deploy.verify_rows(rows, manifest), data)
        tampered = list(rows)
        tampered[0] = tampered[0][:-1] + ("A" if tampered[0][-1] != "A" else "B")
        with self.assertRaises(ValueError):
            deploy.verify_rows(tampered, manifest)
        with self.assertRaises(ValueError):  # chunk deploy lain tercampur
            deploy.verify_rows(["c" * 32 + ":" + manifest["chunks"][0]], manifest)
        bad_whole = dict(manifest, worker_hash="0" * 64)
        with self.assertRaises(ValueError):
            deploy.verify_rows(rows, bad_whole)

    def test_dry_run_ok_dan_berkas_basi_ditolak(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = make_fixture(tmp)
            ok = run_dry(root)
            self.assertEqual(ok.returncode, 0, ok.stdout + ok.stderr)
            self.assertIn("DEPLOY_DRY_RUN_OK", ok.stdout)
            self.assertIn('"keep_bindings": [\n      "secret_text",\n      "plain_text"\n    ]', ok.stdout)
            (root / "src" / "worker.ts").write_text("export default {changed:1};\n")
            stale = run_dry(root)
            self.assertNotEqual(stale.returncode, 0)
            self.assertIn("build basi", stale.stdout + stale.stderr)

    def test_kunci_deploy_kedua_ditolak(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = make_fixture(tmp)
            handle = open(root / ".deploy.lock", "a+")
            fcntl.flock(handle, fcntl.LOCK_EX | fcntl.LOCK_NB)
            try:
                second = run_dry(root)
                self.assertNotEqual(second.returncode, 0)
                self.assertIn("deploy lain sedang jalan",
                              second.stdout + second.stderr)
            finally:
                handle.close()
            self.assertEqual(run_dry(root).returncode, 0)

    def test_lockfile_versi_persis(self):
        pkg = json.loads((ROOT / "package.json").read_text())
        lock = (ROOT / "bun.lock").read_text()
        for section in ("dependencies", "devDependencies"):
            for name, version in pkg[section].items():
                self.assertRegex(version, r"^\d+\.\d+\.\d+$", name)
                self.assertIn(f'"{name}@{version}"', lock)


if __name__ == "__main__":
    unittest.main(verbosity=2)
