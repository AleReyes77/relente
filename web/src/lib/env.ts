/** La persona pidió menos movimiento en su sistema. */
export const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;

/** Hay un ratón o panel táctil, no solo dedos. */
export const finePointer = matchMedia("(hover: hover) and (pointer: fine)").matches;
