// The screens around the chat, in a real browser with several people: sign up, recover, requests, groups, invites,
// settings, search, saved messages, log out.
//
//   1. A server on an EMPTY test database, with CORS_ORIGINS=<WEB> and its output in a file (email codes are printed there).
//   2. EXPO_PUBLIC_API_URL=<API> EXPO_PUBLIC_APP_URL=<WEB> npx expo export --platform web, and the result served on WEB.
//   3. WEB=http://localhost:4212 API=http://localhost:4112 SERVER_LOG=server.log SHOTS=/tmp/shots node e2e/home.mjs
//
// The server allows ten sign-ups an hour from one address: restart it when you repeat the test often.
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { chromium } from 'playwright-core';

const WEB = process.env.WEB ?? 'http://localhost:4212';
const API = process.env.API ?? 'http://localhost:4112';
const SHOTS = process.env.SHOTS;
const LOG = process.env.SERVER_LOG;
/** Optional, e.g. "docker exec DB psql -U pigeon -d homeui": also tests the admin page and new terms. */
const PSQL = process.env.PIGEON_PSQL?.split(' ');
const sql = (text) => execFileSync(PSQL[0], [...PSQL.slice(1), '-c', text], { stdio: 'pipe' });
const PHONE = { width: 390, height: 844 };
const DESK = { width: 1280, height: 900 };
const PASSWORD = 'piccione-volante';
const tag = Math.random().toString(36).slice(2, 6);
if (SHOTS) mkdirSync(SHOTS, { recursive: true });

let passed = 0;
const failures = [];
async function check(label, run) {
  try {
    const value = await run();
    if (value === false) throw new Error('was false');
    passed += 1;
    console.log('ok   ', label);
  } catch (error) {
    failures.push(label);
    console.log('FAIL ', label, '-', String(error.message).split('\n')[0]);
    if (SHOTS && current) await current.screenshot({ path: `${SHOTS}/fail-${failures.length}.png` }).catch(() => undefined);
  }
}
let current = null;

// --- People who only use the API ---------------------------------------------------------------------------
let address = 1;
async function api(method, path, { token, body } = {}) {
  const res = await fetch(API + path, {
    method,
    headers: {
      'content-type': 'application/json', 'x-pigeon-client': '2', 'x-forwarded-for': `10.9.${address >> 8}.${address++ & 255}`,
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new Error(`${method} ${path}: ${res.status} ${data?.error?.code}`);
  return data;
}
async function friend(name, displayName, bio = '', color = 'teal', emoji = 'wing') {
  const username = `${name}_${tag}`;
  const { accessToken: token } = await api('POST', '/api/auth/register', { body: { username, password: PASSWORD, acceptTerms: true } });
  await api('PATCH', '/api/me', { token, body: { displayName, bio, avatarColor: color, avatarEmoji: emoji } });
  return { username, token, displayName };
}
const say = (who, chatId, body) => api('POST', `/api/chats/${chatId}/messages`, { token: who.token, body: typeof body === 'string' ? { content: body } : body });

// --- Browser ------------------------------------------------------------------------------------------------
const browser = await chromium.launch({ executablePath: process.env.CHROME ?? '/usr/bin/google-chrome', headless: true });
const noise = [];
async function open(viewport = PHONE, options = {}) {
  const context = await browser.newContext({ viewport, hasTouch: true, locale: 'it-IT', colorScheme: 'light', permissions: ['clipboard-read', 'clipboard-write'], ...options });
  // Going offline in a test leaves open sockets alive; a real loss of network does not.
  await context.addInitScript(() => {
    const Real = window.WebSocket;
    window.WebSocket = class extends Real {
      constructor(...args) {
        super(...args);
        window.addEventListener('offline', () => this.close());
      }
    };
  });
  const page = await context.newPage();
  page.setDefaultTimeout(8000);
  page.on('pageerror', (error) => noise.push(`${page.url()}: ${error.message}`));
  page.on('console', (message) => {
    if (message.type() === 'error' && !/Failed to load resource|WebSocket|net::ERR/.test(message.text())) noise.push(`${page.url()}: ${message.text().slice(0, 300)}`);
  });
  current = page;
  return page;
}
const rawKeys = new Set();
/** A text nobody translated shows its key, like home.search. */
async function scanKeys(page, name) {
  const text = await page.evaluate(() => document.body.innerText + [...document.querySelectorAll('[aria-label],[placeholder]')].map((e) => ` ${e.getAttribute('aria-label')} ${e.getAttribute('placeholder')}`).join(''));
  for (const key of text.match(/\b(home|auth|groups?|settings|legal|search|admin|profile|common|error|nest|chat|pigeon|secret|games?|tabs|shell|avatar|invite)\.[a-z]\w*(\.\w+)*/g) ?? []) rawKeys.add(`${name}: ${key}`);
}
async function shot(page, name) {
  await page.waitForTimeout(350);
  await scanKeys(page, name);
  if (!SHOTS) return;
  await page.screenshot({ path: `${SHOTS}/${name}.png` });
}
/** The same page in both sizes and both schemes. */
async function shots(page, name, sizes = [['phone', PHONE], ['desk', DESK]]) {
  for (const [size, viewport] of sizes) {
    await page.setViewportSize(viewport);
    for (const colorScheme of ['light', 'dark']) {
      await page.emulateMedia({ colorScheme });
      await shot(page, `${name}-${size}-${colorScheme}`);
    }
  }
  await page.emulateMedia({ colorScheme: 'light' });
  await page.setViewportSize(PHONE);
}
// Expo Router keeps the previous screens mounted (hidden), so always look at what is visible.
const id = (page, testId) => page.locator(`[data-testid="${testId}"]:visible`).last();
const button = (page, name) => page.getByRole('button', { name, exact: typeof name === 'string' }).locator('visible=true').last();
const seen = (page, text) => page.getByText(text).locator('visible=true').first().waitFor();
const readCodes = (text) => [...new Set(text.match(/\b[A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4}\b/g))];
const goto = (page, path) => page.goto(WEB + path, { waitUntil: 'load' });

async function register(page, username) {
  await id(page, 'username').fill(username);
  await id(page, 'password').fill(PASSWORD);
  await id(page, 'terms').click();
  await button(page, 'Registrati').click();
  await page.waitForURL('**/recovery-kit');
}

try {
  // --- Sign up ------------------------------------------------------------------------------------------------
  const anna = `anna_${tag}`;
  let page = await open();
  await goto(page, '/');
  await page.waitForURL('**/login');
  await id(page, 'username').waitFor();
  await shots(page, 'login');
  await check('login: empty and wrong credentials are explained', async () => {
    await button(page, 'Entra').click();
    await seen(page, 'Inserisci username e password.');
    await id(page, 'username').fill('nessuno_qui');
    await id(page, 'password').fill('sbagliata1');
    await id(page, 'password').press('Enter');
    await seen(page, 'Username o password non corretti.');
  });
  await check('login: the page scrolling to the password field does not close the keyboard', async () => {
    // What a phone does: the keyboard takes half of the window and the browser scrolls to the field.
    await id(page, 'password').click();
    await page.setViewportSize({ width: PHONE.width, height: 380 });
    const moved = await id(page, 'password').evaluate((el) => {
      let box = el.parentElement;
      while (box && !(box.scrollHeight > box.clientHeight + 40 && /auto|scroll/.test(getComputedStyle(box).overflowY))) box = box.parentElement;
      box.scrollTop = 0;
      box.scrollTop = 150;
      return box.scrollTop;
    });
    await page.waitForTimeout(300);
    const focused = await page.evaluate(() => document.activeElement?.getAttribute('data-testid'));
    await page.setViewportSize(PHONE);
    if (moved < 100) throw new Error('the page did not scroll');
    return focused === 'password';
  });
  await check('browsers see a real form with the right autocomplete', async () =>
    (await page.locator('form input[autocomplete="username"]').count()) > 0 && (await page.locator('form input[autocomplete="current-password"]').count()) > 0);
  await page.getByRole('link', { name: 'Registrati' }).click();
  await page.waitForURL('**/register');
  await check('register: errors appear under each field', async () => {
    await id(page, 'username').fill('a!');
    await id(page, 'password').fill('corta');
    await id(page, 'email').fill('non-una-email');
    await button(page, 'Registrati').click();
    for (const text of ['Lo username deve avere', 'La password deve avere', 'Inserisci un indirizzo email valido', 'Devi accettare i Termini']) await seen(page, new RegExp(text));
  });
  await shots(page, 'register');
  await page.getByRole('link', { name: 'Leggi termini e informativa' }).click();
  await page.waitForURL('**/legal');
  await shots(page, 'legal');
  await check('legal says who can read what', () => seen(page, /può tecnicamente leggere le chat normali/));
  await button(page, 'Indietro').click();
  await page.waitForURL('**/register');
  await id(page, 'email').fill(`${anna}@example.test`);
  let codes = [];
  await check('register, then the recovery kit', async () => {
    await register(page, anna);
    await seen(page, 'Copia tutti i codici');
    const text = await page.locator('body').innerText();
    codes = readCodes(text);
    return codes.length === 10;
  });
  await shots(page, 'recovery-kit');
  await check('recovery codes are never broken over two lines', async () => {
    for (const width of [360, 320]) {
      await page.setViewportSize({ width, height: 740 });
      await shot(page, `recovery-kit-${width}`);
      const heights = await page.getByText(/^[A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4}$/).evaluateAll((all) => all.map((e) => e.getClientRects().length && e.offsetHeight));
      if (heights.length !== 10 || heights.some((h) => h > 24)) return false;
    }
    await page.setViewportSize(PHONE);
  });
  await button(page, 'Ho salvato i codici, entra').click();
  await page.waitForURL('**/home');
  await check('first run offers my card', () => seen(page, /si comincia/));
  await shots(page, 'first-run');

  // --- Requests -------------------------------------------------------------------------------------------------
  const marco = await friend('marco', 'Marco Rossi', 'Sempre in ritardo, come i piccioni viaggiatori.', 'sky', 'star');
  const giulia = await friend('giulia', 'Giulia', 'Caffè e tetti', 'rose', 'moon');
  const luca = await friend('luca', 'Luca Bianchi', '', 'moss', 'leaf');
  const sara = await friend('sara', 'Sara', '', 'violet', 'cloud');
  const ask = async (who, content) => (await api('POST', '/api/chats/request', { token: who.token, body: { username: anna, content } })).chatId;
  const withMarco = await ask(marco, 'Ciao Anna! Adottiamo un piccione insieme?');
  const withGiulia = await ask(giulia, 'Ehi, sono Giulia del corso di ceramica');
  const withLuca = await ask(luca, 'Sono Luca, il vicino');
  await check('requests arrive live on the home screen', () => seen(page, 'Ciao Anna! Adottiamo un piccione insieme?'));
  await shot(page, 'requests-phone-light');
  await check('accepting a request opens the chat', async () => {
    const card = page.getByText('Ciao Anna! Adottiamo un piccione insieme?').locator('visible=true').first();
    await card.waitFor();
    // Newest first: accept until Marco's chat is open.
    for (let i = 0; i < 3; i++) {
      await page.getByRole('button', { name: 'Accetta', exact: true }).locator('visible=true').first().click();
      await page.waitForURL('**/chat/*');
      await goto(page, '/home');
      await page.getByText('Chat').first().waitFor().catch(() => undefined);
      await page.waitForTimeout(400);
    }
    await id(page, `chat-${withMarco}`).waitFor();
    await id(page, `chat-${withLuca}`).waitFor();
  });
  await check('declining asks first, because it is final', async () => {
    const paolo = await friend('paolo', 'Paolo', '', 'teal', 'wing');
    const chat = await ask(paolo, 'Vendo mangime all’ingrosso');
    await goto(page, '/home');
    await seen(page, /mangime all/);
    const status = async () => (await api('GET', `/api/chats/${chat}`, { token: paolo.token })).rawStatus;
    await button(page, 'Rifiuta').click();
    await seen(page, /È per sempre: la chat con Paolo/);
    await shot(page, 'decline-dialog');
    await button(page, 'Annulla').click();
    await page.waitForTimeout(500);
    if ((await status()) !== 'pending') return false;
    await button(page, 'Rifiuta').click();
    await seen(page, /È per sempre/);
    await button(page, 'Rifiuta').click();
    await seen(page, 'Richiesta rifiutata.');
    return (await status()) === 'declined';
  });
  await check('writing to somebody new by username', async () => {
    await id(page, 'new').click();
    await page.getByRole('menuitem', { name: 'Nuova chat' }).click();
    await page.waitForURL('**/new-chat');
    await shots(page, 'new-chat');
    await id(page, 'find').fill('nessuno_mai');
    await button(page, 'Cerca').click();
    await seen(page, /Nessun @nessuno_mai/);
    await id(page, 'find').fill(`@${sara.username}`);
    await id(page, 'find').press('Enter');
    await id(page, 'person').waitFor();
    await shot(page, 'person-phone-light');
    await button(page, 'Invia richiesta').click();
    await page.waitForURL('**/chat/*');
    await goto(page, '/home');
    await seen(page, 'In attesa di risposta: Sara');
  });

  // --- A lived-in list --------------------------------------------------------------------------------------------
  const annaApi = await api('POST', '/api/auth/login', { body: { username: anna, password: PASSWORD } });
  const me = { token: annaApi.accessToken };
  const adopt = async (chatId, who, index) => {
    const { pigeons } = await api('GET', '/api/dovecote', { token: who.token });
    await api('POST', `/api/chats/${chatId}/pigeon`, { token: who.token, body: { action: 'request', poolId: pigeons[index].id } });
    await api('POST', `/api/chats/${chatId}/pigeon`, { token: me.token, body: { action: 'accept' } });
  };
  await adopt(withMarco, marco, 0);
  await adopt(withGiulia, giulia, 1);
  await say(marco, withMarco, 'Gli ho dato un pezzo di cornetto. Ne vuole ancora.');
  await say(me, withMarco, 'Allora stasera pizza per tutti e tre');
  await say(giulia, withGiulia, 'Guarda che tramonto dal tetto oggi');
  await say(giulia, withGiulia, { poll: { question: 'Dove ci vediamo?', options: ['Piazza', 'Tetto'], multiple: false } });
  await say(luca, withLuca, 'Il pacco è da me');
  await say(me, withLuca, 'Grazie, passo dopo cena!');
  await api('PATCH', `/api/chats/${withLuca}/settings`, { token: me.token, body: { mutedUntil: '2999-12-31T00:00:00.000Z' } });

  // --- Groups --------------------------------------------------------------------------------------------------------
  let groupId = 0;
  await check('create a group', async () => {
    await goto(page, '/new-group');
    await button(page, 'Crea gruppo').click();
    await seen(page, /Dai un nome al gruppo/);
    await id(page, 'group-name').fill('Piccioni di piazza');
    await page.getByRole('checkbox', { name: 'Marco Rossi' }).click();
    await page.getByRole('checkbox', { name: 'Giulia' }).click();
    await shots(page, 'new-group');
    await button(page, 'Crea gruppo').click();
    await page.waitForURL('**/chat/*');
    groupId = Number(/chat\/(\d+)/.exec(page.url())[1]);
  });
  await say(giulia, groupId, { content: `@${anna} porti tu le briciole?`, mentions: [annaApi.user.id] });
  await goto(page, '/home');
  await check('the list shows the mention, the poll and who wrote', async () => {
    await seen(page, /Giulia: @anna/);
    await page.getByLabel('ti hanno menzionato').locator('visible=true').first().waitFor();
    await seen(page, /Dove ci vediamo/);
  });
  await page.waitForTimeout(600);
  await shots(page, 'home');
  await check('filters', async () => {
    await page.getByRole('tab', { name: /^Gruppi/ }).click();
    await id(page, `chat-${groupId}`).waitFor();
    return (await page.locator(`[data-testid="chat-${withMarco}"]:visible`).count()) === 0;
  });
  await page.getByRole('tab', { name: 'Tutte' }).click();
  await check('menu: pin, archive, find it again, mark as read', async () => {
    await id(page, `chat-${withLuca}`).click({ button: 'right' });
    await shot(page, 'chat-menu-phone-light');
    await page.getByRole('menuitem', { name: 'Fissa in alto' }).click();
    await page.waitForFunction((want) => [...document.querySelectorAll('[data-testid^="chat-"]')].filter((e) => e.offsetParent)[0]?.dataset.testid === want, `chat-${withLuca}`);
    await id(page, `chat-${withGiulia}`).click({ button: 'right' });
    await page.getByRole('menuitem', { name: 'Segna come letta' }).click();
    await page.waitForFunction((want) => !/non lett/.test(document.querySelector(`[data-testid="${want}"]`)?.getAttribute('aria-label') ?? 'non lett'), `chat-${withGiulia}`);
    await id(page, `chat-${withGiulia}`).click({ button: 'right' });
    await page.getByRole('menuitem', { name: 'Archivia' }).click();
    await page.getByRole('tab', { name: /^Archiviate/ }).click();
    await id(page, `chat-${withGiulia}`).click({ button: 'right' });
    await page.getByRole('menuitem', { name: "Togli dall’archivio" }).click();
    await id(page, `chat-${withMarco}`).waitFor();
  });
  await check('swiping a chat to the left archives it', async () => {
    await page.waitForTimeout(800); // the menu closes and the rows settle
    const box = await id(page, `chat-${withMarco}`).boundingBox();
    const y = box.y + box.height / 2;
    // A finger, not a mouse: that is who swipes.
    const cdp = await page.context().newCDPSession(page);
    const finger = (type, x) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: x === undefined ? [] : [{ x, y }] });
    await finger('touchStart', 250);
    for (let x = 240; x >= 120; x -= 10) await finger('touchMove', x);
    await shot(page, 'swipe-phone-light');
    await finger('touchEnd');
    await page.getByRole('tab', { name: /^Archiviate/ }).waitFor();
    await api('PATCH', `/api/chats/${withMarco}/settings`, { token: me.token, body: { archived: false } });
    await id(page, `chat-${withMarco}`).waitFor();
    return /\/home$/.test(page.url());
  });
  await check('reading and answering in the app leaves the chat read, also after a reload', async () => {
    const unread = async () => (await api('GET', '/api/home', { token: me.token })).conversations.find((c) => c.chatId === withLuca).unread;
    await api('POST', `/api/chats/${withLuca}/messages`, { token: luca.token, body: { clientId: crypto.randomUUID(), content: 'Ci sei?' } });
    if ((await unread()) === 0) return false;
    await id(page, `chat-${withLuca}`).click();
    await id(page, 'composer-input').fill('Eccomi');
    await button(page, 'Invia').click();
    await page.waitForTimeout(1500);
    await goto(page, '/home');
    await id(page, `chat-${withLuca}`).waitFor();
    return (await unread()) === 0 && !/non lett/.test(await id(page, `chat-${withLuca}`).getAttribute('aria-label'));
  });
  await check('the list has the right ticks after a reload, for a chat never opened there', async () => {
    const sent = await say(me, withGiulia, 'Letto?');
    const other = await open();
    await goto(other, '/login');
    await id(other, 'username').fill(anna);
    await id(other, 'password').fill(PASSWORD);
    await id(other, 'password').press('Enter');
    await id(other, `chat-${withGiulia}`).locator('[data-testid="tick-sent"]').waitFor();
    await api('POST', `/api/chats/${withGiulia}/read`, { token: giulia.token, body: { lastMessageId: sent.message.id } });
    await id(other, `chat-${withGiulia}`).locator('[data-testid="tick-read"]').waitFor(); // live
    await other.reload();
    await id(other, `chat-${withGiulia}`).locator('[data-testid="tick-read"]').waitFor();
    await shot(other, 'ticks-phone-light');
    await other.context().close();
    current = page;
  });
  await check('typing shows in the list', async () => {
    const socket = new WebSocket(`${API.replace('http', 'ws')}/ws?token=${marco.token}&client=2`);
    await new Promise((resolve, reject) => {
      socket.onopen = resolve;
      socket.onerror = reject;
    });
    await fetch(`${API}/api/chats/${withMarco}/typing`, { method: 'POST', headers: { authorization: `Bearer ${marco.token}`, 'content-type': 'application/json', 'x-pigeon-client': '2' }, body: '{"typing":true}' });
    await seen(page, 'sta scrivendo…');
    socket.close();
  });

  await check('group page: description, role, invite, removal renews the link', async () => {
    await goto(page, `/group/${groupId}`);
    await seen(page, 'Info gruppo');
    await seen(page, 'Invito al gruppo');
    await shots(page, 'group');
    const link = () => page.getByText(/invite\/[\w-]+$/).locator('visible=true').first().innerText();
    const before = await link();
    await button(page, 'Aggiungi una descrizione').click();
    await page.getByRole('textbox', { name: 'Descrizione' }).fill('Briciole, tetti e orari impossibili');
    await button(page, 'Salva').click();
    await seen(page, 'Briciole, tetti e orari impossibili');
    await button(page, /^Marco Rossi, Membro/).click();
    await page.getByRole('menuitem', { name: 'Dai il ruolo di admin' }).click();
    await button(page, /^Marco Rossi, Admin/).waitFor();
    await button(page, /^Giulia, Membro/).click();
    await page.getByRole('menuitem', { name: 'Togli dal gruppo' }).click();
    await button(page, 'Togli dal gruppo').click();
    await page.waitForFunction((old) => ![...document.querySelectorAll('div')].some((e) => e.textContent === old), before);
    if ((await link()) === before) return false;
  });
  const code = (await api('GET', `/api/chats/${groupId}`, { token: me.token })).group.inviteCode;

  await check('invite opened while signed out: sign up, recovery kit, invite, inside the group', async () => {
    const guest = await open();
    await goto(guest, `/invite/${code}`);
    await guest.waitForURL('**/register');
    await seen(guest, /Hai un invito a un gruppo/);
    await shot(guest, 'register-invited-phone-light');
    await id(guest, 'name').fill('Ospite Gentile');
    await register(guest, `ospite_${tag}`);
    await button(guest, 'Ho salvato i codici, entra').click();
    await guest.waitForURL('**/invite/*');
    await seen(guest, 'Piccioni di piazza');
    await shots(guest, 'invite');
    await button(guest, 'Entra nel gruppo').click();
    await guest.waitForURL(`**/chat/${groupId}`);
    // The chat knows the name given at sign-up. A personal link works too, and an old group link says so.
    await goto(guest, `/invite/@${giulia.username}`);
    await id(guest, 'person').waitFor();
    await goto(guest, '/invite/nonvalidoXYZ');
    await seen(guest, 'Questo invito non vale più.');
    await guest.context().close();
    current = page;
  });
  await check('a personal invite says whose it is before sign-up', async () => {
    const guest = await open();
    await goto(guest, `/invite/@${giulia.username}`);
    await guest.waitForURL('**/register');
    await seen(guest, new RegExp(`Hai aperto l’invito di @${giulia.username}`));
    await shot(guest, 'register-person-phone-light');
    await guest.context().close();
    current = page;
  });
  await check('the name given at sign-up is the one others see', async () => {
    const { members } = await api('GET', `/api/chats/${groupId}/members`, { token: me.token });
    return members.some((m) => m.user.displayName === 'Ospite Gentile');
  });
  await check('an owner who leaves hands the group over', async () => {
    await goto(page, `/group/${groupId}`);
    await button(page, 'Esci dal gruppo').click();
    await seen(page, /Il gruppo passerà a Marco Rossi/);
    await shot(page, 'leave-group-phone-light');
    await button(page, 'Esci dal gruppo').click();
    await page.waitForURL('**/home');
    return (await api('GET', `/api/chats/${groupId}`, { token: marco.token })).group.myRole === 'owner';
  });

  // --- Sealed letters -------------------------------------------------------------------------------------------------------
  const sealed = await open(DESK);
  await check('sealed letters: a request and a letter show on home and as a banner, without a name', async () => {
    await goto(sealed, '/login');
    await id(sealed, 'username').fill(marco.username);
    await id(sealed, 'password').fill(PASSWORD);
    await id(sealed, 'password').press('Enter');
    await sealed.waitForURL('**/home');
    await goto(page, '/home');
    await id(page, `chat-${withMarco}`).waitFor();
    await goto(sealed, `/secret/new?username=${anna}`);
    await button(sealed, /^Invia la richiesta/).click();
    await sealed.waitForURL(/\/secret\/\d+$/);
    current = page;
    const banner = page.getByRole('button', { name: /^Lettere sigillate: / });
    await banner.waitFor();
    if (/Marco/.test(await banner.innerText())) return false;
    await shot(page, 'sealed-banner-phone-light');
    if (!/Qualcuno vuole scriverti lettere sigillate/.test(await id(page, 'sealed').innerText())) return false;
    await id(page, 'sealed').click();
    await page.waitForURL('**/secret');
    await id(page, 'secret-row-incoming').click();
    await button(page, 'Accetta').click();
    await id(page, 'secret-input').waitFor();
    await goto(page, '/home');
    await id(page, `chat-${withMarco}`).waitFor();
    await id(sealed, 'secret-input').fill('parola nascosta');
    await id(sealed, 'secret-send').click();
    await id(page, 'sealed').getByText('Hai una lettera sigillata').waitFor();
    await seen(page, /Hai una lettera sigillata/);
    await shot(page, 'sealed-phone-light');
    if ((await page.locator('body').innerText()).includes('parola nascosta')) return false;
    await page.reload(); // still there without a live event
    await id(page, 'sealed').waitFor();
    await shots(page, 'sealed');
  });
  await sealed.context().close();
  current = page;

  // --- Search and saved messages ---------------------------------------------------------------------------------------
  await check('search finds text and people', async () => {
    await goto(page, '/search?q=tramonto');
    await button(page, /Giulia.*|tramonto/).waitFor();
    await seen(page, 'tramonto');
    await shots(page, 'search');
    await page.getByText('tramonto').locator('visible=true').last().click();
    await page.waitForURL(/chat\/\d+\?msg=\d+/);
  });
  await check('saved messages: open and remove', async () => {
    const state = await api('GET', `/api/chats/${withGiulia}`, { token: me.token });
    const message = state.messages.find((m) => m.content.includes('tramonto'));
    await api('POST', `/api/messages/${message.id}/bookmark`, { token: me.token });
    await goto(page, '/bookmarks');
    await seen(page, /tramonto/);
    await shot(page, 'bookmarks-phone-light');
    await button(page, 'Togli dai salvati').click();
    await seen(page, 'Niente nel cassetto');
  });

  // --- Settings -------------------------------------------------------------------------------------------------------------
  await goto(page, '/profile');
  await seen(page, 'Modifica profilo');
  await shots(page, 'profile');
  await check('my card', async () => {
    await button(page, 'Il mio QR').click();
    await page.getByRole('img', { name: 'Codice QR del link' }).locator('visible=true').waitFor();
    await shot(page, 'my-card-phone-light');
    await button(page, 'Copia link').click();
    await seen(page, 'Link copiato.');
    return (await page.evaluate(() => navigator.clipboard.readText())).endsWith(`/invite/@${anna}`);
  });
  await check('leaving the profile with unsaved changes asks first, also with the browser button', async () => {
    await goto(page, '/profile');
    await button(page, 'Modifica profilo').click();
    await id(page, 'display-name').fill('Mai Salvato');
    await button(page, 'Indietro').click();
    await seen(page, 'Uscire senza salvare?');
    await shot(page, 'unsaved-phone-light');
    await button(page, 'Resta').click();
    await page.waitForTimeout(500);
    if ((await id(page, 'display-name').inputValue()) !== 'Mai Salvato') return false;
    await page.goBack();
    await seen(page, 'Uscire senza salvare?');
    await button(page, 'Resta').click();
    await page.waitForTimeout(500);
    if ((await id(page, 'display-name').inputValue()) !== 'Mai Salvato' || !page.url().endsWith('/settings/profile')) return false;
    await button(page, 'Indietro').click();
    await button(page, 'Scarta').click();
    await page.waitForURL((url) => url.pathname === '/profile');
    await button(page, 'Modifica profilo').click();
    await id(page, 'display-name').fill('Mai Salvato');
    await page.waitForTimeout(300);
    await page.goBack();
    await button(page, 'Scarta').click();
    await page.waitForURL((url) => url.pathname === '/profile');
    return (await api('GET', '/api/me', { token: me.token })).user.displayName === null;
  });
  await check('edit profile: name, bio, taken username, badge, photo', async () => {
    await goto(page, '/settings/profile');
    await id(page, 'display-name').fill('Anna Verdi');
    await id(page, 'bio').fill('Amica dei piccioni');
    await page.getByLabel('Username').fill(marco.username);
    await button(page, 'Salva').click();
    await seen(page, 'Questo username è già in uso.');
    await page.getByLabel('Username').fill(anna);
    await button(page, 'Salva').click();
    await seen(page, 'Profilo aggiornato.');
    await page.getByRole('radio', { name: 'Luna' }).click();
    await page.getByRole('radio', { name: 'Viola' }).click();
    const [chooser] = await Promise.all([page.waitForEvent('filechooser'), button(page, 'Foto del profilo').click()]);
    await chooser.setFiles(new URL('../assets/icon.png', import.meta.url).pathname);
    let user = null;
    for (let i = 0; i < 20 && !user?.avatarUrl; i++) {
      await page.waitForTimeout(250);
      ({ user } = await api('GET', '/api/me', { token: me.token }));
    }
    await shots(page, 'edit-profile');
    return Boolean(user.avatarUrl) && user.displayName === 'Anna Verdi' && user.bio === 'Amica dei piccioni' && user.avatarEmoji === 'moon' && user.avatarColor === 'violet';
  });
  await check('appearance: dark theme and English, kept after a reload', async () => {
    await goto(page, '/settings/appearance');
    await seen(page, 'Aspetto e lingua');
    await shots(page, 'appearance');
    await page.getByRole('radio', { name: 'Scuro' }).click();
    await button(page, 'English').click();
    await seen(page, 'Look and language');
    await page.reload();
    await seen(page, 'Look and language');
    await shot(page, 'appearance-english-dark');
    for (const path of ['/home', `/group/${groupId}`, '/profile', '/settings/privacy', '/settings/security', '/settings/data', '/new-chat', '/bookmarks']) {
      await goto(page, path);
      await page.waitForTimeout(500);
      await shot(page, `english${path.replace(/\W+/g, '-')}`);
    }
    await goto(page, '/settings/appearance');
    const { user } = await api('GET', '/api/me', { token: me.token });
    if (user.theme !== 'dark' || user.locale !== 'en') return false;
    await page.getByRole('radio', { name: 'Auto' }).click();
    await button(page, 'Italiano').click();
    await seen(page, 'Aspetto e lingua');
  });
  await check('notifications: switches and state', async () => {
    await goto(page, '/settings/notifications');
    await page.locator('[data-testid^="push-"]:not([data-testid="push-loading"]):visible').waitFor();
    await shots(page, 'notifications');
    await page.getByRole('switch', { name: 'Avvisami quando il piccione tuba' }).click();
    await page.waitForTimeout(600);
    return (await api('GET', '/api/me', { token: me.token })).user.notifyPigeon === false;
  });
  await check('iPhone: the steps to install', async () => {
    const state = await page.context().storageState();
    const phone = await open(PHONE, { storageState: state, userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Mobile/15E148 Safari/604.1' });
    await goto(phone, '/settings/notifications');
    await id(phone, 'install-steps').waitFor();
    await shot(phone, 'iphone-steps-phone-light');
    await phone.emulateMedia({ colorScheme: 'dark' });
    await shot(phone, 'iphone-steps-phone-dark');
    await phone.context().close();
    current = page;
  });
  await check('privacy: last seen is off until I turn it on; blocked people', async () => {
    await api('POST', `/api/chats/${withLuca}/block`, { token: me.token });
    await goto(page, '/settings/privacy');
    const seenSwitch = page.getByRole('switch', { name: "Mostra l'ultimo accesso" }).or(page.getByRole('switch', { name: 'Mostra l’ultimo accesso' }));
    if ((await seenSwitch.getAttribute('aria-checked')) !== 'false') return false;
    await shots(page, 'privacy');
    await seenSwitch.click();
    await page.getByRole('switch', { name: 'Mostra le conferme di lettura' }).click();
    await button(page, 'Persone bloccate').click();
    await seen(page, `@${luca.username}`);
    await shot(page, 'blocked-phone-light');
    await button(page, /^Sblocca @/).click();
    await seen(page, 'Nessuno in castigo');
    const { user } = await api('GET', '/api/me', { token: me.token });
    return user.showLastSeen === true && user.readReceipts === false;
  });
  await check('security: devices, wrong and right password, new recovery codes', async () => {
    await goto(page, '/settings/security');
    await seen(page, 'Questo dispositivo');
    await shots(page, 'security');
    await button(page, /^Codici di recupero/).click();
    await id(page, 'current-password').fill('sbagliata1');
    await button(page, 'Genera codici').click();
    await seen(page, 'Password non corretta.');
    await id(page, 'current-password').fill(PASSWORD);
    await button(page, 'Genera codici').click();
    await seen(page, /Salvali ora/);
    const text = await page.locator('body').innerText();
    codes = readCodes(text);
    await button(page, 'Ho salvato i codici').click();
    await button(page, 'Cambia password').click();
    await id(page, 'current-password').fill(PASSWORD);
    await id(page, 'new-password').fill(`${PASSWORD}-2`);
    await shot(page, 'change-password-phone-light');
    await button(page, 'Salva').click();
    await seen(page, 'Password aggiornata.');
    // Changing it signs out the others and keeps this one.
    await page.waitForTimeout(1500);
    return /security/.test(page.url()) && codes.length === 10;
  });
  await check('data: export downloads a file with my messages', async () => {
    await goto(page, '/settings/data');
    await seen(page, 'Libera spazio');
    await shots(page, 'data');
    const [download] = await Promise.all([page.waitForEvent('download'), button(page, /^Scarica i miei dati/).click()]);
    const text = readFileSync(await download.path(), 'utf8');
    return JSON.parse(text) !== null && text.includes('pizza per tutti');
  });
  await goto(page, '/settings/about');
  await seen(page, 'Il tuo server');
  await shot(page, 'about-phone-light');

  if (PSQL) {
    await check('admin page: numbers, no names or messages', async () => {
      sql(`UPDATE users SET is_admin = TRUE WHERE username = '${anna}'`);
      await goto(page, '/profile');
      await button(page, 'Admin').click();
      await seen(page, 'Per periodo');
      await shots(page, 'admin');
      for (const tab of ['Server', 'Persone', 'Piccioni']) {
        await page.getByRole('radio', { name: tab }).locator('visible=true').click();
        await page.waitForTimeout(200);
        if (await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)) throw new Error(`${tab} is wider than the phone`);
        await shot(page, `admin-${tab.split(' ')[0].toLowerCase()}`);
      }
      await page.getByRole('radio', { name: 'Server' }).locator('visible=true').click();
      await seen(page, 'Accessi falliti');
      await shots(page, 'admin-server');
      const text = await page.locator('body').innerText();
      return !text.includes('pizza per tutti') && !text.includes(anna);
    });
    await check('new terms: a card asks, accepting brings the chats back', async () => {
      sql(`UPDATE users SET terms_version = 'old' WHERE username = '${anna}'`);
      await goto(page, '/home');
      await seen(page, 'Termini aggiornati');
      await shot(page, 'terms-phone-light');
      await button(page, 'Accetto').click();
      await page.getByText('Termini aggiornati').locator('visible=true').first().waitFor({ state: 'detached' });
      await id(page, `chat-${withMarco}`).waitFor();
    });
  } else console.log('skip  admin page and new terms (no PIGEON_PSQL)');

  // --- Offline, unsent messages, log out, recover -------------------------------------------------------------------------------
  await check('offline banner, and logging out warns about unsent messages', async () => {
    await goto(page, `/chat/${withMarco}`);
    await page.waitForTimeout(1200);
    await page.context().setOffline(true);
    await id(page, 'composer-input').fill('Questo non è ancora partito');
    await button(page, 'Invia').click();
    await page.waitForTimeout(400);
    // No reload while offline: walk back inside the app.
    await page.evaluate(() => {
      history.pushState(null, '', '/profile');
      dispatchEvent(new PopStateEvent('popstate'));
    });
    await button(page, 'Esci').click();
    await seen(page, /non è ancora partito: se esci adesso/);
    await shot(page, 'logout-warning-phone-light');
    await button(page, 'Annulla').click();
    await page.getByRole('tab', { name: /^Chat/ }).locator('visible=true').first().click();
    await seen(page, /Sei offline/);
    await shot(page, 'offline-phone-light');
    await page.context().setOffline(false);
    await page.waitForTimeout(2500);
  });
  await page.context().setOffline(false);
  await check('log out', async () => {
    await goto(page, '/profile');
    await button(page, 'Esci').click();
    await seen(page, 'Uscire da Pigeon?');
    await page.getByRole('button', { name: 'Esci', exact: true }).locator('visible=true').last().click();
    await page.waitForURL('**/login');
    return (await page.evaluate(() => Object.keys(localStorage).filter((k) => /session/i.test(k)).length)) === 0;
  });
  await check('recover with a saved code, typed carelessly', async () => {
    await page.getByRole('link', { name: 'Password dimenticata?' }).click();
    await page.waitForURL('**/recover');
    await shots(page, 'recover');
    await page.getByRole('radio', { name: 'Con un codice' }).click();
    await id(page, 'who').fill(anna);
    await id(page, 'code').fill('aaaa');
    await id(page, 'password').fill(PASSWORD);
    await button(page, 'Reimposta password ed entra').click();
    await seen(page, /Il codice ha 12 caratteri/);
    await id(page, 'code').fill(codes[3].toLowerCase().replaceAll('-', ' '));
    await shot(page, 'recover-code-phone-light');
    await button(page, 'Reimposta password ed entra').click();
    await page.waitForURL('**/home');
    await id(page, `chat-${withMarco}`).waitFor();
  });
  if (LOG && existsSync(LOG)) {
    await check('recover by email', async () => {
      const other = await open();
      await goto(other, '/recover');
      await id(other, 'who').fill(`${anna}@example.test`);
      await button(other, 'Invia codice via email').click();
      await id(other, 'code').waitFor();
      await other.waitForTimeout(800);
      const mail = readFileSync(LOG, 'utf8').split('\n').filter((line) => line.includes(`(${anna})`)).at(-1);
      await id(other, 'code').fill(/(\d{6})\D*$/.exec(mail)[1]);
      await id(other, 'password').fill(PASSWORD);
      await shot(other, 'recover-email-phone-light');
      await button(other, 'Reimposta password ed entra').click();
      await other.waitForURL('**/home');
      await other.context().close();
      current = page;
    });
  } else console.log('skip  recover by email (no SERVER_LOG)');
  await check('delete account asks twice', async () => {
    const gone = await open();
    await goto(gone, '/register');
    await register(gone, `addio_${tag}`);
    await button(gone, 'Ho salvato i codici, entra').click();
    await goto(gone, '/settings/data');
    await button(gone, /^Elimina account/).click();
    await shot(gone, 'delete-account-phone-light');
    await button(gone, 'Continua').click();
    await gone.locator('input[type="password"]:visible').fill(PASSWORD);
    await button(gone, 'Elimina definitivamente').click();
    await gone.waitForURL('**/login');
    await gone.context().close();
  });
} catch (error) {
  failures.push('the script stopped');
  console.log('STOP ', error.message.split('\n').slice(0, 4).join(' | '));
  if (SHOTS && current) await current.screenshot({ path: `${SHOTS}/stop.png` }).catch(() => undefined);
}
await check('no text is missing its translation', () => {
  if (rawKeys.size) console.log([...rawKeys].join('\n'));
  return rawKeys.size === 0;
});
await check('no errors in the browser console', () => {
  if (noise.length) console.log([...new Set(noise)].slice(0, 8).join('\n'));
  return noise.length === 0;
});
await browser.close();
console.log(`\n${passed} passed, ${failures.length} failed${failures.length ? `: ${failures.join('; ')}` : ''}`);
process.exit(failures.length ? 1 : 0);
