// Draws the two faces of the seal as height maps: white is raised, black is the field.
import { mkdirSync, writeFileSync } from "node:fs";
import { Resvg } from "@resvg/resvg-js";
import opentype from "opentype.js";
import { loadWoff } from "./woff.mjs";

const SIZE = 4096;
const out = new URL("./build/", import.meta.url);
mkdirSync(out, { recursive: true });

const fonts = {
  metamorphous: loadWoff("@fontsource/metamorphous/files/metamorphous-latin-400-normal.woff"),
  uncial: loadWoff("@fontsource/uncial-antiqua/files/uncial-antiqua-latin-400-normal.woff"),
  cinzel: loadWoff("@fontsource/cinzel/files/cinzel-latin-700-normal.woff"),
};

const gray = (h) => `rgb(${[h, h, h].map((v) => Math.round(v * 255)).join(",")})`;
const ring = (r, width, h) => `<circle r="${r}" fill="none" stroke="${gray(h)}" stroke-width="${width}"/>`;
const dot = (x, y, r, h) => `<circle cx="${x}" cy="${y}" r="${r}" fill="${gray(h)}"/>`;
const beads = (r, n, size, h) =>
  Array.from({ length: n }, (_, i) => dot(r * Math.cos((i * 2 * Math.PI) / n), r * Math.sin((i * 2 * Math.PI) / n), size, h)).join("");

/** Sets letters around a circle, feet inward, spread evenly over the whole turn. `+` draws a cross pattée. */
function legend(text, font, size, radius, h) {
  const scale = size / font.unitsPerEm;
  const glyphs = [...text].map((letter) => {
    if (letter === "+") return { letter, width: size * 0.78 };
    if (letter === "·") return { letter, width: size * 0.34 };
    if (letter === " ") return { letter, width: size * 0.24 };
    return { letter, glyph: font.charToGlyph(letter), width: font.charToGlyph(letter).advanceWidth * scale };
  });
  const natural = glyphs.reduce((sum, g) => sum + g.width, 0);
  const gap = (2 * Math.PI * radius - natural) / glyphs.length;
  if (gap < 0) throw new Error(`${text}: too long by ${-gap * glyphs.length}`);
  let along = -glyphs[0].width / 2;
  return glyphs
    .map(({ letter, glyph, width }) => {
      const angle = ((along + width / 2) / radius) * (180 / Math.PI);
      along += width + gap;
      const place = (inner) => `<g transform="rotate(${angle}) translate(0 ${-radius})">${inner}</g>`;
      const mid = -size * 0.35;
      if (letter === " ") return "";
      if (letter === "·") return place(dot(0, mid, size * 0.1, h));
      if (letter === "+") {
        const a = size * 0.34;
        const arm = `M0 0L${a * 0.42} ${-a}Q0 ${-a * 0.82} ${-a * 0.42} ${-a}Z`;
        return place(`<g transform="translate(0 ${mid})" fill="${gray(h)}">${[0, 90, 180, 270].map((t) => `<path d="${arm}" transform="rotate(${t})"/>`).join("")}</g>`);
      }
      return place(`<path d="${glyph.getPath(-width / 2, 0, size).toPathData(3)}" fill="${gray(h)}" stroke="${gray(h)}" stroke-width="0.75" stroke-linejoin="round"/>`);
    })
    .join("");
}

const border = [ring(97.2, 2, 0.9), beads(92.6, 132, 1.35, 0.95), ring(71.6, 1.1, 0.75), beads(68.6, 108, 1.05, 0.85)].join("");
const field = (inner) => `<clipPath id="field"><circle r="66.4"/></clipPath><g clip-path="url(#field)">${inner}</g>`;
const line = (x1, y1, x2, y2, width, h) =>
  `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${gray(h)}" stroke-width="${width}" stroke-linecap="round"/>`;

/** The front: y² = x³ + 7, the curve wallets sign on, with two points and their sum. */
function front() {
  const X = (x) => (x - 0.62) * 20.5;
  const Y = (y) => -y * 10.2;
  const rise = (x) => Math.sqrt(Math.max(0, x ** 3 + 7));
  const left = -Math.cbrt(7);
  const half = (sign) =>
    Array.from({ length: 400 }, (_, i) => left + (i / 399) ** 2 * (4.4 - left)).map((x) => `${X(x).toFixed(3)} ${Y(sign * rise(x)).toFixed(3)}`);
  const curve = `M${half(1).reverse().join("L")}L${half(-1).join("L")}`;
  const grid = [];
  for (let i = -8; i <= 8; i++) grid.push(line(X(0) + i * 10.25, -70, X(0) + i * 10.25, 70, 0.35, 0.2), line(-70, i * 10.2, 70, i * 10.2, 0.35, 0.2));
  const [px, qx] = [-1.5, 0];
  const slope = (rise(qx) - rise(px)) / (qx - px);
  const rx = slope ** 2 - px - qx;
  const ry = rise(px) + slope * (rx - px);
  const at = (x) => rise(px) + slope * (x - px);
  const mark = (x, y, r) => dot(X(x), Y(y), r, 1);
  return field(`
    ${grid.join("")}
    ${line(-70, 0, 70, 0, 0.9, 0.42)}${line(X(0), -70, X(0), 70, 0.9, 0.42)}
    ${line(X(-2.6), Y(at(-2.6)), X(3.4), Y(at(3.4)), 1.1, 0.6)}
    ${line(X(rx), Y(ry), X(rx), Y(-ry), 1.1, 0.6)}
    <path d="${curve}" fill="none" stroke="${gray(1)}" stroke-width="3.4" stroke-linejoin="round"/>
    ${mark(px, rise(px), 3)}${mark(qx, rise(qx), 3)}${mark(rx, ry, 3)}
    <circle cx="${X(rx)}" cy="${Y(-ry)}" r="6.4" fill="${gray(0)}"/><circle cx="${X(rx)}" cy="${Y(-ry)}" r="5.6" fill="none" stroke="${gray(1)}" stroke-width="1.5"/>${mark(rx, -ry, 2.9)}`);
}

/** The back: a lattice, the structure ML-DSA stands on, with two of its vectors. */
function back() {
  const a = [15.4, -3.2];
  const b = [4.6, 13.6];
  const at = (i, j) => [i * a[0] + j * b[0], i * a[1] + j * b[1]];
  const lines = [];
  const points = [];
  for (let i = -9; i <= 9; i++) {
    lines.push(line(...at(i, -9), ...at(i, 9), 0.95, 0.42), line(...at(-9, i), ...at(9, i), 0.95, 0.42));
    for (let j = -9; j <= 9; j++) {
      points.push(dot(...at(i, j), 2.5, 0.95));
      points.push(dot(...at(i + 0.5, j + 0.5), 0.95, 0.5));
    }
  }
  const arrow = ([x, y]) => {
    const length = Math.hypot(x, y);
    const angle = (Math.atan2(y, x) * 180) / Math.PI;
    return `<g transform="rotate(${angle})" fill="${gray(1)}"><rect x="0" y="-1.35" width="${length - 8}" height="2.7"/><path d="M${length - 3.4} 0L${length - 11.4} 4.4L${length - 9.6} 0L${length - 11.4} -4.4Z"/></g>`;
  };
  return field(`${lines.join("")}${points.join("")}
    <circle r="7" fill="${gray(0)}"/>${arrow(at(2, 0))}${arrow(at(0, 2))}
    <circle r="5.8" fill="none" stroke="${gray(1)}" stroke-width="1.5"/>${dot(0, 0, 3.1, 1)}`);
}

const faces = {
  front: { inner: front(), text: "+ SIGILLVM · SECP256K1 · Y2 = X3 + 7 " },
  back: { inner: back(), text: "+ CONTRASIGILLVM · ML-DSA-44 · FIPS 204 " },
};
const font = fonts[process.argv[2] ?? "metamorphous"];
for (const [name, { inner, text }] of Object.entries(faces)) {
  // the plus of the equation is a sign, not the opening cross
  const letters = name === "front" ? legendEquation(font) : legend(text, font, 14.6, 76.4, 1);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-100 -100 200 200" width="${SIZE}" height="${SIZE}"><rect x="-100" y="-100" width="200" height="200" fill="#000"/>${border}${letters}${inner}</svg>`;
  writeFileSync(new URL(`${name}.svg`, out), svg);
  writeFileSync(new URL(`${name}.png`, out), new Resvg(svg).render().asPng());
}

function legendEquation(f) {
  return legend("+ SIGILLVM · SECP256K1 · Y²=X³&7 · ", withSigns(f), 14.6, 76.4, 1);
}

/** Metamorphous has no superscripts that read well in wax, so they are cut from its own figures. */
function withSigns(f) {
  const small = (digit, unit) => ({
    advanceWidth: f.charToGlyph(digit).advanceWidth * 0.62,
    getPath: (x, y, size) => f.charToGlyph(digit).getPath(x, y - size * 0.34, size * 0.62),
    unit,
  });
  const plus = {
    advanceWidth: f.unitsPerEm * 0.62,
    getPath: (x, y, size) => {
      const p = new opentype.Path();
      const [w, t, cx, cy] = [size * 0.46, size * 0.09, x + size * 0.31, y - size * 0.33];
      for (const [hw, hh] of [[w / 2, t / 2], [t / 2, w / 2]]) {
        p.moveTo(cx - hw, cy - hh); p.lineTo(cx + hw, cy - hh); p.lineTo(cx + hw, cy + hh); p.lineTo(cx - hw, cy + hh); p.close();
      }
      return p;
    },
  };
  return {
    unitsPerEm: f.unitsPerEm,
    charToGlyph: (c) => (c === "²" ? small("2") : c === "³" ? small("3") : c === "&" ? plus : f.charToGlyph(c)),
  };
}
console.log("drawn");
