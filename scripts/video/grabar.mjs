/**
 * Filma el frasco del sitio y deja una toma por archivo en `data/video/`.
 *
 *   npm install --no-save puppeteer-core
 *   node scripts/video/grabar.mjs [toma ...]
 *
 * Necesita el servidor encendido, Edge o Chrome (variable BROWSER) y ffmpeg.
 */
import { spawn } from "node:child_process";
import { mkdir } from "node:fs/promises";
import { createRequire } from "node:module";
import { build } from "esbuild";

const SITE = process.env.SITE ?? "http://localhost:5540";
const BROWSER = process.env.BROWSER ?? "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe";
const puppeteer = createRequire(process.env.PUPPETEER_FROM ?? import.meta.url)("puppeteer-core");

await mkdir("data/video", { recursive: true });
const { outputFiles } = await build({ entryPoints: ["scripts/video/tomas.js"], bundle: true, write: false, format: "iife", target: "es2022" });

const browser = await puppeteer.launch({
  executablePath: BROWSER,
  headless: true,
  protocolTimeout: 120_000,
  args: ["--use-angle=d3d11", "--enable-gpu", "--ignore-gpu-blocklist"],
});
try {
  let names = process.argv.slice(2);
  for (let i = 0; i === 0 || i < names.length; i++) {
    const page = await browser.newPage();
    await page.setBypassCSP(true);
    await page.setViewport({ width: 1280, height: 720 });
    await page.goto(`${SITE}/robots.txt`);
    await page.evaluate(async () => {
      document.body.innerHTML = '<canvas style="position:fixed;inset:0;width:100vw;height:100vh"></canvas>';
      const font = new FontFace("Google Sans Flex", "url(/static/fonts/google-sans-flex.woff2)", { weight: "1 1000", stretch: "25% 151%" });
      document.fonts.add(await font.load());
    });
    await page.addScriptTag({ content: outputFiles[0].text });
    if (!names.length) names = await page.evaluate(() => window.shotNames);

    const name = names[i];
    const ffmpeg = spawn("ffmpeg", ["-v", "error", "-y", "-f", "image2pipe", "-framerate", "24", "-c:v", "mjpeg", "-i", "-",
      "-vf", "scale=1280:720:flags=lanczos", "-c:v", "libx264", "-crf", "12", "-preset", "veryfast", "-pix_fmt", "yuv420p", `data/video/${name}.mp4`],
    { stdio: ["pipe", "inherit", "inherit"] });
    const done = new Promise((resolve, reject) => ffmpeg.on("close", (code) => (code ? reject(new Error(`ffmpeg terminó con ${code}`)) : resolve())));
    await page.exposeFunction("send", (frame) => new Promise((resolve) => ffmpeg.stdin.write(Buffer.from(frame, "base64"), () => resolve())));
    const total = await page.evaluate((shot) => window.film(shot, window.send), name);
    ffmpeg.stdin.end();
    await done;
    console.log(`${name}: ${total} cuadros`);
    await page.close();
  }
} finally {
  await browser.close();
}
