// Compila web/ en dist/: archivos con huella, comprimidos y un manifiesto que lee Rust.
import { mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { basename, join } from "node:path";
import { promisify } from "node:util";
import { brotliCompress, constants, gzip } from "node:zlib";
import * as esbuild from "esbuild";

const watch = process.argv.includes("--watch");
const OUT = "dist";

const manifest = {
  name: "manifiesto",
  setup(build) {
    build.onEnd(async ({ metafile, errors }) => {
      if (errors.length) return;
      const entries = Object.entries(metafile.outputs)
        .filter(([, output]) => output.entryPoint)
        .map(([file, output]) => [basename(output.entryPoint).replace("main.ts", "app.js").replace("main.css", "app.css"), basename(file)]);
      await writeFile(join(OUT, "manifest.json"), JSON.stringify(Object.fromEntries(entries)));
      console.log(`dist listo: ${entries.map(([, file]) => file).join(", ")}`);
    });
  },
};

const options = {
  entryPoints: ["web/src/main.ts", "web/css/main.css"],
  outdir: OUT,
  bundle: true,
  splitting: true,
  format: "esm",
  target: ["es2022", "chrome111", "firefox115", "safari16.4"],
  entryNames: "[name]-[hash]",
  chunkNames: "parte-[name]-[hash]",
  minify: !watch,
  sourcemap: watch,
  metafile: true,
  external: ["/static/*"],
  loader: { ".glsl": "text" },
  legalComments: "linked",
  plugins: [manifest],
};

await rm(OUT, { recursive: true, force: true });
await mkdir(OUT, { recursive: true });

if (watch) {
  const context = await esbuild.context(options);
  await context.watch();
  console.log("Observando web/ …");
} else {
  await esbuild.build(options);
  const files = (await readdir(OUT)).filter((file) => /\.(js|css)$/.test(file));
  const [br, gz] = [promisify(brotliCompress), promisify(gzip)];
  let total = 0;
  await Promise.all(files.map(async (file) => {
    const source = await readFile(join(OUT, file));
    const small = await br(source, { params: { [constants.BROTLI_PARAM_QUALITY]: 11 } });
    total += small.length;
    await Promise.all([writeFile(join(OUT, `${file}.br`), small), writeFile(join(OUT, `${file}.gz`), await gz(source, { level: 9 }))]);
  }));
  console.log(`${files.length} archivos, ${(total / 1024).toFixed(0)} KB comprimidos`);
}
