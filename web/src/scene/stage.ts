import { Color, PerspectiveCamera, RGBFormat, Scene, UnsignedInt101111Type, Vector2, Vector4, WebGLRenderer, WebGLRenderTarget } from "three";
import { Backdrop } from "./backdrop";
import { Bottle } from "./bottle";
import { Glass, type GlassZones } from "./glass";
import { Mist } from "./mist";
import { noiseTexture } from "./noise";
import { REST, type Scenery, type View } from "./scenery";

const CAMERA = { fov: 26, distance: 10 };
/** Si un cuadro tarda más que esto, se baja la resolución. */
const SLOW_FRAME_MS = 21;
const SMOOTH_FRAME_MS = 17.6;
/** Tandas fluidas seguidas antes de volver a subir la resolución. */
const PATIENCE = 6;
const MIN_RATIO = 0.6;

/** Dirige la cámara, el frasco, el fondo y el vidrio. */
export class Stage implements Scenery {
  /** Destino al que la escena se acerca con suavidad en cada cuadro. */
  readonly view: View = { ...REST, fog: 1 };
  /** La página tapa la escena por completo: no hace falta dibujar. */
  covered = false;

  private readonly renderer: WebGLRenderer;
  private readonly scene = new Scene();
  private readonly camera = new PerspectiveCamera(CAMERA.fov, 1, 0.1, 40);
  private readonly target: WebGLRenderTarget;
  private readonly bottle: Bottle;
  private readonly backdrop: Backdrop;
  private readonly mist: Mist;
  private readonly glass: Glass;

  private readonly now: View = { ...REST, fog: 1 };
  private readonly color = new Color("#7a1f4e");
  private readonly goal = new Color("#7a1f4e");
  private readonly pointer = new Vector2();
  private readonly pointerGoal = new Vector2();
  private readonly zones: GlassZones = { shield: new Vector4(), panel: new Vector4(), corner: 0 };
  private shielded: HTMLElement | null = null;
  private frosted: HTMLElement | null = null;
  private maxRatio: number;
  private ratio: number;
  private time = 0;
  private last = 0;
  private frames = 0;
  private spent = 0;
  private smoothRuns = 0;

  constructor(private readonly canvas: HTMLCanvasElement, private readonly still: boolean) {
    const compact = matchMedia("(max-width: 760px)").matches;
    this.renderer = new WebGLRenderer({ canvas, antialias: false, alpha: false, powerPreference: "high-performance", preserveDrawingBuffer: false });
    this.renderer.autoClear = false;
    // Una gráfica integrada empieza ligera; `adapt` sube el detalle si puede.
    const light = compact || isIntegrated(this.renderer);
    this.renderer.transmissionResolutionScale = light ? 0.5 : 0.8;
    this.maxRatio = Math.min(devicePixelRatio, light ? 1.25 : 1.75);
    this.ratio = Math.min(this.maxRatio, light ? 1 : 1.5);
    this.target = new WebGLRenderTarget(1, 1, { type: UnsignedInt101111Type, format: RGBFormat, samples: light ? 0 : 4 });

    const noise = noiseTexture();
    this.glass = new Glass(noise, light);
    this.bottle = new Bottle(this.renderer, light);
    this.backdrop = new Backdrop("/static/img/materias", compact ? "-800" : "", noise);
    this.mist = new Mist(light ? 180 : 420);
    this.scene.add(this.backdrop.mesh, this.bottle.group, this.mist.points);
    this.camera.position.z = CAMERA.distance;

    new ResizeObserver(() => this.resize()).observe(canvas);
    addEventListener("pointermove", (event) => {
      if (event.pointerType === "touch") return;
      this.pointerGoal.set((event.clientX / innerWidth) * 2 - 1, 1 - (event.clientY / innerHeight) * 2);
    }, { passive: true });
    canvas.addEventListener("webglcontextlost", (event) => event.preventDefault());
    this.resize();
    this.renderer.setAnimationLoop((at) => this.frame(at));
  }

  setLiquid(color: string, instantly = false): void {
    this.goal.set(color);
    if (instantly) this.color.copy(this.goal);
  }

  mixLiquid(from: string, to: string, amount: number): void {
    this.goal.set(from).lerp(MIX.set(to), amount);
  }

  engrave(name: string, detail: string): void {
    void document.fonts.load('400 40px "Google Sans Flex"').finally(() => this.bottle.engrave(name, detail));
  }

  preloadPhotos(slugs: readonly string[]): Promise<unknown> {
    return this.backdrop.preload(slugs);
  }

  showPhotos(from: string, to: string, blend: number): void {
    this.backdrop.show(from, to, blend);
  }

  /** El vaho no se borra detrás de este elemento, para que su texto se lea. */
  protect(element: HTMLElement | null): void {
    this.shielded = element;
  }

  /** Dibuja vidrio esmerilado detrás de este elemento. */
  frost(element: HTMLElement | null): void {
    this.frosted = element;
  }

  wipe(x1: number, y1: number, x2: number, y2: number): void {
    this.glass.wipe(x1, y1, x2, y2);
  }

  get wipedLength(): number {
    return this.glass.wipedLength;
  }

  resetWiped(): void {
    this.glass.resetWiped();
  }

  writeMark(path: SVGPathElement): void {
    this.glass.writeMark(path, this.still);
  }

  /** Imagen de lo que se ve ahora mismo. */
  snapshot(): Promise<Blob | null> {
    this.draw(0);
    return new Promise((resolve) => this.canvas.toBlob(resolve, "image/png"));
  }

  private frame(at: number): void {
    const elapsed = this.last ? at - this.last : 16;
    this.last = at;
    if (document.hidden || this.covered) return;
    const delta = Math.min(elapsed / 1000, 0.05);
    this.draw(delta);
    this.adapt(elapsed);
  }

  private draw(delta: number): void {
    if (!this.still) this.time += delta;
    const ease = 1 - Math.exp(-delta * 5.5);
    for (const key of Object.keys(this.now) as (keyof View)[]) this.now[key] += (this.view[key] - this.now[key]) * ease;
    this.color.lerp(this.goal, 1 - Math.exp(-delta * 4));
    this.pointer.lerp(this.pointerGoal, 1 - Math.exp(-delta * 3.5));

    const { now, bottle, time } = this;
    const halfHeight = Math.tan((CAMERA.fov * Math.PI) / 360) * CAMERA.distance;
    const sway = this.still ? 0 : 1;
    bottle.group.position.set(now.x * halfHeight * this.camera.aspect, now.y * halfHeight - 0.22 * now.scale + Math.sin(time * 0.6) * 0.03 * sway, 0);
    bottle.group.scale.setScalar(now.scale);
    bottle.group.rotation.set(
      now.tilt - this.pointer.y * 0.10,
      now.turn + Math.sin(time * 0.32) * 0.16 * sway + this.pointer.x * 0.26,
      now.roll,
    );
    bottle.update(time, delta, this.color);

    this.backdrop.update(this.renderer, time, this.color, this.pointer, now.photo, now.dim);

    const mist = this.mist.points.material.uniforms;
    mist.uTime!.value = time;
    (mist.uColor!.value as Color).copy(this.color);
    (mist.uPointer!.value as Vector2).copy(this.pointer);

    this.measureZones();
    this.renderer.setRenderTarget(this.target);
    this.renderer.setClearColor(0x000000, 1);
    this.renderer.clear();
    this.renderer.render(this.scene, this.camera);
    this.glass.render(this.renderer, this.target, { fog: now.fog, mark: now.mark }, time, delta, this.zones);
  }

  private measureZones(): void {
    locate(this.shielded, this.zones.shield);
    if (locate(this.frosted, this.zones.panel)) this.zones.corner = parseFloat(getComputedStyle(this.frosted!).borderTopLeftRadius) / innerHeight;
  }

  private resize(): void {
    const { clientWidth: width, clientHeight: height } = this.canvas;
    if (!width || !height) return;
    this.renderer.setPixelRatio(this.ratio);
    this.renderer.setSize(width, height, false);
    const [w, h] = [Math.round(width * this.ratio), Math.round(height * this.ratio)];
    this.target.setSize(w, h);
    this.glass.resize(w, h);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.backdrop.resize(w, h);
    this.mist.points.material.uniforms.uSize!.value = h * 0.075;
  }

  /** Ajusta la resolución al equipo: primero la fluidez, después el detalle. */
  private adapt(elapsed: number): void {
    if (elapsed > 200) return; // la pestaña estuvo en segundo plano
    this.spent += elapsed;
    if (++this.frames < 45) return;
    const average = this.spent / this.frames;
    this.frames = this.spent = 0;
    if (average > SLOW_FRAME_MS) {
      // Si ya había subido y no aguantó, ese es el techo de este equipo.
      if (this.smoothRuns < 0) this.maxRatio = Math.max(MIN_RATIO, this.ratio * 0.9);
      this.smoothRuns = 0;
      this.changeRatio(this.ratio * 0.84);
    } else if (average < SMOOTH_FRAME_MS && ++this.smoothRuns >= PATIENCE && this.ratio < this.maxRatio) {
      this.smoothRuns = -PATIENCE;
      this.changeRatio(this.ratio * 1.12);
    }
  }

  private changeRatio(wanted: number): void {
    const ratio = Math.min(this.maxRatio, Math.max(MIN_RATIO, wanted));
    if (Math.abs(ratio - this.ratio) < 0.03) return;
    this.ratio = ratio;
    this.resize();
  }
}

const MIX = new Color();

/** Copia en `zone` el lugar que ocupa un elemento; fuera de la vista queda vacía. */
function locate(element: HTMLElement | null, zone: Vector4): boolean {
  const box = element?.isConnected ? element.getBoundingClientRect() : null;
  if (!box?.width || box.bottom < 0 || box.top > innerHeight) {
    zone.set(-9, -9, 0, 0);
    return false;
  }
  zone.set((box.left + box.width / 2) / innerWidth, 1 - (box.top + box.height / 2) / innerHeight, box.width / 2 / innerWidth, box.height / 2 / innerHeight);
  return true;
}

function isIntegrated(renderer: WebGLRenderer): boolean {
  const context = renderer.getContext();
  const info = context.getExtension("WEBGL_debug_renderer_info");
  const name = String(context.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : context.RENDERER));
  return /intel|uhd|iris|mali|adreno|powervr|swiftshader|llvmpipe|radeon\(tm\) graphics|vega/i.test(name) && !/arc/i.test(name);
}
