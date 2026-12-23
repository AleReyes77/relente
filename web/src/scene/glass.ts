import {
  HalfFloatType,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  LinearFilter,
  Mesh,
  NoBlending,
  OrthographicCamera,
  PlaneGeometry,
  Scene,
  ShaderMaterial,
  Vector2,
  Vector3,
  Vector4,
  WebGLRenderTarget,
  RGBFormat,
  NormalBlending,
  type Texture,
  UnsignedInt101111Type,
  type WebGLRenderer,
} from "three";
import { BREATH, DISPLAY, READ_SCENE, READ_SCENE_SMOOTH, SCREEN_VERTEX } from "./glsl";

/** Trazos que el sombreador dibuja por cuadro; el resto espera su turno. */
const MAX_STROKES = 24;
const MAX_DROPS = 190;
const RESTING_DROPS = 46;
const MARK_BOX = { width: 708, height: 258 };

interface Stroke {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  radius: number;
  mark: boolean;
  /** Cuánto limpia: un dedo, todo; una gota que baja, solo en parte. */
  strength: number;
}

interface Drop {
  x: number;
  y: number;
  radius: number;
  speed: number;
  wait: number;
  falling: boolean;
}

export interface GlassState {
  /** Cuánto vaho cubre el vidrio, de 0 a 1. */
  fog: number;
  /** Visibilidad de la marca escrita con el dedo. */
  mark: number;
}

/** Rectángulos en coordenadas de pantalla: centro y mitad del tamaño. */
export interface GlassZones {
  /** Donde el vaho no se borra. */
  shield: Vector4;
  /** Donde el vidrio está esmerilado. */
  panel: Vector4;
  /** Radio de las esquinas del panel, en altos de pantalla. */
  corner: number;
}

/**
 * El vidrio empañado que separa a quien mira de la escena.
 *
 * Una textura recuerda qué partes se limpiaron: el canal rojo se vuelve a
 * empañar con el tiempo y el verde guarda la marca escrita al llegar.
 */
export class Glass {
  private readonly camera = new OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private readonly quad: Mesh<PlaneGeometry, ShaderMaterial>;
  private readonly quadScene = new Scene();
  private readonly dropScene = new Scene();
  private readonly dropData = new InstancedBufferAttribute(new Float32Array(MAX_DROPS * 4), 4);
  private readonly dropGeometry = new InstancedBufferGeometry();

  private masks = [target(), target()] as [WebGLRenderTarget, WebGLRenderTarget];
  private readonly blurs = [colorTarget(), colorTarget(), colorTarget()] as const;

  private readonly maskPass: ShaderMaterial;
  private readonly blurPass: ShaderMaterial;
  private readonly finalPass: ShaderMaterial;
  private readonly dropPass: ShaderMaterial;

  private strokes: Stroke[] = [];
  private drops: Drop[] = [];
  private aspect = 1;
  private markPath: SVGPathElement | null = null;
  private markLength = 0;
  private markAt = -1;
  private markPoint: DOMPoint | null = null;
  /** Vuelve a dibujar la marca entera si cambia el tamaño de la ventana. */
  private markDone = false;
  private wiped = 0;
  /** Tiempo que el vaho lleva sin actualizarse por no estar a la vista. */
  private asleep = 0;

  constructor(noise: Texture, light: boolean) {
    this.maskPass = pass(
      {
        uPrevious: { value: null },
        uNoise: { value: noise },
        uAspect: { value: 1 },
        uRegrow: { value: 0 },
        uMarkFade: { value: 0 },
        uCount: { value: 0 },
        uStrokes: { value: Array.from({ length: MAX_STROKES }, () => new Vector4()) },
        uShapes: { value: Array.from({ length: MAX_STROKES }, () => new Vector3()) },
      },
      /* glsl */ `
        varying vec2 vUv;
        uniform sampler2D uPrevious, uNoise;
        uniform float uAspect, uRegrow, uMarkFade;
        uniform int uCount;
        uniform vec4 uStrokes[${MAX_STROKES}];
        uniform vec3 uShapes[${MAX_STROKES}];
        float segment(vec2 p, vec2 a, vec2 b) {
          vec2 pa = p - a, ba = b - a;
          return length(pa - ba * clamp(dot(pa, ba) / max(dot(ba, ba), 1e-7), 0.0, 1.0));
        }
        void main() {
          vec4 before = texture2D(uPrevious, vUv);
          float clear = max(before.r - uRegrow, 0.0), mark = max(before.g - uMarkFade, 0.0);
          vec2 p = vec2(vUv.x * uAspect, vUv.y);
          float edge = (texture2D(uNoise, p * 0.9).g - 0.5) * 0.12;
          for (int i = 0; i < ${MAX_STROKES}; i++) {
            if (i >= uCount) break;
            float radius = uShapes[i].x;
            float d = segment(p, uStrokes[i].xy, uStrokes[i].zw) / radius + edge;
            float touch = (1.0 - smoothstep(0.55, 1.0, d)) * uShapes[i].z;
            if (uShapes[i].y > 0.5) mark = max(mark, touch); else clear = max(clear, touch);
          }
          gl_FragColor = vec4(clear, mark, 0.0, 1.0);
        }
      `,
    );

    this.blurPass = pass(
      { uSource: { value: null }, uStep: { value: new Vector2() } },
      /* glsl */ `
        varying vec2 vUv;
        uniform sampler2D uSource;
        uniform vec2 uStep;
        void main() {
          vec3 sum = texture2D(uSource, vUv).rgb * 0.204;
          sum += (texture2D(uSource, vUv + uStep * 1.41).rgb + texture2D(uSource, vUv - uStep * 1.41).rgb) * 0.304;
          sum += (texture2D(uSource, vUv + uStep * 3.29).rgb + texture2D(uSource, vUv - uStep * 3.29).rgb) * 0.094;
          gl_FragColor = vec4(min(sum, 6.0), 1.0);
        }
      `,
    );

    this.finalPass = pass(
      {
        uScene: { value: null },
        uBlur: { value: null },
        uMask: { value: null },
        uPixel: { value: new Vector2() },
        uTexel: { value: new Vector2() },
        uAspect: { value: 1 },
        uFog: { value: 1 },
        uMark: { value: 1 },
        uTime: { value: 0 },
        uShield: { value: new Vector4(0, 0, 0, 0) },
        uPanel: { value: new Vector4(-9, -9, 0, 0) },
        uCorner: { value: 0 },
        uNoise: { value: noise },
      },
      /* glsl */ `
        varying vec2 vUv;
        uniform sampler2D uScene, uBlur, uMask, uNoise;
        uniform vec2 uPixel, uTexel;
        uniform float uAspect, uFog, uMark, uTime, uCorner;
        uniform vec4 uShield, uPanel;
        ${DISPLAY}
        ${BREATH}
        ${light ? READ_SCENE_SMOOTH : READ_SCENE}

        float cleared(vec2 uv) {
          vec4 m = texture2D(uMask, uv);
          // Bajo los textos el vaho se conserva para que siempre se lean.
          vec2 q = abs(uv - uShield.xy) - uShield.zw;
          float inside = 1.0 - smoothstep(-0.02, 0.06, max(q.x * uAspect, q.y));
          return max(m.r * (1.0 - inside * 0.86), m.g * uMark);
        }
        void main() {
          float open = cleared(vUv);
          float right = cleared(vUv + vec2(uPixel.x * 2.5, 0.0)), up = cleared(vUv + vec2(0.0, uPixel.y * 2.5));
          vec2 slope = vec2(open - right, open - up);
          float fog = uFog * (1.0 - smoothstep(0.18, 0.72, open));

          vec3 sharp = display(readScene(vUv + slope * 0.035 * uFog));

          vec3 color = sharp;
          vec2 p = vec2(vUv.x * uAspect, vUv.y);
          float grain = texture2D(uNoise, p * 3.1).r;
          if (fog > 0.003) {
            // Condensación: miles de gotas diminutas que dispersan la luz.
            float streak = texture2D(uNoise, vec2(p.x * 1.1, p.y * 0.07)).g * 0.5 + texture2D(uNoise, p * 0.6).b * 0.5;
            vec3 behind = display(texture2D(uBlur, vUv + (grain - 0.5) * 0.006).rgb * 2.1);
            color = mix(sharp, breath(behind, streak) + (grain - 0.5) * 0.045, fog);
          }

          // Agua acumulada en el borde de cada trazo.
          float light = dot(slope, normalize(vec2(-0.7, 0.8)));
          color += (max(light, 0.0) * 0.42 + min(light, 0.0) * 0.16) * uFog;


          // Panel de vidrio esmerilado: usa el mismo desenfoque, sin pagar otro en CSS.
          if (uPanel.z > 0.0) {
            vec2 q = abs(p - vec2(uPanel.x * uAspect, uPanel.y)) - vec2(uPanel.z * uAspect, uPanel.w) + uCorner;
            float inside = smoothstep(uPixel.y, -uPixel.y, length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - uCorner);
            if (inside > 0.0) {
              vec3 soft = display(texture2D(uBlur, vUv + (grain - 0.5) * 0.004).rgb);
              soft = mix(soft, vec3(0.035, 0.125, 0.120), 0.52) + (grain - 0.5) * 0.02;
              color = mix(color, soft, inside * (1.0 - fog));
            }
          }

          float vignette = smoothstep(1.35, 0.35, length((vUv - 0.5) * vec2(1.15, 1.0)) * 1.6);
          color *= mix(1.0, 0.72 + 0.28 * vignette, 1.0 - fog);
          color += (texture2D(uNoise, gl_FragCoord.xy / 256.0 + fract(uTime * vec2(7.13, 3.71))).r - 0.5) * 0.016;
          gl_FragColor = vec4(color, 1.0);
        }
      `,
    );

    this.quad = new Mesh(new PlaneGeometry(2, 2), this.maskPass);
    this.quad.frustumCulled = false;
    this.quadScene.add(this.quad);

    // Cada gota es una lente: muestra la escena al revés, con el vaho reflejado.
    this.dropPass = new ShaderMaterial({
      depthTest: false,
      depthWrite: false,
      transparent: true,
      blending: NormalBlending,
      uniforms: { uAspect: { value: 1 }, uFog: { value: 1 }, uScene: { value: null }, uBlur: { value: null } },
      vertexShader: /* glsl */ `
        attribute vec4 drop;
        uniform float uAspect;
        varying vec2 vAt, vScreen;
        varying float vStretch;
        void main() {
          vAt = position.xy * 1.08;
          vStretch = drop.w;
          vec2 at = drop.xy + vAt * drop.z * vec2(1.0, 1.0 + drop.w * 0.5);
          vScreen = vec2(at.x / uAspect, at.y);
          gl_Position = vec4(vScreen * 2.0 - 1.0, 0.0, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        varying vec2 vAt, vScreen;
        varying float vStretch;
        uniform sampler2D uScene, uBlur;
        uniform float uFog;
        ${DISPLAY}
        ${BREATH}
        void main() {
          vec2 p = vAt;
          p.x *= 1.0 + max(p.y, 0.0) * vStretch * 1.1; // la que cae se afina arriba
          float r = length(p);
          float soft = fwidth(r) * 1.4;
          float shape = 1.0 - smoothstep(1.0 - soft, 1.0, r);
          if (shape < 0.004) discard;
          float dome = sqrt(max(1.0 - r * r, 0.0));
          vec3 through = display(texture2D(uScene, vScreen - p * 0.075).rgb);
          vec3 veil = breath(display(texture2D(uBlur, vScreen).rgb * 2.1), 0.5);
          // La luz entra por arriba y se junta abajo, al contrario que en una esfera.
          vec3 color = mix(veil * mix(0.72, 1.16, smoothstep(0.75, -0.85, p.y)), through, 0.34 * dome);
          color *= 1.0 - 0.20 * smoothstep(0.62, 1.0, r) * smoothstep(-0.4, 0.8, p.y);
          color += pow(max(dot(vec3(p, dome), normalize(vec3(-0.42, 0.56, 0.72))), 0.0), 46.0) * 0.9;
          gl_FragColor = vec4(color, shape * smoothstep(0.02, 0.3, uFog));
        }
      `,
    });

    const plane = new PlaneGeometry(2, 2);
    this.dropGeometry.setAttribute("position", plane.getAttribute("position"));
    this.dropGeometry.setIndex(plane.getIndex());
    this.dropGeometry.setAttribute("drop", this.dropData);
    const drops = new Mesh(
      this.dropGeometry,
      this.dropPass,
    );
    drops.frustumCulled = false;
    this.dropScene.add(drops);
    this.scatter();
  }

  resize(width: number, height: number): void {
    const reshaped = Math.abs(this.aspect - width / height) > 0.01;
    this.aspect = width / height;
    if (reshaped) {
      const scale = 760 / Math.max(width, height);
      for (const mask of this.masks) mask.setSize(Math.round(width * scale), Math.round(height * scale));
    }
    this.blurs[0].setSize(width >> 2, height >> 2);
    this.blurs[1].setSize(width >> 3, height >> 3);
    this.blurs[2].setSize(width >> 3, height >> 3);
    // Si solo cambió el detalle, las gotas y la marca se quedan donde están.
    if (!reshaped) return;
    this.scatter();
    if (this.markDone && this.markPath) this.writeMark(this.markPath, true);
  }

  /** Limpia el vidrio entre dos puntos en coordenadas de pantalla (0 a 1, origen arriba). */
  wipe(x1: number, y1: number, x2: number, y2: number, radius = 0.034): void {
    const [ax, ay, bx, by] = [x1 * this.aspect, 1 - y1, x2 * this.aspect, 1 - y2];
    this.strokes.push({ x1: ax, y1: ay, x2: bx, y2: by, radius, mark: false, strength: 1 });
    const length = Math.hypot(bx - ax, by - ay);
    this.wiped += length;
    if (Math.random() < length * 1.6) this.drip(bx, by - radius * 0.7);
    for (const drop of this.drops) {
      if (Math.hypot(drop.x - bx, drop.y - by) < radius) drop.radius = 0;
    }
  }

  /** Distancia limpiada a mano, medida en altos de pantalla. */
  get wipedLength(): number {
    return this.wiped;
  }

  resetWiped(): void {
    this.wiped = 0;
  }

  /** Escribe la marca siguiendo su trazo, como si la hiciera un dedo. */
  writeMark(path: SVGPathElement, instantly: boolean): void {
    this.markPath = path;
    this.markLength = path.getTotalLength();
    this.markAt = 0;
    this.markPoint = null;
    this.markDone = false;
    if (instantly) this.advanceMark(this.markLength);
  }

  render(renderer: WebGLRenderer, scene: WebGLRenderTarget, state: GlassState, time: number, delta: number, zones: GlassZones): void {
    if (this.markAt >= 0 && this.markAt < this.markLength) this.advanceMark(delta * 1050);
    this.moveDrops(delta, state.fog);
    this.asleep += delta;
    if (state.fog > 0.004 || this.strokes.length) {
      this.updateMask(renderer, this.asleep);
      this.asleep = 0;
    }

    if (state.fog > 0.004 || zones.panel.z > 0) {
      const [quarter, eighth, final] = this.blurs;
      const blur = (from: WebGLRenderTarget, to: WebGLRenderTarget, x: number, y: number) => {
        this.blurPass.uniforms.uSource!.value = from.texture;
        (this.blurPass.uniforms.uStep!.value as Vector2).set(x / to.width, y / to.height);
        this.draw(renderer, this.blurPass, to);
      };
      blur(scene, quarter, 0.7, 0.7);
      blur(quarter, eighth, 1.2, 0);
      blur(eighth, final, 0, 1.2);
      blur(final, eighth, 2.6, 0);
      blur(eighth, final, 0, 2.6);
    }

    const { uniforms } = this.finalPass;
    uniforms.uScene!.value = scene.texture;
    uniforms.uBlur!.value = this.blurs[2].texture;
    uniforms.uMask!.value = this.masks[0].texture;
    (uniforms.uPixel!.value as Vector2).set(1 / this.masks[0].width, 1 / this.masks[0].height);
    (uniforms.uTexel!.value as Vector2).set(1 / scene.width, 1 / scene.height);
    uniforms.uAspect!.value = this.aspect;
    uniforms.uFog!.value = state.fog;
    uniforms.uMark!.value = state.mark;
    uniforms.uTime!.value = time;
    (uniforms.uShield!.value as Vector4).copy(zones.shield);
    (uniforms.uPanel!.value as Vector4).copy(zones.panel);
    uniforms.uCorner!.value = zones.corner;
    this.draw(renderer, this.finalPass, null);

    if (state.fog < 0.02) return;
    const drop = this.dropPass.uniforms;
    drop.uAspect!.value = this.aspect;
    drop.uFog!.value = state.fog;
    drop.uScene!.value = scene.texture;
    drop.uBlur!.value = this.blurs[2].texture;
    renderer.render(this.dropScene, this.camera);
  }

  private draw(renderer: WebGLRenderer, material: ShaderMaterial, to: WebGLRenderTarget | null): void {
    this.quad.material = material;
    renderer.setRenderTarget(to);
    renderer.render(this.quadScene, this.camera);
  }

  private updateMask(renderer: WebGLRenderer, delta: number): void {
    const batch = this.strokes.splice(0, MAX_STROKES);
    const { uniforms } = this.maskPass;
    batch.forEach((stroke, i) => {
      (uniforms.uStrokes!.value as Vector4[])[i]!.set(stroke.x1, stroke.y1, stroke.x2, stroke.y2);
      (uniforms.uShapes!.value as Vector3[])[i]!.set(stroke.radius, stroke.mark ? 1 : 0, stroke.strength);
    });
    uniforms.uCount!.value = batch.length;
    uniforms.uPrevious!.value = this.masks[0].texture;
    uniforms.uAspect!.value = this.aspect;
    uniforms.uRegrow!.value = delta / 14;
    this.draw(renderer, this.maskPass, this.masks[1]);
    this.masks.reverse();
  }

  private advanceMark(distance: number): void {
    const path = this.markPath;
    if (!path) return;
    // La marca ocupa el ancho disponible sin pasarse del alto en pantallas bajas.
    const width = Math.min(this.aspect * 0.86, 1.46);
    const scale = width / MARK_BOX.width;
    const left = (this.aspect - width) / 2;
    const top = this.aspect < 0.8 ? 0.80 : 0.86;
    const radius = 12.5 * scale;
    const end = Math.min(this.markLength, this.markAt + distance);
    for (; this.markAt < end; this.markAt += 7) {
      const at = path.getPointAtLength(this.markAt);
      const before = this.markPoint;
      // Un salto grande es el dedo levantándose para cruzar la «t».
      if (before && Math.hypot(at.x - before.x, at.y - before.y) < 24) {
        this.strokes.push({
          x1: left + before.x * scale, y1: top - before.y * scale,
          x2: left + at.x * scale, y2: top - at.y * scale,
          radius, mark: true, strength: 1,
        });
        if (at.y > 225 && at.y > before.y && Math.random() < 0.11) this.drip(left + at.x * scale, top - at.y * scale - radius * 0.6);
      }
      this.markPoint = at;
    }
    if (end >= this.markLength) {
      this.markAt = this.markLength;
      this.markDone = true;
    }
  }

  private scatter(): void {
    this.drops = Array.from({ length: RESTING_DROPS }, () => ({
      x: Math.random() * this.aspect,
      y: Math.random(),
      radius: restingRadius(),
      speed: 0,
      wait: 4 + Math.random() * 60,
      falling: false,
    }));
  }

  private drip(x: number, y: number): void {
    if (this.drops.length >= MAX_DROPS) this.drops.splice(RESTING_DROPS, 1);
    this.drops.push({ x, y, radius: 0.0045 + Math.random() * 0.0055, speed: 0, wait: 0.2 + Math.random() * 1.4, falling: true });
  }

  private moveDrops(delta: number, fog: number): void {
    const data = this.dropData.array as Float32Array;
    let count = 0;
    for (const drop of this.drops) {
      drop.wait -= delta;
      if (drop.wait < 0 && fog > 0.05) {
        // Las gotas gruesas terminan por caer; las pequeñas se quedan.
        if (!drop.falling && drop.radius > 0.0095) drop.falling = true;
        if (drop.falling) {
          drop.speed += (0.05 + drop.radius * 24 - drop.speed) * Math.min(1, delta * 2.2);
          const from = drop.y;
          drop.y -= drop.speed * delta;
          drop.x += Math.sin(drop.y * 70 + drop.radius * 900) * delta * 0.006;
          drop.radius -= delta * 0.00035;
          this.strokes.push({ x1: drop.x, y1: from, x2: drop.x, y2: drop.y, radius: drop.radius * 0.9, mark: false, strength: 0.52 });
          if (Math.random() < delta * 0.9) {
            drop.wait = Math.random() * 1.2;
            drop.speed *= 0.2;
          }
        } else {
          drop.wait = 8;
        }
      }
      if (drop.radius > 0.001 && drop.y > -0.05) {
        data.set([drop.x, drop.y, drop.radius, drop.falling ? 1 : 0], count * 4);
        count++;
      }
    }
    // Las que salieron de la pantalla vuelven como rocío nuevo en otro punto.
    this.drops = this.drops.filter((drop, i) => {
      if (drop.radius > 0.001 && drop.y > -0.05) return true;
      if (i >= RESTING_DROPS) return false;
      Object.assign(drop, { x: Math.random() * this.aspect, y: Math.random(), radius: restingRadius(), speed: 0, wait: 10 + Math.random() * 50, falling: false });
      return true;
    });
    this.dropGeometry.instanceCount = count;
    this.dropData.needsUpdate = true;
  }
}

/** Muchas gotas pequeñas y unas pocas grandes, como en un vidrio de verdad. */
function restingRadius(): number {
  return 0.0034 + Math.random() ** 4 * 0.0125;
}

function target(): WebGLRenderTarget {
  return new WebGLRenderTarget(1, 1, { type: HalfFloatType, minFilter: LinearFilter, magFilter: LinearFilter, depthBuffer: false, stencilBuffer: false });
}

function colorTarget(): WebGLRenderTarget {
  return new WebGLRenderTarget(1, 1, { type: UnsignedInt101111Type, format: RGBFormat, minFilter: LinearFilter, magFilter: LinearFilter, depthBuffer: false });
}

function pass(uniforms: ShaderMaterial["uniforms"], fragmentShader: string): ShaderMaterial {
  return new ShaderMaterial({ uniforms, vertexShader: SCREEN_VERTEX, fragmentShader, depthTest: false, depthWrite: false, blending: NoBlending });
}
