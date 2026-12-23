import type { Scenery, View } from "../scene/scenery";

export interface Keyframe {
  /** Posición del desplazamiento, en píxeles, donde rige este estado. */
  at: () => number;
  view: View;
}

const smooth = (t: number) => t * t * (3 - 2 * t);

/**
 * Interpola la escena entre estados según el desplazamiento.
 *
 * Un solo dueño por propiedad: así dos animaciones nunca se pelean por el
 * frasco, y volver a medir tras un cambio de tamaño es gratis.
 */
export function followKeyframes(stage: Scenery, frames: readonly Keyframe[], signal: AbortSignal): () => void {
  let marks: number[] = [];
  const measure = () => {
    marks = frames.map((frame) => frame.at());
    update();
  };
  const update = () => {
    let next = marks.findIndex((mark) => mark > scrollY);
    if (next === -1) next = frames.length - 1;
    const from = frames[Math.max(0, next - 1)]!;
    const to = frames[next]!;
    const [start, end] = [marks[Math.max(0, next - 1)]!, marks[next]!];
    const t = end > start ? smooth(Math.min(1, Math.max(0, (scrollY - start) / (end - start)))) : 1;
    for (const key of Object.keys(to.view) as (keyof View)[]) stage.view[key] = from.view[key] + (to.view[key] - from.view[key]) * t;
  };
  addEventListener("scroll", update, { passive: true, signal });
  addEventListener("resize", measure, { signal });
  measure();
  return measure;
}
