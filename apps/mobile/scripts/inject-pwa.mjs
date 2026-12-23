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
    <meta name="color-scheme" content="light" />
    <meta name="description" content="Pigeon: chat private e un piccione condiviso da crescere insieme." />
    <link rel="manifest" href="/manifest.json" />
    <link rel="apple-touch-icon" href="/icons/apple-touch-icon.png" />
    <meta name="mobile-web-app-capable" content="yes" />
    <meta name="apple-mobile-web-app-capable" content="yes" />
    <meta name="apple-mobile-web-app-status-bar-style" content="default" />
    <meta name="apple-mobile-web-app-title" content="Pigeon" />
    <style id="pigeon-viewport">
      /* Fill the real visible viewport on iOS Safari and installed PWAs (dynamic toolbars, notch, home indicator). */
      html { height: 100%; height: -webkit-fill-available; height: 100dvh; }
      body {
        height: 100%;
        height: -webkit-fill-available;
        height: 100dvh;
        margin: 0;
        overflow: hidden;
        overscroll-behavior: none;
        background-color: #eef0f2;
        -webkit-text-size-adjust: 100%;
      }
      #root { height: 100%; min-height: 0; }
      /* Avoid iOS Safari auto-zooming the page when an input receives focus. */
      input, textarea, select { font-size: 16px; }
    </style>
    <script>if ('serviceWorker' in navigator) { window.addEventListener('load', function () { navigator.serviceWorker.register('/sw.js').catch(function () {}); }); }</script>`;

html = html.replace('</head>', `${head}\n  </head>`);
html = html.replace('<html lang="en">', '<html lang="it">');
html = html.replace(
  /<meta name="viewport"[^>]*>/,
  '<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />',
);

fs.writeFileSync(indexPath, html);
console.log('[pwa] injected manifest + service worker registration into dist/index.html');
