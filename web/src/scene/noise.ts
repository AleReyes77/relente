import { DataTexture, LinearFilter, LinearMipmapLinearFilter, RepeatWrapping } from "three";

const SIZE = 256;

/**
 * Ruido repetible ya calculado. Leer una textura cuesta mucho menos que
 * calcularlo en cada píxel, y en gráficas integradas esa es la diferencia
 * entre trabarse y no.
 *
 * R: grano fino. G: manchas suaves. B: manchas grandes.
 */
export function noiseTexture(): DataTexture {
  let seed = 11;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const octave = (cells: number) => {
    const grid = Float32Array.from({ length: cells * cells }, random);
    return (x: number, y: number) => {
      const [u, v] = [(x / SIZE) * cells, (y / SIZE) * cells];
      const [i, j] = [Math.floor(u), Math.floor(v)];
      const ease = (t: number) => t * t * (3 - 2 * t);
      const [a, b] = [ease(u - i), ease(v - j)];
      const at = (cx: number, cy: number) => grid[(cy % cells) * cells + (cx % cells)] ?? 0;
      return (at(i, j) * (1 - a) + at(i + 1, j) * a) * (1 - b) + (at(i, j + 1) * (1 - a) + at(i + 1, j + 1) * a) * b;
    };
  };
  const [fine, grain, soft, softer, wide, wider] = [octave(256), octave(128), octave(24), octave(48), octave(5), octave(11)] as const;
  const data = new Uint8Array(SIZE * SIZE * 4);
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      data.set([
        (fine(x, y) * 0.55 + grain(x, y) * 0.45) * 255,
        (soft(x, y) * 0.65 + softer(x, y) * 0.35) * 255,
        (wide(x, y) * 0.65 + wider(x, y) * 0.35) * 255,
        255,
      ], (y * SIZE + x) * 4);
    }
  }
  const texture = new DataTexture(data, SIZE, SIZE);
  texture.wrapS = texture.wrapT = RepeatWrapping;
  texture.magFilter = LinearFilter;
  texture.minFilter = LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.needsUpdate = true;
  return texture;
}
