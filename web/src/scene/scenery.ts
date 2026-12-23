/** Todo lo que una página puede pedirle a la escena. `x` e `y` van de -1 a 1. */
export interface View {
  x: number;
  y: number;
  scale: number;
  turn: number;
  tilt: number;
  roll: number;
  /** Vaho sobre el vidrio, de 0 a 1. */
  fog: number;
  /** Visibilidad de la marca escrita con el dedo. */
  mark: number;
  /** 0 muestra la ciudad de noche; 1, la foto de una materia. */
  photo: number;
  dim: number;
}

export const REST: Readonly<View> = { x: 0, y: 0, scale: 1, turn: 0, tilt: 0, roll: 0, fog: 0, mark: 0, photo: 0, dim: 1 };

/** Contrato entre las páginas y la escena, haya o no WebGL. */
export interface Scenery {
  readonly view: View;
  readonly wipedLength: number;
  covered: boolean;
  setLiquid(color: string, instantly?: boolean): void;
  mixLiquid(from: string, to: string, amount: number): void;
  engrave(name: string, detail: string): void;
  preloadPhotos(slugs: readonly string[]): Promise<unknown>;
  showPhotos(from: string, to: string, blend: number): void;
  protect(element: HTMLElement | null): void;
  /** Pide vidrio esmerilado detrás de un elemento. */
  frost(element: HTMLElement | null): void;
  wipe(x1: number, y1: number, x2: number, y2: number): void;
  resetWiped(): void;
  writeMark(path: SVGPathElement): void;
  snapshot(): Promise<Blob | null>;
}

const nothing = () => undefined;

/** Deja la foto a mano del CSS, que la usa de fondo cuando no hay escena. */
function showFlat(from: string, to: string, blend: number): void {
  document.documentElement.style.setProperty("--foto", `url("/static/img/materias/${blend < 0.5 ? from : to}.webp")`);
}

/** Sin WebGL el sitio funciona igual: el fondo lo pone el CSS. */
export const flatScenery: Scenery = {
  view: { ...REST },
  wipedLength: 0,
  covered: false,
  setLiquid: nothing,
  mixLiquid: nothing,
  engrave: nothing,
  preloadPhotos: () => Promise.resolve(),
  showPhotos: showFlat,
  protect: nothing,
  frost: nothing,
  wipe: nothing,
  resetWiped: nothing,
  writeMark: nothing,
  snapshot: () => Promise.resolve(null),
};
