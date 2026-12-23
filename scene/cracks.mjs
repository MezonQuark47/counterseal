// Draws how the front breaks. The first crack opens at the ringed point, the wallet's public key, and runs outward.
// Writes three maps: where the cracks are, when each part opens, and which piece every spot belongs to.
import { writeFileSync } from "node:fs";
import { Resvg } from "@resvg/resvg-js";
import sharp from "sharp";

const SIZE = 2048;
let state = 20261223;
const random = () => {
  state = (state * 1664525 + 1013904223) >>> 0;
  return state / 2 ** 32;
};
const between = (a, b) => a + (b - a) * random();

const LIMIT = 150; // the seal reaches about 136 in these units
const start = [23.05, 35.8];
const strokes = [];

function run(x, y, angle, width, age, level) {
  const heading = angle;
  while (Math.hypot(x, y) < LIMIT) {
    const step = between(3.5, 8);
    angle += between(-0.55, 0.55);
    angle += (heading - angle) * 0.35;
    const [nx, ny] = [x + Math.cos(angle) * step, y + Math.sin(angle) * step];
    strokes.push({ x, y, nx, ny, width: width * between(0.75, 1.25), from: age, to: age + step, level });
    [x, y] = [nx, ny];
    age += step;
    if (level < 2 && random() < (level === 0 ? 0.24 : 0.12)) {
      const side = random() < 0.5 ? -1 : 1;
      run2(x, y, angle + side * between(0.6, 1.2), width * 0.55, age, level + 1);
    }
  }
}
function run2(x, y, angle, width, age, level) {
  let left = between(16, 46) / level;
  while (left > 0 && width > 0.12) {
    const step = between(2.5, 5.5);
    angle += between(-0.6, 0.6);
    const [nx, ny] = [x + Math.cos(angle) * step, y + Math.sin(angle) * step];
    strokes.push({ x, y, nx, ny, width, from: age, to: age + step, level });
    [x, y] = [nx, ny];
    age += step;
    left -= step;
    width *= 0.86;
    if (level < 2 && random() < 0.16) run2(x, y, angle + (random() < 0.5 ? -1 : 1) * between(0.7, 1.2), width * 0.7, age, level + 1);
  }
}
for (const angle of [-2.35, -1.18, -0.15, 0.95, 2.45, 3.5]) run(...start, angle + between(-0.12, 0.12), between(1.0, 1.7), 0, 0);

const last = Math.max(...strokes.filter((s) => s.level === 0).map((s) => s.to));
const svg = (inner) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-140 -140 280 280" width="${SIZE}" height="${SIZE}"><rect x="-140" y="-140" width="280" height="280" fill="#000"/>${inner}</svg>`;
const line = (s, width, colour) =>
  `<line x1="${s.x}" y1="${s.y}" x2="${s.nx}" y2="${s.ny}" stroke="${colour}" stroke-width="${width}" stroke-linecap="round"/>`;
const png = (inner, options) => new Resvg(svg(inner), options).render().asPng();
const save = (name, data) => writeFileSync(new URL(`./build/${name}.png`, import.meta.url), data);

save("crack", png(strokes.map((s) => line(s, s.width, "#fff")).join("")));
// late parts first, so that where two meet the earlier one wins
save("crack-time", png(
  [...strokes].sort((a, b) => b.from - a.from).map((s) => {
    const t = Math.round(Math.min(1, s.from / last) * 235) + 20;
    return line(s, 13, `rgb(${t},${t},${t})`);
  }).join(""),
));

const walls = await sharp(png(strokes.filter((s) => s.level === 0).map((s) => line(s, 0.7, "#fff")).join(""))).extractChannel(0).raw().toBuffer();
const outside = (p) => Math.hypot((p % SIZE) - SIZE / 2, Math.floor(p / SIZE) - SIZE / 2) > SIZE * 0.49;
for (let p = 0; p < walls.length; p++) if (outside(p)) walls[p] = 255;
const label = new Uint8Array(SIZE * SIZE);
let pieces = 0;
for (let at = 0; at < label.length; at++) {
  if (label[at] || walls[at] > 60) continue;
  const stack = [at];
  const members = [];
  label[at] = 255;
  while (stack.length) {
    const p = stack.pop();
    members.push(p);
    const x = p % SIZE;
    for (const q of [x > 0 && p - 1, x < SIZE - 1 && p + 1, p >= SIZE && p - SIZE, p < label.length - SIZE && p + SIZE]) {
      if (q !== false && !label[q] && walls[q] <= 60) {
        label[q] = 255;
        stack.push(q);
      }
    }
  }
  const id = members.length > 9000 ? ++pieces : 0;
  for (const p of members) label[p] = id ? id * 20 : 0;
}
// grow the pieces over the walls
for (let pass = 0; pass < 14; pass++) {
  const old = label.slice();
  for (let p = SIZE + 1; p < label.length - SIZE - 1; p++) if (!old[p]) label[p] = old[p - 1] || old[p + 1] || old[p - SIZE] || old[p + SIZE];
}
save("crack-piece", await sharp(Buffer.from(label), { raw: { width: SIZE, height: SIZE, channels: 1 } }).toColourspace("b-w").png().toBuffer());
console.log(`${strokes.length} strokes, ${pieces} pieces`);
