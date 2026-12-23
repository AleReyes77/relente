// Dibuja la marca «relente» como un solo trazo continuo y guarda su camino SVG.
// Uso: node scripts/marca.mjs
import { writeFileSync } from "node:fs";

// Cada letra es la ruta de un dedo: puntos con la línea base en y = 0.
const LETTERS = {
  r: { advance: 92, points: [[4, 18], [26, 66], [38, 104], [47, 92], [66, 88], [84, 88], [80, 56], [79, 26], [92, 3]] },
  e: { advance: 88, points: [[22, 26], [54, 52], [72, 82], [56, 104], [32, 84], [25, 44], [40, 8], [66, 0]] },
  l: { advance: 80, points: [[20, 34], [50, 98], [70, 176], [60, 222], [42, 204], [31, 128], [31, 48], [46, 6], [66, 2]] },
  n: { advance: 128, points: [[20, 44], [34, 100], [38, 66], [36, 2], [42, 42], [64, 88], [88, 100], [98, 72], [96, 28], [112, 2]] },
  t: { advance: 80, points: [[22, 50], [44, 116], [54, 176], [48, 120], [42, 44], [54, 6], [72, 4]] },
};
const TOP = 236;
const round = (value) => Math.round(value * 10) / 10;

let x = 20;
const points = [];
for (const letter of "relente") {
  const { advance, points: shape } = LETTERS[letter];
  for (const [dx, dy] of shape) points.push([x + dx, TOP - dy]);
  x += advance;
}
points.push([x + 24, TOP - 30]);

// Catmull-Rom centrípeta convertida a Bézier: pasa por todos los puntos sin picos.
function smooth(list) {
  const at = (index) => list[Math.max(0, Math.min(list.length - 1, index))];
  let d = `M${round(list[0][0])} ${round(list[0][1])}`;
  for (let i = 0; i < list.length - 1; i++) {
    const [p0, p1, p2, p3] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
    const gap = (a, b) => Math.max(1e-3, Math.hypot(b[0] - a[0], b[1] - a[1]) ** 0.5);
    const [d1, d2, d3] = [gap(p0, p1), gap(p1, p2), gap(p2, p3)];
    const control = (axis) => [
      i === 0 ? p1[axis] : (d1 * d1 * p2[axis] - d2 * d2 * p0[axis] + (2 * d1 * d1 + 3 * d1 * d2 + d2 * d2) * p1[axis]) / (3 * d1 * (d1 + d2)),
      i === list.length - 2 ? p2[axis] : (d3 * d3 * p1[axis] - d2 * d2 * p3[axis] + (2 * d3 * d3 + 3 * d3 * d2 + d2 * d2) * p2[axis]) / (3 * d3 * (d3 + d2)),
    ];
    const [cx, cy] = [control(0), control(1)];
    d += `C${round(cx[0])} ${round(cy[0])} ${round(cx[1])} ${round(cy[1])} ${round(p2[0])} ${round(p2[1])}`;
  }
  return d;
}

const tx = 20 + 92 + 88 + 80 + 88 + 128;
const crossbar = `M${tx + 14} ${TOP - 122}C${tx + 40} ${TOP - 116} ${tx + 66} ${TOP - 118} ${tx + 92} ${TOP - 126}`;
const width = Math.round(x + 44);
const height = TOP + 22;
writeFileSync(new URL("../templates/partials/marca-trazo.txt", import.meta.url), smooth(points) + crossbar);
writeFileSync(
  new URL("../static/img/marca.svg", import.meta.url),
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" fill="none" stroke="#0c2a27" stroke-width="17" stroke-linecap="round" stroke-linejoin="round"><path d="${smooth(points)}${crossbar}"/></svg>\n`,
);
console.log(`viewBox 0 0 ${width} ${height}`);
