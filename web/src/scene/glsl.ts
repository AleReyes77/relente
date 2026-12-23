/** Fragmentos GLSL compartidos por los sombreadores de la escena. */

export const NOISE_3D = /* glsl */ `
float hash31(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float noise3(vec3 p) {
  vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(hash31(i), hash31(i + vec3(1,0,0)), f.x), mix(hash31(i + vec3(0,1,0)), hash31(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(hash31(i + vec3(0,0,1)), hash31(i + vec3(1,0,1)), f.x), mix(hash31(i + vec3(0,1,1)), hash31(i + vec3(1,1,1)), f.x), f.y), f.z);
}
`;

/** Triángulo que cubre toda la pantalla; `vUv` va de 0 a 1. */
export const SCREEN_VERTEX = /* glsl */ `
varying vec2 vUv;
void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }
`;

/** Comprime la luz de la escena (ACES) y la pasa a sRGB para la pantalla. */
export const DISPLAY = /* glsl */ `
vec3 display(vec3 x) {
  x = clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0);
  return mix(x * 12.92, 1.055 * pow(x, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, x));
}
`;

/** Color del vaho según la luz desenfocada que tiene detrás. */
export const BREATH = /* glsl */ `
vec3 breath(vec3 behind, float streak) {
  return vec3(0.575, 0.675, 0.655) + behind * 0.34 + (streak - 0.5) * 0.10;
}
`;

/** Lee la escena tal cual. */
export const READ_SCENE = /* glsl */ `
vec3 readScene(vec2 uv) { return texture2D(uScene, uv).rgb; }
`;

/**
 * Lee la escena suavizando los bordes dentados (FXAA). En una gráfica
 * integrada cuesta mucho menos que dibujar varias muestras por píxel.
 */
export const READ_SCENE_SMOOTH = /* glsl */ `
float glow(vec3 c) { float l = dot(c, vec3(0.299, 0.587, 0.114)); return l / (1.0 + l); }
vec3 readScene(vec2 uv) {
  vec3 center = texture2D(uScene, uv).rgb;
  float m = glow(center);
  float nw = glow(texture2D(uScene, uv + vec2(-1.0, 1.0) * uTexel).rgb), ne = glow(texture2D(uScene, uv + uTexel).rgb);
  float sw = glow(texture2D(uScene, uv - uTexel).rgb), se = glow(texture2D(uScene, uv + vec2(1.0, -1.0) * uTexel).rgb);
  float low = min(m, min(min(nw, ne), min(sw, se))), high = max(m, max(max(nw, ne), max(sw, se)));
  if (high - low < max(0.02, high * 0.10)) return center;
  vec2 along = vec2((sw + se) - (nw + ne), (nw + sw) - (ne + se));
  along = clamp(along / (min(abs(along.x), abs(along.y)) + max((nw + ne + sw + se) * 0.03, 0.008)), -6.0, 6.0) * uTexel;
  vec3 near = 0.5 * (texture2D(uScene, uv - along / 6.0).rgb + texture2D(uScene, uv + along / 6.0).rgb);
  vec3 wide = near * 0.5 + 0.25 * (texture2D(uScene, uv - along * 0.5).rgb + texture2D(uScene, uv + along * 0.5).rgb);
  float l = glow(wide);
  return l < low || l > high ? near : wide;
}
`;
