import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import Lenis from "lenis";
import { need, notify } from "./lib/dom";
import { reducedMotion } from "./lib/env";
import { followCursor, magnetize, wipeWithPointer } from "./lib/pointer";
import { type PageContext, Router } from "./lib/router";
import { saveImage } from "./lib/share";
import { home } from "./pages/home";
import { lab } from "./pages/lab";
import { orderPage } from "./pages/order";
import { perfumePage } from "./pages/perfume";
import { trackingPage } from "./pages/tracking";
import { flatScenery, type Scenery } from "./scene/scenery";

gsap.registerPlugin(ScrollTrigger);

const root = document.documentElement;
/** Lo que tarda el vidrio en empañarse antes de cambiar de página. */
const FOG_MS = reducedMotion ? 0 : 620;

async function loadScenery(): Promise<Scenery> {
  try {
    const { Stage } = await import("./scene/stage");
    const stage = new Stage(need<HTMLCanvasElement>("#lienzo"), reducedMotion);
    root.classList.add("con-escena");
    return stage;
  } catch (error) {
    console.warn("La escena 3D no está disponible en este equipo.", error);
    root.classList.add("sin-escena");
    return flatScenery;
  }
}

function smoothScroll(): Lenis | null {
  if (reducedMotion) return null;
  const lenis = new Lenis({ lerp: 0.11 });
  lenis.on("scroll", ScrollTrigger.update);
  gsap.ticker.add((time) => lenis.raf(time * 1000));
  gsap.ticker.lagSmoothing(0);
  return lenis;
}

/** El encabezado se aparta al bajar, para no pisar los títulos, y vuelve al subir. */
function tuckHeader(): void {
  const header = need("#cabecera");
  let anchor = scrollY;
  addEventListener("scroll", () => {
    const moved = scrollY - anchor;
    const atTop = scrollY < 80;
    if (!atTop && Math.abs(moved) < 24) return;
    header.classList.toggle("cabecera--oculta", !atTop && moved > 0 && !header.contains(document.activeElement));
    anchor = scrollY;
  }, { passive: true });
  header.addEventListener("focusin", () => header.classList.remove("cabecera--oculta"));
}

/** Ofrece guardar el dibujo cuando ya hay algo que valga la pena. */
function offerDrawing(stage: Scenery): void {
  const button = need<HTMLButtonElement>("#guardar-dibujo");
  setInterval(() => {
    const foggy = stage.view.fog > 0.75 && !stage.covered && need("#contenido").dataset.escena === "inicio";
    if (!foggy) stage.resetWiped();
    button.hidden = !(foggy && stage.wipedLength > 1.5);
  }, 400);
  button.addEventListener("click", async () => {
    const image = await stage.snapshot();
    if (image) await saveImage(image, "relente-mi-dibujo.png");
    else notify("No se pudo guardar el dibujo en este navegador.");
    stage.resetWiped();
  });
}

const stage = await loadScenery();
const lenis = smoothScroll();

const router = new Router({
  async leave() {
    root.classList.add("saliendo");
    stage.covered = false;
    stage.view.fog = 1;
    await new Promise((resolve) => setTimeout(resolve, FOG_MS));
  },
  enter(context: PageContext) {
    lenis?.scrollTo(0, { immediate: true, force: true });
    scrollTo(0, 0);
    const scene = context.main.dataset.escena;
    need("#cabecera").dataset.tono = context.main.querySelector<HTMLElement>("[data-tono]")?.dataset.tono ?? "vaho";
    need("#cabecera").classList.remove("cabecera--papel", "cabecera--oculta");
    root.style.removeProperty("--liquido");
    if (scene === "inicio") home(context, stage);
    else if (scene === "laboratorio") lab(context, stage, (href) => router.go(href));
    else if (scene === "perfume") perfumePage(context, stage);
    else if (scene === "pedido") orderPage(context, stage);
    else if (scene === "seguimiento") trackingPage(context, stage);
    magnetize(document, context.signal);
    lenis?.resize();
    ScrollTrigger.refresh();
    root.classList.remove("saliendo");
  },
  scrollTo(id) {
    const section = id ? document.getElementById(id) : null;
    if (id && !section) return;
    if (lenis) lenis.scrollTo(section ?? 0, { duration: 1.6 });
    else scrollTo(0, section ? section.getBoundingClientRect().top + scrollY : 0);
  },
});

router.start();
if (location.hash) document.getElementById(location.hash.slice(1))?.scrollIntoView();
wipeWithPointer(stage);
followCursor();
tuckHeader();
offerDrawing(stage);
// La tipografía cambia las medidas: se vuelve a calcular cuando termina de cargar.
void document.fonts.ready.then(() => ScrollTrigger.refresh());
