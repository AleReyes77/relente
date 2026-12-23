import gsap from "gsap";
import type { Scenery } from "../scene/scenery";
import { need } from "./dom";
import { finePointer, reducedMotion } from "./env";

const INTERACTIVE = "a, button, label, summary, input, select, [data-cursor]";

/** Limpia el vaho con el ratón o con el dedo, también mientras se desplaza. */
export function wipeWithPointer(stage: Scenery): void {
  let last: { x: number; y: number } | null = null;
  const move = (clientX: number, clientY: number) => {
    const next = { x: clientX / innerWidth, y: clientY / innerHeight };
    if (last && Math.hypot(next.x - last.x, next.y - last.y) > 0.002) stage.wipe(last.x, last.y, next.x, next.y);
    last = next;
  };
  addEventListener("pointermove", (event) => { if (event.pointerType !== "touch") move(event.clientX, event.clientY); }, { passive: true });
  document.documentElement.addEventListener("pointerleave", () => (last = null));
  // Con el dedo se usan eventos táctiles: siguen llegando durante el desplazamiento.
  addEventListener("touchstart", () => (last = null), { passive: true });
  addEventListener("touchmove", (event) => { const touch = event.touches[0]; if (touch) move(touch.clientX, touch.clientY); }, { passive: true });
}

/** Una gota acompaña al cursor y se abre sobre lo que se puede pulsar. */
export function followCursor(): void {
  if (!finePointer || reducedMotion) return;
  const cursor = need("#cursor");
  const text = need("span", cursor);
  const x = gsap.quickTo(cursor, "x", { duration: 0.32, ease: "power3" });
  const y = gsap.quickTo(cursor, "y", { duration: 0.32, ease: "power3" });
  addEventListener("pointermove", (event) => {
    x(event.clientX);
    y(event.clientY);
    const over = (event.target as Element | null)?.closest?.<HTMLElement>(INTERACTIVE);
    cursor.classList.add("cursor--visible");
    cursor.classList.toggle("cursor--sobre", Boolean(over) && !over?.dataset.cursor);
    cursor.classList.toggle("cursor--texto", Boolean(over?.dataset.cursor));
    if (over?.dataset.cursor) text.textContent = over.dataset.cursor;
  }, { passive: true });
  document.documentElement.addEventListener("pointerleave", () => cursor.classList.remove("cursor--visible"));
}

/** Los botones principales se inclinan hacia el cursor cuando está cerca. */
export function magnetize(root: ParentNode, signal: AbortSignal): void {
  if (!finePointer || reducedMotion) return;
  for (const button of root.querySelectorAll<HTMLElement>("[data-iman]")) {
    const x = gsap.quickTo(button, "x", { duration: 0.5, ease: "elastic.out(1, 0.5)" });
    const y = gsap.quickTo(button, "y", { duration: 0.5, ease: "elastic.out(1, 0.5)" });
    button.addEventListener("pointermove", (event) => {
      const box = button.getBoundingClientRect();
      x((event.clientX - box.left - box.width / 2) * 0.22);
      y((event.clientY - box.top - box.height / 2) * 0.32);
    }, { signal });
    button.addEventListener("pointerleave", () => { x(0); y(0); }, { signal });
  }
}
