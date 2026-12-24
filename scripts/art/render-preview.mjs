#!/usr/bin/env node
// Bundles scripts/art/preview.tsx into scripts/art/preview.html and photographs every section in
// light and dark with Chrome.
//   node scripts/art/render-preview.mjs [--shots <dir>] [--only <section>]
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'esbuild';
import { chromium } from 'playwright-core';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, '../..');
const args = process.argv.slice(2);
const option = (flag) => { const j = args.indexOf(flag); return j < 0 ? undefined : args[j + 1]; };

const { outputFiles } = await build({
  entryPoints: [join(HERE, 'preview.tsx')], bundle: true, write: false, minify: true, format: 'iife', jsx: 'automatic',
  define: { 'process.env.NODE_ENV': '"production"', __DEV__: 'false', global: 'window' },
  // What Expo's bundler does for the web, as far as this page needs it.
  plugins: [{ name: 'assets', setup: (b) => {
    b.onResolve({ filter: /^@react-native\/assets-registry/ }, () => ({ path: 'registry', namespace: 'stub' }));
    b.onResolve({ filter: /^react-native$/ }, () => ({ path: 'react-native', namespace: 'stub' }));
    b.onLoad({ filter: /.*/, namespace: 'stub' }, ({ path }) => ({
      resolveDir: ROOT,
      contents: path === 'registry' ? 'export const getAssetByID = () => null;'
        : `export * from 'react-native-web'; export const TurboModuleRegistry = { get: () => null, getEnforcing: () => ({}) };`,
    }));
  } }],
  resolveExtensions: ['.web.tsx', '.web.ts', '.web.js', '.tsx', '.ts', '.mjs', '.js', '.json'],
  mainFields: ['browser', 'module', 'main'], loader: { '.js': 'jsx', '.png': 'dataurl' }, logLevel: 'error',
});
const html = `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>Pigeon art</title>
<style>html,body,#root{margin:0;min-height:100%}</style></head><body><div id="root"></div>
<script>${outputFiles[0].text.replace(/<\/script/g, '<\\/script')}</script></body></html>`;
const file = join(HERE, 'preview.html');
writeFileSync(file, html);
console.log(`preview.html: ${Math.round(html.length / 1024)} KB`);

const shots = option('--shots');
if (shots) {
  mkdirSync(shots, { recursive: true });
  const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', headless: true });
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  page.on('pageerror', (e) => console.log('page error:', e.message));
  page.on('console', (m) => m.type() === 'error' && console.log('console:', m.text().slice(0, 300)));
  for (const scheme of ['light', 'dark']) {
    await page.goto(`${pathToFileURL(file)}?scheme=${scheme}`);
    await page.waitForSelector('[data-testid]');
    for (const section of await page.$$('[data-testid^="section-"]')) {
      const name = (await section.getAttribute('data-testid')).slice(8);
      if (option('--only') && !option('--only').split(',').includes(name)) continue;
      await section.screenshot({ path: join(shots, `${name}-${scheme}.png`) });
    }
  }
  await browser.close();
}
