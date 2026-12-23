// Turns the renders into what the site loads: node export.mjs [film] [desk]
import { mkdirSync, readdirSync, statSync } from "node:fs";
import sharp from "sharp";

const out = "../public/scene";
const parts = process.argv.slice(2);

/** Shadows fade out before the picture ends, and are warm brown instead of black. */
async function cutout(from, to, width, fade, quality = 82) {
  const { data, info } = await sharp(from).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const { width: w, height: h } = info;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      const near = Math.min(x, y, w - 1 - x, h - 1 - y) / (fade * w);
      if (near < 1) data[i + 3] *= near * near * (3 - 2 * near);
      const dark = 1 - Math.min(1, Math.max(data[i], data[i + 1], data[i + 2]) / 14);
      if (dark > 0 && data[i + 3] < 250) {
        data[i] += (40 - data[i]) * dark;
        data[i + 1] += (25 - data[i + 1]) * dark;
        data[i + 2] += (9 - data[i + 2]) * dark;
      }
    }
  }
  await sharp(data, { raw: { width: w, height: h, channels: 4 } }).resize(width).webp({ quality, alphaQuality: 90, effort: 5 }).toFile(to);
}

/** A little grain, or the smooth areas break up into blocks when they are compressed. */
async function grain(from, amount) {
  const { data, info } = await sharp(from).raw().toBuffer({ resolveWithObject: true });
  for (let i = 0; i < data.length; i += info.channels) {
    const n = (Math.random() + Math.random() + Math.random() - 1.5) * amount;
    for (let c = 0; c < 3; c++) data[i + c] = Math.max(0, Math.min(255, data[i + c] + n));
  }
  return sharp(data, { raw: { width: info.width, height: info.height, channels: info.channels } });
}

const all = async (jobs) => {
  const queue = [...jobs];
  await Promise.all(Array.from({ length: 6 }, async () => { for (let job; (job = queue.shift()); ) await job(); }));
};

if (parts.includes("film")) {
  mkdirSync(`${out}/film`, { recursive: true });
  const frames = readdirSync("build/frames").filter((f) => f.endsWith(".png"));
  await all(frames.map((f) => () => sharp(`build/frames/${f}`).webp({ quality: 74, effort: 5 }).toFile(`${out}/film/${f.replace("png", "webp")}`)));
}
if (parts.includes("desk")) {
  mkdirSync(`${out}/press`, { recursive: true });
  const files = readdirSync("build/desk").filter((f) => f.endsWith(".png"));
  await all(files.map((f) => () => {
    const name = f.replace(".png", ".webp");
    if (f === "desk.png") return grain("build/desk/desk.png", 3).then((s) => s.webp({ quality: 82, effort: 5 }).toFile(`${out}/desk.webp`));
    if (f.startsWith("sheet-")) return grain(`build/desk/${f}`, 5).then((s) => s.png().toBuffer()).then((b) => cutout(b, `${out}/${name}`, 1680, 0.012, 78));
    if (f.startsWith("seal-")) return cutout(`build/desk/${f}`, `${out}/${name}`, 560, 0.05);
    return cutout(`build/desk/${f}`, `${out}/press/${name.replace("press-", "")}`, 1200, 0.075);
  }));
}
const total = (dir) => readdirSync(dir, { recursive: true, withFileTypes: true }).filter((e) => e.isFile()).reduce((n, e) => n + statSync(`${e.parentPath}/${e.name}`).size, 0);
console.log(`${(total(out) / 1e6).toFixed(1)} MB in ${out}`);
