// Used by chat.mjs: the test's own ports and database, a web server, test files and a small check counter.
process.env.PIGEON_API ??= 'http://localhost:4111';
process.env.WEB_PORT ??= '4121';
process.env.PIGEON_DB ??= 'chatui';
import { createReadStream, existsSync, mkdirSync, statSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import path from 'node:path';
import { chromium } from 'playwright-core';

const helpers = await import('./nest-helpers.mjs');
export const { API, PORT, WEB, api, sql, createPair, adopt, signIn } = helpers;

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.ttf': 'font/ttf', '.ico': 'image/x-icon', '.svg': 'image/svg+xml', '.wasm': 'application/wasm' };
/** Like production, but pictures, video and sound come from the API's own port. */
const POLICY = `default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; font-src 'self'; img-src 'self' blob: data: https: ${API}; media-src 'self' blob: ${API}; connect-src 'self' blob: data: ${API} ${API.replace('http', 'ws')}; worker-src 'self'; manifest-src 'self'; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'`;

export function serveWeb(dir) {
  const server = createServer((req, res) => {
    const wanted = path.join(dir, decodeURIComponent(new URL(req.url, WEB).pathname));
    const file = wanted.startsWith(dir) && existsSync(wanted) && statSync(wanted).isFile() ? wanted : path.join(dir, 'index.html');
    res.writeHead(200, { 'content-type': TYPES[path.extname(file)] ?? 'application/octet-stream', 'cache-control': 'no-store', ...(file.endsWith('index.html') ? { 'content-security-policy': POLICY } : {}) });
    createReadStream(file).pipe(res);
  });
  return new Promise((resolve) => { server.listen(PORT, () => resolve(server)); });
}

/** A fake microphone that beeps, and no questions about it. */
export const launch = () => chromium.launch({
  executablePath: process.env.CHROME ?? '/usr/bin/google-chrome', headless: true,
  args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--autoplay-policy=no-user-gesture-required'],
});

/** Three landscapes, a tiny video and a text file, drawn by the browser itself. */
export async function makeFiles(browser, dir) {
  mkdirSync(dir, { recursive: true });
  const page = await browser.newPage();
  const made = await page.evaluate(async () => {
    const draw = (g, w, h, i, t = 0) => {
      const sky = g.createLinearGradient(0, 0, 0, h);
      [['#7cc4ee', '#ffe3c2'], ['#ffc9a8', '#a184d6'], ['#1d2b53', '#ff9db8']][i].forEach((c, k) => sky.addColorStop(k, c));
      g.fillStyle = sky; g.fillRect(0, 0, w, h);
      g.fillStyle = '#ffd45c'; g.beginPath(); g.arc(w * (0.7 + t * 0.1), h * 0.3, h * 0.1, 0, 7); g.fill();
      [['#8e99b4', 0.62], ['#4f7a68', 0.75], ['#27483f', 0.88]].forEach(([c, y], k) => {
        g.fillStyle = c; g.beginPath(); g.moveTo(0, h);
        for (let x = 0; x <= w; x += w / 60) g.lineTo(x, h * y - Math.sin(x / w * (5 + k * 3) + i + k) * h * 0.07);
        g.lineTo(w, h); g.fill();
      });
    };
    const base64 = async (blob) => { const b = new Uint8Array(await blob.arrayBuffer()); let s = ''; for (const x of b) s += String.fromCharCode(x); return btoa(s); };
    const out = [];
    for (const [i, [w, h]] of [[3200, 2100], [1500, 2000], [2400, 1500]].entries()) {
      const c = new OffscreenCanvas(w, h); draw(c.getContext('2d'), w, h, i);
      out.push([`foto-${i + 1}.jpg`, await base64(await c.convertToBlob({ type: 'image/jpeg', quality: 0.9 }))]);
    }
    const c = document.createElement('canvas'); c.width = 480; c.height = 320;
    const rec = new MediaRecorder(c.captureStream(20), { mimeType: 'video/webm;codecs=vp8' }); const parts = [];
    rec.ondataavailable = (e) => parts.push(e.data);
    rec.start(); let t = 0;
    const timer = setInterval(() => draw(c.getContext('2d'), 480, 320, 1, t += 0.05), 50);
    await new Promise((r) => setTimeout(r, 1600)); clearInterval(timer);
    await new Promise((r) => { rec.onstop = r; rec.stop(); });
    out.push(['clip.webm', await base64(new Blob(parts, { type: 'video/webm' }))]);
    return out;
  });
  await page.close();
  const files = {};
  for (const [name, data] of made) writeFileSync(files[name] = path.join(dir, name), Buffer.from(data, 'base64'));
  writeFileSync(files['lista.txt'] = path.join(dir, 'lista della spesa.txt'), 'miglio\nmais\npane raffermo\n');
  return files;
}

let failed = 0;
let passed = 0;
export function check(name, ok, detail = '') {
  if (ok) passed += 1; else failed += 1;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok || !detail ? '' : `: ${detail}`}`);
}
export const summary = () => ({ passed, failed });
