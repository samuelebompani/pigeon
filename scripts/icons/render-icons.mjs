// Renders every app icon from apps/mobile/assets/icon.svg (needs Google Chrome).
// Usage: node scripts/icons/render-icons.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const app = path.join(path.dirname(fileURLToPath(import.meta.url)), '../../apps/mobile');
const PINK = '#FFC9D6';
const source = fs.readFileSync(path.join(app, 'assets/icon.svg'), 'utf8').replace(/<metadata>[\s\S]*?<\/metadata>/, '');
const inner = source.replace(/^[\s\S]*?<svg[^>]*>/, '').replace(/<\/svg>\s*$/, '');

// The original body stops just below the canvas. Masked icons are drawn smaller,
// so the shoulders continue downwards instead of ending in a visible cut.
const END = 'C838 906 904 966 934 1070L90 1070C120 966 186 906 198 834';
const LONG = 'C838 906 904 966 934 1070L1000 1300L24 1300L90 1070C120 966 186 906 198 834';
if (!inner.includes(END) || !inner.includes('height="870"')) throw new Error('icon.svg changed: update the body extension');
const pigeon = inner
  .replace(/<rect width="1024" height="1024" fill="#FFC9D6"\/>/, '')
  .replaceAll(END, LONG)
  .replace('<rect y="740"', '<rect y="1069" width="1024" height="240" fill="#CDD4E3"/><rect y="740"');

const HEAD = `M512 226C722 226 852 376 848 566C845 676 812 742 826 834${LONG}C212 742 179 676 176 566C172 376 302 226 512 226Z`;
const silhouette = `<mask id="m"><rect x="-200" y="-200" width="1500" height="1600" fill="#fff"/>
  <circle cx="334" cy="556" r="112" fill="#000"/><circle cx="690" cy="556" r="112" fill="#000"/>
  <path d="M452 630L512 762L572 630Z" fill="#000" stroke="#000" stroke-width="16" stroke-linejoin="round"/></mask>
  <g mask="url(#m)"><path d="${HEAD}" fill="#fff" stroke="#fff" stroke-width="26"/></g>
  <circle cx="334" cy="556" r="62" fill="#fff"/><circle cx="690" cy="556" r="62" fill="#fff"/>`;

const svg = (body, viewBox = '0 0 1024 1024') => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${viewBox}" width="100%" height="100%">${body}</svg>`;
const scaled = (body, s) => `<g transform="translate(${512 * (1 - s)} ${512 * (1 - s)}) scale(${s})">${body}</g>`;
const bg = `<rect width="1024" height="1024" fill="${PINK}"/>`;

const full = svg(inner);
const targets = [
  ['assets/icon.png', 1024, full, true],
  ['assets/adaptive-icon.png', 1024, svg(scaled(pigeon, 0.66))],
  ['assets/adaptive-icon-mono.png', 1024, svg(scaled(silhouette, 0.66))],
  ['assets/notification-icon.png', 96, svg(silhouette, '76 160 872 872')],
  ['assets/favicon.png', 64, full, true],
  ['public/icons/apple-touch-icon.png', 180, full, true],
  ['public/icons/icon-192.png', 192, full, true],
  ['public/icons/icon-512.png', 512, full, true],
  ['public/icons/icon-maskable-512.png', 512, svg(bg + scaled(pigeon, 0.8)), true],
];

const browser = await chromium.launch({ executablePath: process.env.CHROME ?? '/usr/bin/google-chrome', headless: true });
try {
  for (const [file, size, markup, opaque] of targets) {
    const page = await browser.newPage({ viewport: { width: size, height: size } });
    await page.setContent(`<style>*{margin:0}body{width:${size}px;height:${size}px;overflow:hidden}svg{display:block}</style>${markup}`);
    await page.screenshot({ path: path.join(app, file), omitBackground: !opaque });
    await page.close();
    console.log(file, size);
  }
} finally {
  await browser.close();
}
