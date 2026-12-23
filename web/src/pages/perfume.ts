import type { Perfume } from "../lib/api";
import { applyColors, need, pageData } from "../lib/dom";
import type { PageContext } from "../lib/router";
import { shareLink } from "../lib/share";
import type { Scenery } from "../scene/scenery";
import { frostPanel, hold } from "./views";

/** Pone en escena un perfume guardado: color, nombre grabado y foto dominante. */
export function present(perfume: Perfume, stage: Scenery): void {
  const main = perfume.shares.reduce((a, b) => (b.percent > a.percent ? b : a));
  document.documentElement.style.setProperty("--liquido", perfume.color);
  stage.setLiquid(perfume.color);
  stage.engrave(perfume.name, `${perfume.size_ml} ml`);
  stage.showPhotos(main.slug, main.slug, 0);
  stage.view.photo = 1;
}

export function perfumePage({ main, signal }: PageContext, stage: Scenery): void {
  const perfume = pageData<Perfume>(main);
  applyColors(main);
  hold(stage, (wide) => (wide ? { x: 0.08, y: 0.04, scale: 1.12, turn: -0.2, dim: 0.85 } : { y: 0.46, scale: 0.68, turn: -0.1, dim: 0.85 }), signal);
  present(perfume, stage);
  frostPanel(stage, need(".ficha__datos", main), signal);
  need("#compartir", main).addEventListener("click", () => {
    void shareLink(`«${perfume.name}»`, perfume.story, `${location.origin}/p/${perfume.code}`);
  }, { signal });
}
