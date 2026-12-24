#!/usr/bin/env node
// Renders the original and the optimised animations in Chrome and compares the pixels.
//   node scripts/art/verify-lottie.mjs [--dir <lottie dir>] [--frames 12] [--sheet <dir>] [name ...]
// "Original" is the file from git plus the new hidden layers, before any shrinking.
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import { addAccessories } from './lib/accessories.mjs';
import { original } from './optimise-lottie.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const args = process.argv.slice(2);
const option = (flag, fallback) => { const j = args.indexOf(flag); return j < 0 ? fallback : args.splice(j, 2)[1]; };
const dir = resolve(option('--dir', join(ROOT, 'apps/mobile/assets/lottie')));
const FRAMES = Number(option('--frames', 12));
const sheet = option('--sheet');
const names = args.length ? args : readdirSync(dir).filter((f) => f.endsWith('.json')).map((f) => f.slice(4, -5));

// Together these outfits cover every accessory, plus Pip with nothing on.
const OUTFITS = [
  [],
  ['santa_hat', 'glasses', 'scarf', 'shoes', 'mail_bag'],
  ['crown', 'sunglasses', 'bow_tie', 'skates', 'purse'],
  ['baseball_cap', 'tie', 'heels', 'tote', 'stage_elder'],
  ['beanie', 'pearls', 'monocle', 'rain_boots'],
  ['flower', 'headphones', 'medal', 'stage_young'],
  ['party_hat', 'pilot_goggles'],
  ['chef_hat', 'stage_baby'],
  ['wizard_hat'],
  ['astronaut_helmet'],
];
const FOODS = ['panettone', 'pandoro', 'pane', 'pizza', 'cornetto', 'biscotto', 'mais', 'semi'];

export function wear(animation, outfit, food) {
  const shod = outfit.some((a) => ['shoes', 'skates', 'heels', 'rain_boots'].includes(a));
  const layers = animation.layers.filter((l) => {
    if (l.nm.startsWith('acc_')) return outfit.includes(l.nm.slice(4));
    if (l.nm.startsWith('stage_')) return outfit.includes(l.nm);
    if (l.nm.startsWith('food_')) return l.nm === `food_${food}`;
    return l.nm !== 'toes' || !shod;
  }).map(({ hd, ...l }) => l);
  // As text: the players change the object they get, and the two sides must not share parts.
  return JSON.stringify({ ...animation, layers });
}

export function readOptimised(folder, name) {
  const base = JSON.parse(readFileSync(join(folder, `pip-${name}.json`), 'utf8'));
  const parts = join(folder, 'parts', name);
  if (!existsSync(parts)) return base;
  const extra = readdirSync(parts).flatMap((f) => JSON.parse(readFileSync(join(parts, f), 'utf8')));
  return { ...base, layers: [...base.layers, ...extra].sort((a, b) => a.z - b.z) };
}

const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', headless: true });
const page = await browser.newPage();
page.on('pageerror', (e) => console.log('page error:', e.message));
await page.setContent('<body></body>');
await page.addScriptTag({ content: readFileSync(join(ROOT, 'node_modules/lottie-web/build/player/lottie_svg.min.js'), 'utf8') });
await page.evaluate(() => {
  const mount = (data) => {
    const { w, h } = JSON.parse(data);
    const box = document.createElement('div');
    document.body.append(box);
    let failure = null;
    const anim = lottie.loadAnimation({ container: box, renderer: 'svg', loop: false, autoplay: false, animationData: JSON.parse(data) });
    anim.addEventListener('error', (e) => { failure = String(e.nativeError?.message ?? e); });
    return { anim, box, w, h, failure: () => failure };
  };
  const shot = async ({ anim, box, w, h }, frame) => {
    anim.goToAndStop(frame, true);
    const svg = box.querySelector('svg').cloneNode(true);
    svg.setAttribute('width', w); svg.setAttribute('height', h);
    const image = new Image();
    image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(new XMLSerializer().serializeToString(svg))}`;
    await image.decode();
    const canvas = new OffscreenCanvas(w, h);
    const c = canvas.getContext('2d', { willReadFrequently: true });
    c.fillStyle = '#fff'; c.fillRect(0, 0, w, h); c.drawImage(image, 0, 0);
    return { canvas, pixels: c.getImageData(0, 0, w, h).data };
  };
  window.compare = async (a, b, frames, wantSheet) => {
    const A = mount(a); const B = mount(b);
    const out = [];
    for (const f of frames) {
      const x = await shot(A, f); const y = await shot(B, f);
      let sum = 0; let big = 0; let ink = 0;
      const n = x.pixels.length / 4;
      for (let p = 0; p < x.pixels.length; p += 4) {
        const d = Math.max(Math.abs(x.pixels[p] - y.pixels[p]), Math.abs(x.pixels[p + 1] - y.pixels[p + 1]), Math.abs(x.pixels[p + 2] - y.pixels[p + 2]));
        sum += d; if (d > 48) big += 1;
        if (x.pixels[p] + x.pixels[p + 1] + x.pixels[p + 2] < 740) ink += 1;
      }
      const row = { frame: f, mean: sum / n / 2.55, big: (100 * big) / n, bigOfPip: (100 * big) / Math.max(1, ink) };
      if (wantSheet) {
        const { w, h } = A;
        const c = new OffscreenCanvas(w * 3, h); const g = c.getContext('2d');
        g.drawImage(x.canvas, 0, 0); g.drawImage(y.canvas, w, 0);
        g.drawImage(x.canvas, w * 2, 0); g.globalCompositeOperation = 'difference'; g.drawImage(y.canvas, w * 2, 0);
        const blob = await c.convertToBlob({ type: 'image/png' });
        row.png = await new Promise((res) => { const r = new FileReader(); r.onload = () => res(r.result.split(',')[1]); r.readAsDataURL(blob); });
      }
      out.push(row);
    }
    const failure = A.failure() ?? B.failure();
    [A, B].forEach((m) => { m.anim.destroy(); m.box.remove(); });
    if (failure) throw new Error(failure);
    return out;
  };
});

if (sheet) mkdirSync(sheet, { recursive: true });
console.log('animation      frames  mean diff %   worst frame mean %   strong pixels, worst frame (% of canvas / % of Pip)');
let worstOfAll = 0;
for (const name of names) {
  const before = addAccessories(original(name));
  const after = readOptimised(dir, name);
  const rows = [];
  for (const [j, outfit] of OUTFITS.entries()) {
    // Uneven steps, different for each outfit, so frames between keyframes are checked too.
    const frames = Array.from({ length: FRAMES }, (_, k) => +(((k + j / OUTFITS.length) * before.op) / FRAMES).toFixed(2));
    const food = FOODS[j % FOODS.length];
    const result = await page.evaluate(([a, b, f]) => window.compare(a, b, f, false), [wear(before, outfit, food), wear(after, outfit, food), frames]);
    result.forEach((r) => rows.push({ ...r, outfit, food }));
  }
  const by = (key) => rows.reduce((a, b) => (b[key] > a[key] ? b : a));
  const worst = by('mean');
  const strong = by('bigOfPip');
  worstOfAll = Math.max(worstOfAll, worst.mean);
  console.log(
    name.padEnd(13), String(rows.length).padStart(7), (rows.reduce((s, r) => s + r.mean, 0) / rows.length).toFixed(3).padStart(12),
    `${worst.mean.toFixed(3)} (f${worst.frame} ${worst.outfit[0] ?? 'plain'})`.padStart(30), `${strong.big.toFixed(2)} / ${strong.bigOfPip.toFixed(1)} (f${strong.frame} ${strong.outfit.join('+') || 'plain'})`.padStart(30),
  );
  if (sheet) {
    for (const [kind, r] of [['mean', worst], ['strong', strong]]) {
      const [row] = await page.evaluate(([a, b, f]) => window.compare(a, b, f, true), [wear(before, r.outfit, r.food), wear(after, r.outfit, r.food), [r.frame]]);
      writeFileSync(join(sheet, `${name}-${kind}.png`), Buffer.from(row.png, 'base64'));
    }
  }
}
await browser.close();
console.log(`Worst frame of all: ${worstOfAll.toFixed(3)} % mean difference.`);
