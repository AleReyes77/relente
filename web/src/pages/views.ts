import { REST, type Scenery, type View } from "../scene/scenery";

/** Pone vidrio esmerilado detrás del panel mientras dure la página. */
export function frostPanel(stage: Scenery, panel: HTMLElement, signal: AbortSignal): void {
  stage.frost(panel);
  signal.addEventListener("abort", () => stage.frost(null));
}

/** Aplica una vista y la recalcula al girar el teléfono o cambiar la ventana. */
export function hold(stage: Scenery, pick: (wide: boolean) => Partial<View>, signal: AbortSignal): void {
  const apply = () => {
    const { photo } = stage.view;
    Object.assign(stage.view, REST, { photo }, pick(innerWidth >= 960));
  };
  apply();
  addEventListener("resize", apply, { signal });
}

/** Frasco a la izquierda del panel; en el teléfono, arriba. */
export function besidePanel(stage: Scenery, signal: AbortSignal): void {
  hold(stage, (wide) => (wide ? { x: -0.44, y: 0.02, scale: 1.08, turn: 0.22, dim: 0.9 } : { y: 0.53, scale: 0.58, turn: 0.15, dim: 0.9 }), signal);
}
