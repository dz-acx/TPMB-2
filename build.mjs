import tailwind from "bun-plugin-tailwind";
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
const client = await Bun.build({
  entrypoints: ["./client-src/main.tsx"],
  outdir: "./public/assets",
  minify: true,
  target: "browser",
  define: { "process.env.NODE_ENV": '"production"' },
  plugins: [tailwind],
  naming: { entry: "app.[ext]", chunk: "chunk-[hash].[ext]", asset: "asset-[hash].[ext]" },
});
if (!client.success) { console.error(client.logs); process.exit(1); }
console.log(client.outputs.map(o=>o.path+" "+o.size));
const worker = await Bun.build({
  entrypoints: ["./src/worker.ts"],
  outdir: "./dist",
  minify: true,
  target: "browser",
  format: "esm",
  naming: { entry: "worker.js" },
});
if (!worker.success) { console.error(worker.logs); process.exit(1); }
console.log(worker.outputs.map(o=>o.path+" "+o.size));
// Manifest hash sumber: deploy.py menolak deploy bila sumber berubah
// sesudah build ini (temuan 16, berkas basi). Daftar sama persis
// dengan source_files() di deploy.py.
const sourceFiles = [];
const walk = (dir) => {
  for (const name of readdirSync(dir).sort()) {
    const path = dir + "/" + name;
    if (statSync(path).isDirectory()) walk(path);
    else sourceFiles.push(path);
  }
};
for (const name of readdirSync("src").sort()) {
  if (name.endsWith(".ts")) sourceFiles.push("src/" + name);
}
walk("client-src");
for (const name of ["public/index.html", "build.mjs", "embed.py", "package.json", "bun.lock"]) {
  if (existsSync(name)) sourceFiles.push(name);
}
const hashes = {};
for (const path of sourceFiles) {
  hashes[path] = createHash("sha256").update(readFileSync(path)).digest("hex");
}
writeFileSync("dist/source-hashes.json", JSON.stringify(hashes, null, 2) + "\n");
console.log("dist/source-hashes.json " + sourceFiles.length + " sumber");
