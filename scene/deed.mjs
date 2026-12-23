// The charter the seal hangs from: one long deed, written across the sheet.
import { writeFileSync } from "node:fs";
import { Resvg } from "@resvg/resvg-js";
import { loadWoff } from "./woff.mjs";

const hand = loadWoff("@fontsource/almendra/files/almendra-latin-400-normal.woff");
const text = `Know all by this deed that the contract named below no longer answers to one key alone. Its owner has set a guard over it, and the guard will move nothing until two seals are laid side by side: the first made with the wallet, on the curve of old, the second made with a key of lattice, which no engine now known can undo. What the guard allows is written down for all to see and waits its days before it is done, so that a wrong hand may be stopped in time. Whoever breaks the first seal holds nothing. Whoever steals the second holds nothing. And should the wallet be emptied of its last coin, a stranger may carry the owner's word to the chain, and it shall count as if the owner had come in person. This deed has no keeper who could alter it, no fee, and no end. Given under both seals in the month of December in the year two thousand and twenty-six.`;
const W = 4096, H = 2340, margin = 300, size = 84, lead = 132;
const scale = size / hand.unitsPerEm;
const width = (word) => [...word].reduce((sum, c) => sum + hand.charToGlyph(c).advanceWidth * scale, 0);
const space = size * 0.27;
let lines = [[]], used = 0;
for (const word of text.split(" ")) {
  const w = width(word);
  if (used + w > W - 2 * margin) { lines.push([]); used = 0; }
  lines.at(-1).push(word);
  used += w + space;
}
let jitter = 7;
const wobble = (n) => ((jitter = (jitter * 16807) % 2147483647), ((jitter / 2147483647) * 2 - 1) * n);
const paths = lines.map((words, row) => {
  const natural = words.reduce((sum, w) => sum + width(w), 0);
  const gap = row === lines.length - 1 ? space : (W - 2 * margin - natural) / Math.max(1, words.length - 1);
  let x = margin;
  return words.map((w) => {
    const d = hand.getPath(w, x + wobble(1.5), 340 + row * lead + wobble(2), size).toPathData(1);
    x += width(w) + gap;
    return `<path d="${d}" opacity="${0.86 + wobble(0.12)}"/>`;
  }).join("");
});
const rules = lines.map((_, row) => `<path d="M${margin - 60} ${352 + row * lead}H${W - margin + 60}" stroke="#777" stroke-width="1.6" opacity=".5"/>`);
const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}"><rect width="${W}" height="${H}" fill="#fff"/>${rules.join("")}<g fill="#000">${paths.join("")}</g></svg>`;
writeFileSync(new URL("./build/deed.png", import.meta.url), new Resvg(svg).render().asPng());
console.log(`${lines.length} lines, last at ${340 + (lines.length - 1) * lead} of ${H}`);
