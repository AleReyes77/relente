/**
 * Monta la película del inicio: `static/video/relente.mp4` y su póster.
 *
 *   node scripts/video/montar.mjs
 *
 * Usa las tomas de `grabar.mjs`, la música de `musica.py` y cinco clips de
 * Mixkit (licencia gratuita) que se descargan una vez a `data/video/clips/`.
 */
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";

const DIR = "data/video";
const BEAT = 60 / 72;
const FPS = 24;

/** Pasa un clip en blanco y negro a tres colores: sombras, medios y luces. */
const inks = (...stops) => {
  const channel = (i) => {
    const [dark, middle, bright] = stops.map((hex) => parseInt(hex.slice(1 + i * 2, 3 + i * 2), 16));
    return `if(lt(val,128),${dark}+(${middle - dark})*val/128,${middle}+(${bright - middle})*(val-128)/127)`;
  };
  return `format=gray,format=rgb24,lutrgb=r='${channel(0)}':g='${channel(1)}':b='${channel(2)}'`;
};

// Los cortes caen sobre el pulso de la música: 30 pulsos, 25 segundos.
const CUTS = [
  { clip: 18308, from: 1.6, beats: 5, look: "eq=saturation=0.75:contrast=1.04:brightness=0.03,colorbalance=rm=-0.06:gm=0.05:bm=0.03:rh=-0.05:gh=0.03" },
  { shot: "gota", beats: 4 },
  { clip: 2846, from: 3, beats: 3, look: "crop=1500:844:210:150,eq=saturation=1.05:contrast=1.12:gamma=0.8,colorbalance=rs=-0.08:gs=0.03:bs=0.04:rm=-0.07:gm=0.03:bm=0.02" },
  { clip: 44818, from: 1.2, beats: 3, look: inks("#2b0719", "#b01e63", "#d5e4df") },
  { shot: "materias", beats: 6 },
  { clip: 50956, from: 4.5, beats: 3, look: `lutrgb=r='min(255,val*2.3)':g='min(255,val*2.3)':b='min(255,val*2.3)',${inks("#03100f", "#3f9c94", "#e6f4f0")}` },
  { shot: "vidrio", beats: 6 },
];

async function clip(id) {
  const file = `${DIR}/clips/${id}.mp4`;
  if (!existsSync(file)) {
    await mkdir(`${DIR}/clips`, { recursive: true });
    const response = await fetch(`https://assets.mixkit.co/videos/${id}/${id}-720.mp4`);
    if (!response.ok) throw new Error(`Mixkit respondió ${response.status} para el clip ${id}`);
    await writeFile(file, Buffer.from(await response.arrayBuffer()));
  }
  return file;
}

const inputs = [];
const filters = [];
let at = 0;
for (const [i, cut] of CUTS.entries()) {
  // Cada corte termina en un cuadro entero, sin acumular redondeos.
  const start = Math.round(at * BEAT * FPS);
  at += cut.beats;
  const frames = Math.round(at * BEAT * FPS) - start;
  inputs.push(...(cut.clip ? ["-ss", String(cut.from), "-i", await clip(cut.clip)] : ["-i", `${DIR}/${cut.shot}.mp4`]));
  const look = cut.look ? `${cut.look},` : "";
  filters.push(`[${i}:v]fps=${FPS},${look}scale=1280:720:force_original_aspect_ratio=increase:flags=lanczos,crop=1280:720,setsar=1,format=yuv420p,trim=end_frame=${frames},setpts=PTS-STARTPTS[v${i}]`);
}
filters.push(`${CUTS.map((_, i) => `[v${i}]`).join("")}concat=n=${CUTS.length}:v=1,noise=alls=3:allf=t,format=yuv420p[video]`);

const run = (...args) => {
  const { status } = spawnSync("ffmpeg", ["-v", "error", "-y", ...args], { stdio: "inherit" });
  if (status) process.exit(status);
};
await mkdir("static/video", { recursive: true });
run(...inputs, "-i", `${DIR}/musica.wav`, "-filter_complex", filters.join(";"), "-map", "[video]", "-map", `${CUTS.length}:a`,
  "-c:v", "libx264", "-preset", "slow", "-crf", "26", "-profile:v", "high", "-g", "48", "-af", "loudnorm=I=-18:TP=-2",
  "-c:a", "aac", "-b:a", "128k", "-ar", "44100", "-shortest", "-movflags", "+faststart", "static/video/relente.mp4");
run("-ss", "5.4", "-i", "static/video/relente.mp4", "-frames:v", "1", "-c:v", "libwebp", "-quality", "78", "static/video/relente.webp");
