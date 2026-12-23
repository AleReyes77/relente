/**
 * Dirige la escena del sitio cuadro a cuadro para filmar el frasco.
 *
 * Se ejecuta dentro del navegador que abre `grabar.mjs`. El reloj avanza lo
 * mismo en cada cuadro, así que el resultado no depende de la gráfica.
 */
import { Stage } from "../../web/src/scene/stage";

const FPS = 24;
const smooth = (t) => t * t * (3 - 2 * t);
const lerp = (a, b, t) => a + (b - a) * t;
const REST = { x: 0, y: 0, scale: 1, turn: 0, tilt: 0, roll: 0, fog: 0, mark: 0, photo: 0, dim: 1 };

/** Cada toma dura unos segundos y dice cómo está la escena en el instante `t` (0 a 1). */
const SHOTS = {
  gota: {
    seconds: 3.6,
    start: (stage) => stage.setLiquid("#8e1f56", true),
    at: (t) => ({ scale: lerp(3.1, 2.7, t), x: lerp(-0.04, 0.03, t), y: lerp(0.02, -0.03, t), turn: lerp(-0.62, 0.16, smooth(t)), tilt: 0.06, roll: -0.05 }),
  },
  materias: {
    seconds: 5.2,
    start: async (stage) => {
      await stage.preloadPhotos(["rosa", "cafe", "humo"]);
      stage.setLiquid("#c3203f", true);
    },
    at: (t, stage) => {
      const [from, to, blend] = t < 0.5 ? ["rosa", "cafe", (t - 0.2) / 0.3] : ["cafe", "humo", (t - 0.56) / 0.3];
      const amount = Math.min(1, Math.max(0, blend));
      stage.showPhotos(from, to, amount);
      const colors = { rosa: "#b3203f", cafe: "#c8321f", humo: "#6f7fd0" };
      stage.mixLiquid(colors[from], colors[to], amount);
      return { photo: 1, scale: lerp(1.16, 1.02, t), turn: lerp(-0.9, Math.PI * 2 - 0.35, smooth(t)), roll: lerp(0.07, -0.05, t), dim: 0.95 };
    },
  },
  vidrio: {
    seconds: 5.4,
    start: (stage) => stage.setLiquid("#8e1f56", true),
    at: (t, stage) => {
      // La mano pasa tres veces en zigzag y después el vaho vuelve a cerrarse.
      const path = (s) => [0.5 + Math.sin(s * Math.PI * 5) * 0.17, 0.12 + s * 0.76];
      const step = 1 / (5.4 * FPS * 0.42);
      const s = (t - 0.1) / 0.42;
      if (s > 0 && s < 1) {
        const [[x1, y1], [x2, y2]] = [path(Math.max(0, s - step)), path(s)];
        stage.glass.wipe(x1, y1, x2, y2, 0.105);
      }
      return { fog: 1, scale: lerp(1.12, 1.2, t), turn: lerp(-0.5, 0.35, smooth(t)), roll: -0.04, tilt: 0.04 };
    },
  },
};

window.shotNames = Object.keys(SHOTS);

window.film = async (name, send) => {
  const canvas = document.querySelector("canvas");
  const stage = new Stage(canvas, false);
  stage.renderer.setAnimationLoop(null);
  // Al filmar no hay prisa: todo el detalle, aunque cada cuadro tarde.
  stage.renderer.transmissionResolutionScale = 1;
  stage.maxRatio = stage.ratio = 1.5;
  stage.target.samples = 4;
  stage.bottle.group.children[0].material.dispersion = 0.35;
  stage.resize();
  stage.engrave("Relente", "perfume a medida");
  await document.fonts.ready;
  await new Promise((resolve) => setTimeout(resolve, 300));

  const shot = SHOTS[name];
  await shot.start(stage);
  const total = Math.round(shot.seconds * FPS);
  for (let i = 0; i < total; i++) {
    const view = { ...REST, ...shot.at(i / (total - 1), stage) };
    Object.assign(stage.view, view);
    Object.assign(stage.now, view);
    stage.draw(1 / FPS);
    const image = canvas.toDataURL("image/jpeg", 0.95);
    await send(image.slice(image.indexOf(",") + 1));
  }
  return total;
};
