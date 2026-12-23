import {
  AdditiveBlending,
  BackSide,
  BoxGeometry,
  CanvasTexture,
  Color,
  CylinderGeometry,
  DataTexture,
  DoubleSide,
  Group,
  LatheGeometry,
  LinearFilter,
  LinearMipmapLinearFilter,
  Mesh,
  MeshBasicMaterial,
  MeshPhysicalMaterial,
  PlaneGeometry,
  PMREMGenerator,
  RepeatWrapping,
  Scene,
  ShaderMaterial,
  SRGBColorSpace,
  type Texture,
  Vector2,
  type WebGLRenderer,
} from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { NOISE_3D } from "./glsl";

const BLOCK = { width: 1.72, height: 2.24, depth: 0.76, radius: 0.17 };
const DROP = { radius: 0.66, half: 0.84, depth: 0.44, y: 0.1 };
const LABEL = { width: 1024, height: 256 };

/** Un bloque de vidrio con una gota de perfume suspendida dentro. */
export class Bottle {
  readonly group = new Group();
  private readonly liquid: ShaderMaterial;
  private readonly rim: ShaderMaterial;
  private readonly label = document.createElement("canvas");
  private readonly labelTexture: CanvasTexture;
  private readonly slosh = new Vector2();
  private readonly sloshSpeed = new Vector2();
  private lastTurn = 0;
  private lastTilt = 0;

  constructor(renderer: WebGLRenderer, light: boolean) {
    const environment = studio(renderer);

    const glass = new Mesh(
      new RoundedBoxGeometry(BLOCK.width, BLOCK.height, BLOCK.depth, 8, BLOCK.radius),
      new MeshPhysicalMaterial({
        transmission: 1,
        roughness: 0.03,
        ior: 1.48,
        thickness: 0.95,
        attenuationColor: new Color("#b5ddd3"),
        attenuationDistance: 2.6,
        // Separar los colores triplica las lecturas: solo en equipos con margen.
        dispersion: light ? 0 : 0.35,
        envMap: environment,
        envMapIntensity: 1.15,
        normalMap: dew(512, 520),
        normalScale: new Vector2(0.5, 0.5),
      }),
    );

    this.liquid = new ShaderMaterial({
      side: DoubleSide,
      uniforms: {
        uTime: { value: 0 },
        uColor: { value: new Color() },
        uLevel: { value: 0.42 },
        uSlosh: { value: this.slosh },
      },
      vertexShader: /* glsl */ `
        varying vec3 vLocal, vNormal2, vView;
        void main() {
          vLocal = position;
          vec4 view = modelViewMatrix * vec4(position, 1.0);
          vNormal2 = normalMatrix * normal;
          vView = -view.xyz;
          gl_Position = projectionMatrix * view;
        }
      `,
      fragmentShader: /* glsl */ `
        varying vec3 vLocal, vNormal2, vView;
        uniform float uTime, uLevel;
        uniform vec2 uSlosh;
        uniform vec3 uColor;
        ${NOISE_3D}
        void main() {
          float ripple = sin(vLocal.x * 9.0 + uTime * 1.6) * 0.006 + sin(vLocal.z * 14.0 - uTime * 2.1) * 0.005;
          float surface = uLevel + dot(vLocal.xz, uSlosh) + ripple;
          if (vLocal.y > surface) discard;

          // Las caras internas que asoman por arriba hacen de superficie del líquido.
          if (!gl_FrontFacing) { gl_FragColor = vec4(uColor * 1.9 + 0.05, 1.0); return; }

          vec3 n = normalize(vNormal2), v = normalize(vView);
          float facing = clamp(dot(n, v), 0.0, 1.0);
          float smoke = noise3(vLocal * vec3(2.4, 1.7, 2.4) + vec3(0.0, -uTime * 0.10, uTime * 0.05));
          // Más grosor, más color; en los bordes la luz atraviesa menos perfume.
          vec3 deep = uColor * uColor * 0.75 + uColor * 0.12;
          vec3 color = mix(uColor * 1.35, deep, facing * 0.72);
          color *= 0.62 + smoke * 0.85;
          float through = smoothstep(-0.9, 0.9, vLocal.y * 0.4 - vLocal.x * 1.1);
          color += uColor * through * 0.55;
          float caustic = pow(1.0 - abs(noise3(vLocal * 5.0 + smoke * 1.5 + uTime * 0.2) * 2.0 - 1.0), 9.0);
          color += uColor * caustic * (0.5 - vLocal.y) * 0.9;
          color += (uColor + 0.12) * smoothstep(0.035, 0.0, surface - vLocal.y) * 0.8;
          vec3 half1 = normalize(normalize(vec3(-0.6, 0.7, 0.8)) + v);
          color += pow(max(dot(n, half1), 0.0), 90.0) * 1.6;
          color += pow(1.0 - facing, 4.0) * (uColor * 0.8 + 0.05);
          gl_FragColor = vec4(color, 1.0);
        }
      `,
    });

    const cavity = dropGeometry();
    const liquid = new Mesh(cavity, this.liquid);

    // Contorno de la cavidad: el brillo fino donde el vidrio se vuelve aire.
    this.rim = new ShaderMaterial({
      transparent: true,
      depthTest: false,
      depthWrite: false,
      blending: AdditiveBlending,
      uniforms: { uColor: { value: new Color() } },
      vertexShader: /* glsl */ `
        varying vec3 vNormal2, vView;
        void main() {
          vec4 view = modelViewMatrix * vec4(position, 1.0);
          vNormal2 = normalMatrix * normal; vView = -view.xyz;
          gl_Position = projectionMatrix * view;
        }
      `,
      fragmentShader: /* glsl */ `
        varying vec3 vNormal2, vView;
        uniform vec3 uColor;
        void main() {
          vec3 n = normalize(vNormal2), v = normalize(vView);
          float edge = pow(1.0 - clamp(dot(n, v), 0.0, 1.0), 3.5);
          float window = smoothstep(0.90, 0.97, dot(n, normalize(vec3(-0.55, 0.45, 0.75))));
          gl_FragColor = vec4(mix(vec3(0.75, 0.9, 0.87), uColor, 0.35) * edge * 0.42 + window * 0.5, 1.0);
        }
      `,
    });
    const rim = new Mesh(cavity, this.rim);
    rim.renderOrder = 5;

    for (const mesh of [liquid, rim]) {
      mesh.position.y = DROP.y;
      mesh.scale.set(1, 1, DROP.depth);
    }

    const metal = new MeshPhysicalMaterial({ color: "#c9d2ce", metalness: 1, roughness: 0.27, anisotropy: 0.7, envMap: environment, envMapIntensity: 1.25 });
    const collar = new Mesh(new CylinderGeometry(0.2, 0.22, 0.09, 48), metal);
    collar.position.y = BLOCK.height / 2 + 0.03;
    const cap = new Mesh(capGeometry(), metal);
    cap.position.y = BLOCK.height / 2 + 0.07;

    this.label.width = LABEL.width;
    this.label.height = LABEL.height;
    this.labelTexture = new CanvasTexture(this.label);
    // Sin versiones reducidas, el nombre se ve dentado cuando el frasco está lejos.
    this.labelTexture.minFilter = LinearMipmapLinearFilter;
    this.labelTexture.generateMipmaps = true;
    this.labelTexture.anisotropy = 4;
    this.labelTexture.colorSpace = SRGBColorSpace;
    const label = new Mesh(new PlaneGeometry(1.36, 0.34), new MeshBasicMaterial({ map: this.labelTexture, transparent: true, depthWrite: false, opacity: 0.92 }));
    label.position.set(0, -0.89, BLOCK.depth / 2 + 0.004);
    label.renderOrder = 6;

    this.group.add(liquid, glass, rim, collar, cap, label);
  }

  /** Graba el nombre en el vidrio. */
  engrave(name: string, detail: string): void {
    const context = this.label.getContext("2d");
    if (!context) return;
    context.clearRect(0, 0, LABEL.width, LABEL.height);
    context.textAlign = "center";
    context.fillStyle = "#eef5f2";
    const family = '"Google Sans Flex", sans-serif';
    let size = 132;
    do {
      context.font = `400 ${size}px ${family}`;
      size -= 4;
    } while (context.measureText(name).width > LABEL.width - 60 && size > 40);
    context.fillText(name, LABEL.width / 2, 124);
    context.globalAlpha = 0.9;
    context.font = `450 62px ${family}`;
    context.fillText(detail, LABEL.width / 2, 216);
    context.globalAlpha = 1;
    this.labelTexture.needsUpdate = true;
  }

  update(time: number, delta: number, color: Color): void {
    (this.liquid.uniforms.uTime as { value: number }).value = time;
    (this.liquid.uniforms.uColor as { value: Color }).value.copy(color);
    (this.rim.uniforms.uColor as { value: Color }).value.copy(color);

    // El líquido llega tarde a cada giro: un resorte amortiguado por eje.
    const { x: tilt, y: turn } = this.group.rotation;
    const step = Math.min(delta, 1 / 30);
    this.sloshSpeed.x += (-(turn - this.lastTurn) * 5 - this.slosh.x * 46 * step) - this.sloshSpeed.x * 2.4 * step;
    this.sloshSpeed.y += ((tilt - this.lastTilt) * 5 - this.slosh.y * 46 * step) - this.sloshSpeed.y * 2.4 * step;
    this.slosh.addScaledVector(this.sloshSpeed, step).clampScalar(-0.35, 0.35);
    this.lastTurn = turn;
    this.lastTilt = tilt;
  }
}

/** Perfil de gota: esfera abajo, punta que se alarga hasta el cuello. */
function dropGeometry(): LatheGeometry {
  const profile: Vector2[] = [new Vector2(0.045, 1.0)];
  for (let i = 0; i <= 64; i++) {
    const angle = (i / 64) * Math.PI;
    const radius = DROP.radius * Math.sin(angle) * Math.sin(angle / 2) ** 1.6 * 1.18;
    const neck = angle < Math.PI / 2 ? 0.045 : 0;
    profile.push(new Vector2(Math.max(radius, neck), Math.cos(angle) * DROP.half));
  }
  return new LatheGeometry(profile.reverse(), 72);
}

function capGeometry(): LatheGeometry {
  const [radius, height, bevel] = [0.33, 0.46, 0.05];
  const profile = [new Vector2(0, 0), new Vector2(radius - 0.02, 0), new Vector2(radius, 0.02)];
  for (let i = 0; i <= 8; i++) {
    const angle = (i / 8) * (Math.PI / 2);
    profile.push(new Vector2(radius - bevel + Math.cos(angle) * bevel, height - bevel + Math.sin(angle) * bevel));
  }
  profile.push(new Vector2(0, height));
  return new LatheGeometry(profile, 72);
}

/** Mapa de normales con gotas de rocío sobre el vidrio. */
function dew(size: number, count: number): DataTexture {
  const height = new Float32Array(size * size);
  let seed = 7;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < count; i++) {
    const [cx, cy, r] = [random() * size, random() * size, 1.6 + random() ** 5 * 11];
    for (let y = Math.floor(cy - r); y <= cy + r; y++) {
      for (let x = Math.floor(cx - r); x <= cx + r; x++) {
        const d = ((x - cx) ** 2 + (y - cy) ** 2) / (r * r);
        if (d >= 1) continue;
        const at = ((y + size) % size) * size + ((x + size) % size);
        height[at] = Math.max(height[at] ?? 0, Math.sqrt(1 - d) * r * 0.62);
      }
    }
  }
  const data = new Uint8Array(size * size * 4);
  const h = (x: number, y: number) => height[((y + size) % size) * size + ((x + size) % size)] ?? 0;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const [nx, ny] = [(h(x - 1, y) - h(x + 1, y)) / 2, (h(x, y - 1) - h(x, y + 1)) / 2];
      const length = Math.hypot(nx, ny, 1);
      data.set([(nx / length) * 127 + 128, (ny / length) * 127 + 128, 127 / length + 128, 255], (y * size + x) * 4);
    }
  }
  const texture = new DataTexture(data, size, size);
  texture.wrapS = texture.wrapT = RepeatWrapping;
  texture.magFilter = texture.minFilter = LinearFilter;
  texture.needsUpdate = true;
  return texture;
}

/** Estudio de fotografía: una ventana alta a la izquierda, igual que en las fotos. */
function studio(renderer: WebGLRenderer): Texture {
  const room = new Scene();
  const box = new BoxGeometry();
  room.add(new Mesh(new BoxGeometry(24, 24, 24), new MeshBasicMaterial({ color: "#0a1f1e", side: BackSide })));
  const panel = (color: string, power: number, position: [number, number, number], scale: [number, number, number]) => {
    const material = new MeshBasicMaterial({ color: new Color(color).multiplyScalar(power) });
    const mesh = new Mesh(box, material);
    mesh.position.set(...position);
    mesh.scale.set(...scale);
    mesh.lookAt(0, 0, 0);
    room.add(mesh);
  };
  panel("#e6f2ee", 9, [-8, 4, 5], [2.2, 9, 0.1]);
  panel("#dfeeea", 5, [-3, 10, 1], [7, 3, 0.1]);
  panel("#ffd9b0", 4, [9, 1, 3], [0.8, 8, 0.1]);
  panel("#a9d6cd", 2.5, [5, -3, -9], [8, 3, 0.1]);
  panel("#ffffff", 3, [1, 3, 10], [1.2, 3, 0.1]);
  const generator = new PMREMGenerator(renderer);
  const target = generator.fromScene(room, 0.02);
  generator.dispose();
  room.traverse((object) => {
    if (object instanceof Mesh) {
      object.geometry.dispose();
      object.material.dispose();
    }
  });
  return target.texture;
}
