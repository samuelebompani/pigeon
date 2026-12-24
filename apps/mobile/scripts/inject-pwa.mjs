// Finishes the exported web app (Expo's "single" output uses a built-in HTML template): manifest, icons, theme
// colours, first paint, service worker registration, and the build id that makes every deploy a new worker.
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const LIGHT = '#F2F5F9'; // lightColors.bg in src/palette.ts
const DARK = '#0C1720'; // darkColors.bg

const distDir = path.resolve(process.cwd(), 'dist');
const indexPath = path.join(distDir, 'index.html');
const workerPath = path.join(distDir, 'sw.js');

if (!fs.existsSync(indexPath)) {
  console.error('[pwa] dist/index.html not found: run expo export first');
  process.exit(1);
}

// No inline script or style of ours: the server sends a Content-Security-Policy with script-src 'self'.
// The names contain a hash and live next to Expo's own bundles, so the service worker caches them for good.
const BOOT_CSS = `/* Fill the visible viewport on iOS Safari and installed apps (toolbars, notch, home indicator). */
html { height: 100%; height: 100dvh; }
html, body { background-color: ${LIGHT}; }
@media (prefers-color-scheme: dark) { html, body { background-color: ${DARK}; } }
html[data-theme="light"], html[data-theme="light"] body { background-color: ${LIGHT}; }
html[data-theme="dark"], html[data-theme="dark"] body { background-color: ${DARK}; }
body { height: 100%; height: 100dvh; margin: 0; overflow: hidden; overscroll-behavior: none; -webkit-text-size-adjust: 100%; }
#root { display: flex; flex: 1; height: 100%; min-height: 0; }
/* 16px stops iOS Safari from zooming in when a field gets the focus. */
input, textarea, select { font-size: 16px; }
/* Keyboard focus must be visible; a mouse or finger does not need it. */
:focus { outline: none; }
:focus-visible { outline: 3px solid #2A9DB8; outline-offset: 2px; }
input:focus-visible, textarea:focus-visible { outline: none; }
`;
const BOOT_JS = `// The chosen theme before the app has loaded, so a dark screen does not start with a white flash.
try {
  var theme = localStorage.getItem('pigeon.theme');
  if (theme === 'light' || theme === 'dark') document.documentElement.setAttribute('data-theme', theme);
} catch (e) {}
if ('serviceWorker' in navigator) {
  window.addEventListener('load', function () {
    navigator.serviceWorker.register('/sw.js', { updateViaCache: 'none' }).catch(function () {});
  });
}
`;

/** Writes a file under a name made from its content and returns its address. */
function emit(name, extension, content) {
  const id = createHash('sha256').update(content).digest('hex').slice(0, 16);
  const url = `/_expo/static/boot/${name}-${id}.${extension}`;
  fs.mkdirSync(path.join(distDir, path.dirname(url)), { recursive: true });
  fs.writeFileSync(path.join(distDir, url), content);
  return url;
}

let html = fs.readFileSync(indexPath, 'utf8');

if (!html.includes('manifest.json')) {
  const bootTags = `    <link rel="stylesheet" href="${emit('boot', 'css', BOOT_CSS)}" />
    <script src="${emit('boot', 'js', BOOT_JS)}"></script>`;
  const head = `
    <meta name="theme-color" media="(prefers-color-scheme: light)" content="${LIGHT}" />
    <meta name="theme-color" media="(prefers-color-scheme: dark)" content="${DARK}" />
    <meta name="color-scheme" content="light dark" />
    <meta name="description" content="Pigeon: messaggi con gli amici e un piccione da crescere insieme." />
    <link rel="manifest" href="/manifest.json" />
    <link rel="apple-touch-icon" href="/icons/apple-touch-icon.png" />
    <meta name="mobile-web-app-capable" content="yes" />
    <meta name="apple-mobile-web-app-capable" content="yes" />
    <meta name="apple-mobile-web-app-status-bar-style" content="default" />
    <meta name="apple-mobile-web-app-title" content="Pigeon" />
${bootTags}`;
  html = html.replace('</head>', `${head}\n  </head>`);
  html = html.replace(/<html lang="[^"]*">/, '<html lang="it">');
  html = html.replace(
    /<meta name="viewport"[^>]*>/,
    '<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover, interactive-widget=resizes-content" />',
  );
  // Expo's own reset is repeated in boot.css.
  html = html.replace(/\s*<style id="expo-reset">[\s\S]*?<\/style>/, '');
  if (/<style|<script(?![^>]*\ssrc=)|\son\w+=/i.test(html)) {
    console.error('[pwa] index.html still has inline code: the Content-Security-Policy would block it');
    process.exit(1);
  }
  fs.writeFileSync(indexPath, html);
}

// Everything the worker may cache goes into the id: new code, new icon or new manifest means a new worker.
const hash = createHash('sha256').update(html);
for (const file of ['sw.js', 'manifest.json']) hash.update(fs.readFileSync(path.join(distDir, file)));
const icons = path.join(distDir, 'icons');
if (fs.existsSync(icons)) for (const name of fs.readdirSync(icons).sort()) hash.update(fs.readFileSync(path.join(icons, name)));
const codeDir = path.join(distDir, '_expo/static');
const code = fs.readdirSync(codeDir, { recursive: true }).map(String).filter((name) => /\.(js|css)$/.test(name)).sort()
  .map((name) => encodeURI(`/_expo/static/${name.split(path.sep).join('/')}`));
hash.update(code.join('\n'));
const build = hash.digest('hex').slice(0, 12);
const worker = fs.readFileSync(workerPath, 'utf8');
if (worker.includes("'__BUILD__'")) fs.writeFileSync(workerPath, worker.replace("'__BUILD__'", `'${build}'`).replace("['__CODE__']", () => JSON.stringify(code)));
console.log(`[pwa] manifest, theme and service worker ready (build ${build})`);
