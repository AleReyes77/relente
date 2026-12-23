import { AdditiveBlending, BufferGeometry, Color, Float32BufferAttribute, Points, ShaderMaterial, Vector2 } from "three";

/** Gotas mínimas que caen despacio alrededor del frasco. */
export class Mist {
  readonly points: Points<BufferGeometry, ShaderMaterial>;

  constructor(count: number) {
    const positions = new Float32Array(count * 3).map((_, i) => (Math.random() - 0.5) * ([9, 6, 5][i % 3] ?? 1));
    const seeds = new Float32Array(count).map(() => Math.random());
    const geometry = new BufferGeometry();
    geometry.setAttribute("position", new Float32BufferAttribute(positions, 3));
    geometry.setAttribute("seed", new Float32BufferAttribute(seeds, 1));
    this.points = new Points(
      geometry,
      new ShaderMaterial({
        transparent: true,
        depthWrite: false,
        blending: AdditiveBlending,
        uniforms: { uTime: { value: 0 }, uSize: { value: 1 }, uColor: { value: new Color() }, uPointer: { value: new Vector2() } },
        vertexShader: /* glsl */ `
          attribute float seed;
          uniform float uTime, uSize;
          uniform vec2 uPointer;
          varying float vAlpha;
          void main() {
            vec3 p = position;
            p.y = mod(p.y + 3.0 - uTime * (0.05 + seed * 0.12), 6.0) - 3.0;
            p.x += sin(uTime * 0.25 + seed * 40.0) * 0.12 + uPointer.x * (p.z + 2.5) * 0.06;
            vec4 view = modelViewMatrix * vec4(p, 1.0);
            vAlpha = (0.25 + 0.75 * seed) * smoothstep(3.0, 2.2, abs(p.y)) * (0.6 + 0.4 * sin(uTime * 0.7 + seed * 60.0));
            gl_PointSize = uSize * (0.35 + seed * seed * 1.6) / -view.z;
            gl_Position = projectionMatrix * view;
          }
        `,
        fragmentShader: /* glsl */ `
          uniform vec3 uColor;
          varying float vAlpha;
          void main() {
            float d = length(gl_PointCoord - 0.5) * 2.0;
            float glow = smoothstep(1.0, 0.0, d);
            gl_FragColor = vec4(mix(vec3(0.62, 0.78, 0.75), uColor, 0.3) * glow * glow * vAlpha * 0.5, 1.0);
          }
        `,
      }),
    );
    this.points.frustumCulled = false;
    this.points.renderOrder = 4;
  }
}
