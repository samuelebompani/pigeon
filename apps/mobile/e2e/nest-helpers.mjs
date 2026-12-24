// Shared by nest.mjs: static server with the production security policy, accounts, database access, browsers.
import { execFileSync } from 'node:child_process';
import { createReadStream, existsSync, readFileSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import path from 'node:path';
import { chromium } from 'playwright-core';

export const API = process.env.PIGEON_API ?? 'http://localhost:4113';
export const PORT = Number(process.env.WEB_PORT ?? 4114);
export const WEB = `http://localhost:${PORT}`;
const DATABASE = process.env.PIGEON_DB ?? 'nestui';
const CONTAINER = process.env.PIGEON_DB_CONTAINER ?? 'pigeon-v2-test';
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.ttf': 'font/ttf', '.ico': 'image/x-icon', '.svg': 'image/svg+xml', '.wasm': 'application/wasm' };
// As in deploy/Caddyfile, plus this test's API address.
const POLICY = `default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; font-src 'self'; img-src 'self' blob: data: https: ${API}; media-src 'self' blob:; connect-src 'self' blob: data: ${API} ${API.replace('http', 'ws')}; worker-src 'self'; manifest-src 'self'; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'`;

export function serveWeb(dir) {
  const server = createServer((req, res) => {
    const wanted = path.join(dir, decodeURIComponent(new URL(req.url, WEB).pathname));
    const file = wanted.startsWith(dir) && existsSync(wanted) && statSync(wanted).isFile() ? wanted : path.join(dir, 'index.html');
    const headers = { 'content-type': TYPES[path.extname(file)] ?? 'application/octet-stream', 'cache-control': 'no-store' };
    if (file.endsWith('index.html')) {
      // The export script moves the inline styles to a file; here the page is served as Expo wrote it.
      headers['content-security-policy'] = POLICY;
      res.writeHead(200, headers).end(readFileSync(file));
    } else {
      res.writeHead(200, headers);
      createReadStream(file).pipe(res);
    }
  });
  return new Promise((resolve) => { server.listen(PORT, () => resolve(server)); });
}

export const sql = (text) => execFileSync('docker', ['exec', CONTAINER, 'psql', '-U', 'pigeon', '-d', DATABASE, '-tAc', text], { encoding: 'utf8' }).trim();

export async function api(token, method, route, body) {
  const res = await fetch(API + route, {
    method,
    headers: { 'content-type': 'application/json', 'x-pigeon-client': '2', ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new Error(`${method} ${route}: ${res.status} ${JSON.stringify(data)}`);
  return data;
}

export async function createPair(suffix = Math.random().toString(36).slice(2, 7)) {
  const make = async (name, displayName) => {
    const username = `${name}_${suffix}`;
    const res = await fetch(`${API}/api/auth/register`, {
      method: 'POST', headers: { 'content-type': 'application/json', 'x-pigeon-client': '2', 'x-forwarded-for': `reg-${username}` },
      body: JSON.stringify({ username, password: 'supersecret1', acceptTerms: true }),
    });
    const session = await res.json();
    if (!res.ok) throw new Error(JSON.stringify(session));
    await api(session.accessToken ?? session.token, 'PATCH', '/api/me', { displayName });
    session.user.displayName = displayName;
    return { username, displayName, session, token: session.accessToken ?? session.token };
  };
  const [ada, leo] = [await make('ada', 'Ada'), await make('leo', 'Leo')];
  const { chatId } = await api(ada.token, 'POST', '/api/chats/request', { username: leo.username, content: 'Ciao Leo!' });
  await api(leo.token, 'POST', `/api/chats/${chatId}/accept`);
  await api(leo.token, 'POST', `/api/chats/${chatId}/messages`, { content: 'Eccomi!' });
  return { ada, leo, chatId };
}

export async function adopt({ ada, leo, chatId }, style, level = 1) {
  const { pigeons } = await api(ada.token, 'GET', '/api/dovecote');
  await api(ada.token, 'POST', `/api/chats/${chatId}/pigeon`, { action: 'request', poolId: pigeons[0].id });
  await api(leo.token, 'POST', `/api/chats/${chatId}/pigeon`, { action: 'accept' });
  if (level > 1) sql(`UPDATE pigeons SET xp = ${40 * (level - 1) + 10 * (level - 1) ** 2 + 20} WHERE chat_id = ${chatId}`);
  if (style) await api(ada.token, 'POST', `/api/chats/${chatId}/pigeon`, { action: 'style', style });
}

export const launch = () => chromium.launch({ executablePath: process.env.CHROME ?? '/usr/bin/google-chrome', headless: true });

/** A signed-in browser of its own. Problems on the page are collected in `errors`. */
export async function signIn(browser, person, { width = 390, height = 844, theme = 'light', locale = 'it', hour = null, touch = width < 700, reduced = false } = {}) {
  const context = await browser.newContext({
    viewport: { width, height }, deviceScaleFactor: 1, colorScheme: theme, hasTouch: touch, reducedMotion: reduced ? 'reduce' : 'no-preference',
    // The sky follows the clock: a time zone with the wanted hour is enough.
    timezoneId: hour === null ? 'Europe/Rome' : zoneFor(hour), serviceWorkers: 'block',
  });
  // The account's own language and theme win over what the browser remembers.
  await api(person.session.accessToken ?? person.session.token, 'PATCH', '/api/me', { locale, theme });
  const session = { ...person.session, user: { ...person.session.user, theme, locale } };
  await context.addInitScript(([value, look, lang]) => {
    if (!localStorage.getItem('pigeon.session')) localStorage.setItem('pigeon.session', value);
    localStorage.setItem('pigeon.theme', look);
    localStorage.setItem('pigeon.lang', lang);
  }, [JSON.stringify(session), theme, locale]);
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (err) => errors.push(`error: ${err.message}`));
  page.on('console', (message) => {
    if (message.type() === 'error' || /Content Security|Maximum update/.test(message.text())) errors.push(`${message.type()}: ${message.text().slice(0, 300)}`);
  });
  return { page, context, errors, open: (route) => page.goto(WEB + route) };
}

function zoneFor(hour) {
  const offset = ((hour - new Date().getUTCHours() + 36) % 24) - 12;
  // The sign of Etc/GMT zones is upside down.
  return offset === 0 ? 'Etc/GMT' : `Etc/GMT${offset > 0 ? '-' : '+'}${Math.abs(offset)}`;
}
