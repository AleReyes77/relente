import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import type { Material, Perfume } from "../lib/api";
import { all, need, pageData } from "../lib/dom";
import { reducedMotion } from "../lib/env";
import { followKeyframes } from "../lib/keyframes";
import type { PageContext } from "../lib/router";
import { REST, type Scenery, type View } from "../scene/scenery";

interface HomeData {
  journey: Material[];
  house: Perfume[];
}

const FIRST_COLOR = "#8e1f56";

export function home({ main, signal }: PageContext, stage: Scenery): void {
  const { journey } = pageData<HomeData>(main);
  const portrait = innerWidth < innerHeight * 0.85;

  stage.engrave("Relente", "perfume a medida");
  stage.setLiquid(FIRST_COLOR);
  stage.writeMark(need<SVGPathElement>("#marca-trazo"));

  const top = (selector: string) => {
    const section = need(selector, main);
    return () => section.getBoundingClientRect().top + scrollY;
  };
  const bottom = (selector: string) => {
    const section = need(selector, main);
    return () => section.getBoundingClientRect().bottom + scrollY - innerHeight;
  };
  const view = (changes: Partial<View>): View => ({ ...REST, ...changes });
  const [kinetic, trip, closing] = [top(".cinetica"), top(".viaje"), top(".cierre")];

  const measure = followKeyframes(stage, [
    { at: () => 0, view: view({ x: portrait ? 0 : 0.06, y: portrait ? 0.18 : 0.12, scale: portrait ? 0.86 : 1, turn: -0.32, tilt: 0.05, roll: -0.05, fog: 1, mark: 1 }) },
    { at: kinetic, view: view({ x: portrait ? 0.1 : 0.42, scale: portrait ? 0.95 : 1.3, turn: 0.55, roll: 0.12, fog: 1 }) },
    { at: () => trip() - innerHeight * 0.55, view: view({ x: portrait ? 0 : 0.2, scale: 1.05, turn: 0.3, fog: 0.85, photo: 1 }) },
    { at: trip, view: view({ y: portrait ? 0.16 : 0.04, scale: portrait ? 0.72 : 1, photo: 1, dim: 0.9 }) },
    { at: bottom(".viaje"), view: view({ y: portrait ? 0.16 : 0.04, scale: portrait ? 0.72 : 1, turn: Math.PI * 2, photo: 1, dim: 0.9 }) },
    { at: () => closing() - innerHeight, view: view({ y: 0.1, scale: 0.8, turn: Math.PI * 2 - 0.4, fog: 1 }) },
    { at: closing, view: view({ y: portrait ? 0.24 : 0.2, scale: 0.86, turn: Math.PI * 2, fog: 1 }) },
  ], signal);

  void stage.preloadPhotos(journey.slice(0, 2).map((material) => material.slug));

  const context = gsap.context(() => {
    headerTone(main);
    shieldText(main, stage);
    pauseWhenCovered(main, stage);
    tellJourney(main, stage, journey);
    film(main, signal);
    if (!reducedMotion) {
      kineticLines(main);
      layers(main);
    }
  }, main);
  ScrollTrigger.addEventListener("refresh", measure);
  dragRow(need(".casa__fila", main), signal);

  signal.addEventListener("abort", () => {
    ScrollTrigger.removeEventListener("refresh", measure);
    context.revert();
    stage.protect(null);
    stage.covered = false;
  });
}

/** El encabezado cambia de tinta según lo que tenga detrás. */
function headerTone(main: HTMLElement): void {
  const header = need("#cabecera");
  for (const section of all("[data-tono]", main)) {
    ScrollTrigger.create({
      trigger: section,
      start: "top 48px",
      end: "bottom 48px",
      onToggle: ({ isActive }) => {
        if (!isActive) return;
        header.dataset.tono = section.dataset.tono;
        header.classList.toggle("cabecera--papel", section.dataset.tono === "vaho" && "tapa" in section.dataset);
      },
    });
  }
}

function shieldText(main: HTMLElement, stage: Scenery): void {
  const texts = all("[data-proteger]", main);
  stage.protect(texts[0] ?? null);
  for (const text of texts) {
    ScrollTrigger.create({ trigger: text, start: "top bottom", end: "bottom top", onToggle: ({ isActive }) => { if (isActive) stage.protect(text); } });
  }
}

/** Entre la película y las dudas nada de la escena se ve: no se dibuja. */
function pauseWhenCovered(main: HTMLElement, stage: Scenery): void {
  const covers = all("[data-tapa]", main);
  ScrollTrigger.create({
    trigger: covers[0]!,
    start: "top top",
    endTrigger: covers.at(-1)!,
    end: "bottom bottom",
    onToggle: ({ isActive }) => (stage.covered = isActive),
  });
}

function kineticLines(main: HTMLElement): void {
  const timeline = gsap.timeline({ scrollTrigger: { trigger: need(".cinetica", main), start: "top 75%", end: "bottom 45%", scrub: 0.6 } });
  all("[data-linea]", main).forEach((line, i) => {
    timeline
      .fromTo(line, { "--ancho": 25, "--redondo": 0, "--peso": 260 }, { "--ancho": 151, "--redondo": 100, "--peso": 560, duration: 1, ease: "sine.inOut" }, i * 0.55)
      .to(line, { "--ancho": 88, "--peso": 380, duration: 0.9, ease: "sine.inOut" }, i * 0.55 + 1);
  });
}

function tellJourney(main: HTMLElement, stage: Scenery, journey: Material[]): void {
  const section = need(".viaje", main);
  const items = all(".viaje__materia", section);
  const dots = all(".viaje__avance i", section);
  const steps = items.length;

  const show = (progress: number) => {
    // Cada materia ocupa un tramo; la foto y el color cambian al final de él.
    const at = Math.min(progress * steps, steps - 1e-4);
    const index = Math.floor(at);
    const next = Math.min(index + 1, steps - 1);
    const blend = gsap.utils.clamp(0, 1, (at - index - 0.62) / 0.38);
    const [from, to] = [journey[index]!, journey[next]!];
    stage.showPhotos(from.slug, to.slug, next === index ? 0 : blend);
    stage.mixLiquid(from.color, to.color, next === index ? 0 : blend);
    if (index + 2 < steps) void stage.preloadPhotos([journey[index + 2]!.slug]);
    dots.forEach((dot, i) => dot.classList.toggle("activo", i === index));
  };

  const timeline = gsap.timeline({
    scrollTrigger: {
      trigger: section,
      start: "top top",
      end: "bottom bottom",
      scrub: reducedMotion ? true : 0.5,
      onUpdate: ({ progress }) => show(progress),
      onLeaveBack: () => stage.setLiquid(FIRST_COLOR),
      onLeave: () => stage.setLiquid(FIRST_COLOR),
    },
  });
  items.forEach((item, i) => {
    const [name, detail] = [need(".viaje__nombre", item), need(".viaje__detalle", item)];
    const widthFrom = reducedMotion ? 100 : 25;
    if (i > 0) {
      timeline
        .fromTo(name, { "--ancho": widthFrom, autoAlpha: 0, yPercent: reducedMotion ? 0 : 35 }, { "--ancho": 100, autoAlpha: 1, yPercent: 0, duration: 0.34, ease: "power2.out" }, i - 0.12)
        .fromTo(detail, { autoAlpha: 0, y: reducedMotion ? 0 : 40 }, { autoAlpha: 1, y: 0, duration: 0.24 }, i + 0.02);
    }
    if (i < steps - 1) {
      timeline
        .to(name, { "--ancho": reducedMotion ? 100 : 151, autoAlpha: 0, yPercent: reducedMotion ? 0 : -30, duration: 0.24, ease: "power1.in" }, i + 0.58)
        .to(detail, { autoAlpha: 0, y: reducedMotion ? 0 : -30, duration: 0.18 }, i + 0.58);
    }
  });
  timeline.to({}, { duration: 0.01 }, steps - 0.01);
}

function film(main: HTMLElement, signal: AbortSignal): void {
  const section = need(".pelicula", main);
  const frame = need(".pelicula__marco", section);
  const video = need<HTMLVideoElement>("#pelicula", section);
  const [pause, sound] = ["pausa", "sonido"].map((name) => need<HTMLButtonElement>(`[data-video="${name}"]`, section)) as [HTMLButtonElement, HTMLButtonElement];
  let wanted = !reducedMotion;

  const icon = (button: HTMLElement, name: string) => need("use", button).setAttribute("href", `#i-${name}`);
  const sync = () => {
    icon(pause, video.paused ? "play" : "pausa");
    pause.setAttribute("aria-label", video.paused ? "Reproducir video" : "Pausar video");
    icon(sound, video.muted ? "silencio" : "sonido");
    sound.setAttribute("aria-label", video.muted ? "Activar sonido" : "Silenciar");
  };
  for (const event of ["play", "pause", "volumechange"]) video.addEventListener(event, sync, { signal });
  pause.addEventListener("click", () => {
    wanted = video.paused;
    if (wanted) void video.play().catch(sync);
    else video.pause();
  }, { signal });
  sound.addEventListener("click", () => (video.muted = !video.muted), { signal });
  sync();

  const watcher = new IntersectionObserver(([entry]) => {
    if (entry?.isIntersecting && wanted) void video.play().catch(sync);
    else video.pause();
  }, { threshold: 0.2 });
  watcher.observe(frame);
  signal.addEventListener("abort", () => watcher.disconnect());

  if (reducedMotion) return;
  gsap.timeline({ scrollTrigger: { trigger: section, start: "top 70%", end: "bottom bottom", scrub: 0.4 } })
    .fromTo(frame, { clipPath: "inset(16% 34% 16% 34% round 24vw 24vw 24vw 24vw)" }, { clipPath: "inset(0% 0% 0% 0% round 0vw 0vw 0vw 0vw)", ease: "power1.inOut", duration: 1 })
    .fromTo(video, { scale: 1.25 }, { scale: 1, ease: "none", duration: 1 }, 0)
    .fromTo(need(".pelicula__titulo", section), { "--ancho": 25, autoAlpha: 0 }, { "--ancho": 110, autoAlpha: 1, duration: 0.45 }, 0.5);
}

/** Cada foto se desplaza a su propio ritmo: profundidad sin tercera dimensión. */
function layers(main: HTMLElement): void {
  for (const layer of all("[data-capa]", main)) {
    const depth = Number(layer.dataset.capa) * 100;
    gsap.fromTo(layer, { yPercent: depth }, { yPercent: -depth, ease: "none", scrollTrigger: { trigger: layer, start: "top bottom", end: "bottom top", scrub: true } });
  }
}

/** Permite arrastrar la fila con el ratón sin perder el clic en cada gota. */
function dragRow(row: HTMLElement, signal: AbortSignal): void {
  let start: { x: number; scroll: number } | null = null;
  let moved = false;
  row.addEventListener("pointerdown", (event) => {
    if (event.pointerType === "mouse" && event.button === 0) start = { x: event.clientX, scroll: row.scrollLeft };
    moved = false;
  }, { signal });
  addEventListener("pointermove", (event) => {
    if (!start) return;
    const distance = event.clientX - start.x;
    if (Math.abs(distance) > 6) moved = true;
    if (moved) row.scrollLeft = start.scroll - distance;
    row.classList.toggle("casa__fila--arrastre", moved);
  }, { passive: true, signal });
  addEventListener("pointerup", () => {
    start = null;
    row.classList.remove("casa__fila--arrastre");
  }, { signal });
  row.addEventListener("dragstart", (event) => event.preventDefault(), { signal });
  row.addEventListener("click", (event) => { if (moved) { event.preventDefault(); event.stopPropagation(); } }, { capture: true, signal });
}
