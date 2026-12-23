import {
  Color,
  LinearFilter,
  Mesh,
  NoBlending,
  OrthographicCamera,
  PlaneGeometry,
  Scene,
  ShaderMaterial,
  SRGBColorSpace,
  Texture,
  TextureLoader,
  UnsignedInt101111Type,
  RGBFormat,
  Vector2,
  Vector4,
  WebGLRenderTarget,
  type WebGLRenderer,
} from "three";
import { SCREEN_VERTEX } from "./glsl";

const PHOTO_ASPECT = 1.6;
const LIGHTS = 16;

/**
 * Fondo de la escena: luces de ciudad desenfocadas o la foto de una materia.
 * Es un objeto de la escena, y no CSS, para que el vidrio lo refracte.
 */
export class Backdrop {
  readonly mesh: Mesh<PlaneGeometry, ShaderMaterial>;
  private readonly requested = new Map<string, Promise<Texture>>();
  private readonly ready = new Map<string, Texture>();
  private readonly loader = new TextureLoader();
  private readonly blank = new Texture();
  private shown: [from: string, to: string, blend: number] | null = null;

  /** Las luces son manchas suaves: basta dibujarlas pequeñas y ampliarlas. */
  private readonly night = new WebGLRenderTarget(1, 1, { type: UnsignedInt101111Type, format: RGBFormat, minFilter: LinearFilter, magFilter: LinearFilter, depthBuffer: false });
  private readonly nightScene = new Scene();
  private readonly nightCamera = new OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private readonly nightPass: ShaderMaterial;
  private readonly lamps = Array.from({ length: LIGHTS }, (_, i) => ({
    x: fraction(i, 1.7),
    y: 0.14 + fraction(i, 8.3) * 0.7,
    depth: (i % 3) / 2,
    radius: (0.024 + (i % 3) * 0.03) * (0.7 + 0.6 * fraction(i, 3.1)),
    pick: fraction(i, 5.9),
  }));

  constructor(private readonly folder: string, private readonly suffix: string, noise: Texture) {
    this.nightPass = new ShaderMaterial({
      depthTest: false,
      depthWrite: false,
      blending: NoBlending,
      uniforms: {
        uAspect: { value: 1 },
        uTint: { value: new Color() },
        uLamps: { value: Array.from({ length: LIGHTS }, () => new Vector4()) },
        uHues: { value: Array.from({ length: LIGHTS }, () => new Color()) },
      },
      vertexShader: SCREEN_VERTEX,
      fragmentShader: /* glsl */ `
        varying vec2 vUv;
        uniform float uAspect;
        uniform vec3 uTint;
        uniform vec4 uLamps[${LIGHTS}];
        uniform vec3 uHues[${LIGHTS}];
        void main() {
          float rise = smoothstep(1.1, -0.1, distance(vUv, vec2(0.24, 0.9)));
          vec3 color = mix(vec3(0.004, 0.018, 0.020), vec3(0.030, 0.105, 0.100), rise * 0.8);
          color += uTint * 0.16 * smoothstep(0.75, 0.0, distance(vUv, vec2(0.52, 0.46)));
          vec2 p = vec2(vUv.x * uAspect, vUv.y);
          for (int i = 0; i < ${LIGHTS}; i++) {
            float d = distance(p, uLamps[i].xy) / uLamps[i].z;
            color += uHues[i] * smoothstep(1.0, 0.86, d) * (0.55 + 0.45 * smoothstep(0.55, 1.0, d)) * uLamps[i].w;
          }
          gl_FragColor = vec4(color, 1.0);
        }
      `,
    });
    const quad = new Mesh(new PlaneGeometry(2, 2), this.nightPass);
    quad.frustumCulled = false;
    this.nightScene.add(quad);

    this.mesh = new Mesh(
      new PlaneGeometry(2, 2),
      new ShaderMaterial({
        depthTest: false,
        depthWrite: false,
        uniforms: {
          uTime: { value: 0 },
          uView: { value: new Vector2(1, 1) },
          uPointer: { value: new Vector2() },
          uTint: { value: new Color() },
          uNight: { value: this.night.texture },
          uNoise: { value: noise },
          uFrom: { value: this.blank },
          uTo: { value: this.blank },
          uBlend: { value: 0 },
          uPhoto: { value: 0 },
          uDim: { value: 1 },
        },
        vertexShader: /* glsl */ `varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 1.0, 1.0); }`,
        fragmentShader: /* glsl */ `
          varying vec2 vUv;
          uniform float uTime, uBlend, uPhoto, uDim;
          uniform vec2 uView, uPointer;
          uniform vec3 uTint;
          uniform sampler2D uFrom, uTo, uNight, uNoise;

          vec2 cover(vec2 uv) {
            float screen = uView.x / uView.y;
            vec2 fit = screen > ${PHOTO_ASPECT.toFixed(2)} ? vec2(1.0, ${PHOTO_ASPECT.toFixed(2)} / screen) : vec2(screen / ${PHOTO_ASPECT.toFixed(2)}, 1.0);
            return (uv - 0.5) * fit * 0.94 + 0.5 + uPointer * 0.012;
          }

          void main() {
            vec3 color = vec3(0.0);
            if (uPhoto < 0.999) color = texture2D(uNight, vUv).rgb * (1.0 - uPhoto);
            if (uPhoto > 0.001) {
              vec2 uv = cover(vUv);
              if (uBlend < 0.001) {
                color += texture2D(uFrom, uv).rgb * uPhoto;
              } else {
                // La foto siguiente entra como una gota que escurre: distorsión, no fundido.
                float n = texture2D(uNoise, vUv * vec2(1.0, 0.45) + vec2(0.0, uTime * 0.01)).b * 0.65 + texture2D(uNoise, vUv * 0.7).g * 0.35;
                float front = smoothstep(0.0, 1.0, clamp((uBlend * 1.7 - (1.0 - vUv.y) * 0.45 - n * 0.55) * 2.6, 0.0, 1.0));
                float bend = front * (1.0 - front) * 4.0;
                vec2 push = vec2(n - 0.5, -0.6) * bend * 0.10;
                color += (mix(texture2D(uFrom, uv + push).rgb, texture2D(uTo, uv - push * 0.7).rgb, front) + uTint * bend * 0.12) * uPhoto;
              }
            }
            gl_FragColor = vec4(color * uDim, 1.0);
          }
        `,
      }),
    );
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = -10;
  }

  resize(width: number, height: number): void {
    this.night.setSize(Math.max(1, width >> 2), Math.max(1, height >> 2));
    (this.mesh.material.uniforms.uView!.value as Vector2).set(width, height);
    this.nightPass.uniforms.uAspect!.value = width / height;
  }

  update(renderer: WebGLRenderer, time: number, tint: Color, pointer: Vector2, photo: number, dim: number): void {
    const { uniforms } = this.mesh.material;
    uniforms.uTime!.value = time;
    uniforms.uPhoto!.value = photo;
    uniforms.uDim!.value = dim;
    (uniforms.uTint!.value as Color).copy(tint);
    (uniforms.uPointer!.value as Vector2).copy(pointer);
    if (photo >= 0.999) return;

    const night = this.nightPass.uniforms;
    const aspect = night.uAspect!.value as number;
    (night.uTint!.value as Color).copy(tint);
    this.lamps.forEach((lamp, i) => {
      const pulse = 0.8 + 0.2 * Math.sin(time * (0.2 + lamp.pick * 0.4) + i * 2);
      (night.uLamps!.value as Vector4[])[i]!.set(
        lamp.x * aspect + pointer.x * (0.01 + lamp.depth * 0.035) + Math.sin(time * 0.05 + i) * 0.012,
        lamp.y + pointer.y * (0.01 + lamp.depth * 0.035),
        lamp.radius,
        (0.5 - lamp.depth * 0.37) * pulse,
      );
      const hue = (night.uHues!.value as Color[])[i]!;
      if (lamp.pick < 0.45) hue.setRGB(1, 0.56, 0.2);
      else if (lamp.pick < 0.75) hue.copy(tint).multiplyScalar(2.2).addScalar(0.03);
      else hue.setRGB(0.42, 0.78, 0.74);
    });
    renderer.setRenderTarget(this.night);
    renderer.render(this.nightScene, this.nightCamera);
  }

  preload(slugs: readonly string[]): Promise<unknown> {
    return Promise.all(slugs.map((slug) => this.load(slug)));
  }

  /** Muestra la mezcla entre dos fotos; las que faltan se piden en ese momento. */
  show(from: string, to: string, blend: number): void {
    this.shown = [from, to, blend];
    const { uniforms } = this.mesh.material;
    const [a, b] = [this.ready.get(from), this.ready.get(to)];
    for (const [slug, photo] of [[from, a], [to, b]] as const) if (!photo) void this.load(slug).catch(() => undefined);
    // Mientras carga la que toca se conserva la anterior, nunca una equivocada.
    if (a) uniforms.uFrom!.value = a;
    if (b) uniforms.uTo!.value = b;
    uniforms.uBlend!.value = a && b ? blend : 0;
  }

  private load(slug: string): Promise<Texture> {
    let photo = this.requested.get(slug);
    if (!photo) {
      photo = this.loader.loadAsync(`${this.folder}/${slug}${this.suffix}.webp`).then((texture) => {
        texture.colorSpace = SRGBColorSpace;
        this.ready.set(slug, texture);
        if (this.shown?.slice(0, 2).includes(slug)) this.show(...this.shown);
        return texture;
      });
      photo.catch(() => this.requested.delete(slug)); // permite reintentar más tarde
      this.requested.set(slug, photo);
    }
    return photo;
  }
}

/** Valor fijo entre 0 y 1 para repartir las luces sin que cambien al recargar. */
function fraction(i: number, salt: number): number {
  const value = Math.sin(i * 127.1 + salt * 311.7) * 43758.5453;
  return value - Math.floor(value);
}
