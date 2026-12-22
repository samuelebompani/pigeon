// Injects the PWA manifest, icons, theme colour and service worker registration
// into the exported web index.html (Expo's "single" web output uses a built-in
// HTML template, so we patch it right after `expo export --platform web`).
import fs from 'node:fs';
import path from 'node:path';

const distDir = path.resolve(process.cwd(), 'dist');
const indexPath = path.join(distDir, 'index.html');

if (!fs.existsSync(indexPath)) {
  console.error('[pwa] dist/index.html not found — run expo export first');
  process.exit(1);
}

let html = fs.readFileSync(indexPath, 'utf8');

if (html.includes('manifest.json')) {
  console.log('[pwa] head already contains the manifest, nothing to do');
  process.exit(0);
}

const head = `
    <meta name="theme-color" content="#4a6b83" />
    <meta name="description" content="Pigeon: chat private e un piccione condiviso da crescere insieme." />
    <link rel="manifest" href="/manifest.json" />
    <link rel="apple-touch-icon" href="/icons/apple-touch-icon.png" />
    <meta name="mobile-web-app-capable" content="yes" />
    <meta name="apple-mobile-web-app-capable" content="yes" />
    <meta name="apple-mobile-web-app-status-bar-style" content="default" />
    <meta name="apple-mobile-web-app-title" content="Pigeon" />
    <script>if ('serviceWorker' in navigator) { window.addEventListener('load', function () { navigator.serviceWorker.register('/sw.js').catch(function () {}); }); }</script>`;

html = html.replace('</head>', `${head}\n  </head>`);
html = html.replace('<html lang="en">', '<html lang="it">');
html = html.replace(
  /<meta name="viewport" content="([^"]*)"/,
  '<meta name="viewport" content="$1, viewport-fit=cover"',
);

fs.writeFileSync(indexPath, html);
console.log('[pwa] injected manifest + service worker registration into dist/index.html');
