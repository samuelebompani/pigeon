// Nest, games, postcards and sealed letters, with two people in two real browsers.
//   node e2e/nest.mjs <folder of the web export> [folder for screenshots]
// The export must point at the API: EXPO_PUBLIC_API_URL=http://localhost:4113 npx expo export --platform web --output-dir <folder>
// The API needs its own database (PIGEON_DB, in the container PIGEON_DB_CONTAINER) and PIGEON_TICK_MS=2000.
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { adopt, api, createPair, launch, serveWeb, signIn, sql } from './nest-helpers.mjs';

const [, , webDir, shotDir] = process.argv;
if (!webDir) throw new Error('usage: node e2e/nest.mjs <web export> [screenshots]');
if (shotDir) mkdirSync(shotDir, { recursive: true });

const server = await serveWeb(path.resolve(webDir));
const browser = await launch();
const results = [];
const people = [];
async function step(name, run) {
  const from = Date.now();
  try {
    const note = await run();
    results.push(true);
    console.log(`ok    ${name}${note ? ` (${note})` : ''} ${Date.now() - from} ms`);
  } catch (err) {
    results.push(false);
    console.log(`FAIL  ${name}\n      ${String(err?.message ?? err).split('\n').slice(0, 6).join('\n      ')}`);
    await Promise.all(people.map((p, i) => p.page.screenshot({ path: path.join(shotDir ?? '/tmp', `fail-${results.length}-${i}.png`) }).catch(() => undefined)));
  }
}
const shot = (person, name) => (shotDir ? person.page.waitForTimeout(500).then(() => person.page.screenshot({ path: path.join(shotDir, `${name}.png`) })) : undefined);
const button = (person, name, exact = false) => person.page.getByRole('button', { name, exact });
const until = async (read, want, ms = 8000) => {
  const end = Date.now() + ms;
  for (;;) {
    const value = await read();
    if (want(value)) return value;
    if (Date.now() > end) throw new Error(`still ${JSON.stringify(value)}`);
    await new Promise((resolve) => { setTimeout(resolve, 150); });
  }
};
/** Frames per second and slow frames, measured inside the page while `play` runs. */
async function frames(person, play) {
  await person.page.evaluate(() => {
    window.__frames = [];
    const tick = (now) => { if (window.__frames) { window.__frames.push(now); requestAnimationFrame(tick); } };
    requestAnimationFrame(tick);
  });
  await play();
  return person.page.evaluate(() => {
    const list = window.__frames;
    window.__frames = null;
    const gaps = list.slice(1).map((t, i) => t - list[i]).sort((a, b) => a - b);
    return { fps: Math.round((gaps.length * 1000) / (list.at(-1) - list[0])), p95: Math.round(gaps[Math.floor(gaps.length * 0.95)]), over50: gaps.filter((g) => g > 50).length, frames: gaps.length };
  });
}

try {
  const pair = await createPair();
  const { chatId } = pair;
  const ada = await signIn(browser, pair.ada);
  const leo = await signIn(browser, pair.leo, { width: 1280, height: 900 });
  people.push(ada, leo);
  for (const { page } of people) page.setDefaultTimeout(9000);

  // --- Nest --------------------------------------------------------------------------------------------------
  await step('adopt: ask in one browser, accept in the other, both see it live', async () => {
    await Promise.all([ada.open(`/nest/${chatId}`), leo.open(`/nest/${chatId}`)]);
    await button(ada, 'Scegliete un piccione').last().click();
    await ada.page.getByRole('button', { name: /^Porta .* nel nido$/ }).first().click();
    await leo.page.getByRole('button', { name: 'Sì, in casa!' }).click();
    await ada.page.getByTestId('nest-pigeon').waitFor();
    assert.equal(sql(`SELECT status FROM pigeons WHERE chat_id=${chatId}`), 'active');
    await shot(leo, 'e2e-reveal');
    await leo.page.keyboard.press('Escape');
    await leo.page.getByTestId('nest-pigeon').waitFor();
  });
  await step('pet by stroking: the server counts it and the other person hears about it', async () => {
    const box = await ada.page.getByTestId('nest-pigeon').boundingBox();
    const [x, y] = [box.x + box.width / 2, box.y + box.height * 0.45];
    await ada.page.mouse.move(x - 40, y);
    await ada.page.mouse.down();
    for (let i = 0; i < 24; i += 1) await ada.page.mouse.move(x + Math.sin(i / 2) * 50, y + (i % 3) * 4);
    await ada.page.mouse.up();
    await until(() => sql(`SELECT last_petted_at IS NOT NULL FROM pigeons WHERE chat_id=${chatId}`), (v) => v === 't');
    await leo.page.getByText(/Ada/).first().waitFor({ timeout: 5000 });
    await shot(ada, 'e2e-pet');
  });
  await step('feed by tapping and by dragging', async () => {
    sql(`UPDATE pigeons SET hunger=70 WHERE chat_id=${chatId}`);
    await ada.page.getByTestId('nest-food').click();
    const after = await until(() => Number(sql(`SELECT hunger FROM pigeons WHERE chat_id=${chatId}`)), (v) => v < 70);
    await ada.page.waitForTimeout(6500);
    sql(`UPDATE pigeons SET hunger=80 WHERE chat_id=${chatId}`);
    const food = await ada.page.getByTestId('nest-food').boundingBox();
    const bird = await ada.page.getByTestId('nest-pigeon').boundingBox();
    await ada.page.mouse.move(food.x + food.width / 2, food.y + food.height / 2);
    await ada.page.mouse.down();
    await ada.page.mouse.move(bird.x + bird.width / 2, bird.y + bird.height / 2, { steps: 12 });
    await ada.page.mouse.up();
    const dragged = await until(() => Number(sql(`SELECT hunger FROM pigeons WHERE chat_id=${chatId}`)), (v) => v < 80);
    await shot(ada, 'e2e-feed');
    return `70→${after}, 80→${dragged}`;
  });
  await step('feed and pet from the keyboard', async () => {
    const { page } = leo;
    sql(`UPDATE pigeons SET hunger=75, last_petted_at=NULL WHERE chat_id=${chatId}`);
    await leo.open(`/nest/${chatId}`);
    await page.getByTestId('nest-food').focus();
    await page.keyboard.press('Enter');
    await until(() => Number(sql(`SELECT hunger FROM pigeons WHERE chat_id=${chatId}`)), (v) => v < 75);
    await page.getByTestId('nest-pigeon').focus();
    await page.keyboard.press('Space');
    await until(() => sql(`SELECT last_petted_at IS NOT NULL FROM pigeons WHERE chat_id=${chatId}`), (v) => v === 't');
  });
  await step('dress: quick taps end in one look, locked things stay locked, the other browser follows', async () => {
    await ada.page.getByTestId('nest-dress').click();
    // In December the Christmas things come first, at any level.
    if (await ada.page.getByRole('tab', { name: 'Natale' }).count()) {
      await button(ada, 'Cappello di Natale', true).click();
      await until(() => sql(`SELECT accessories FROM pigeons WHERE chat_id=${chatId}`), (v) => v.includes('santa_hat'));
    }
    await ada.page.getByRole('tab', { name: 'Piume' }).click();
    for (const name of ['Bianco', 'Nero', 'Crema']) await button(ada, name, true).click();
    await ada.page.getByRole('tab', { name: 'Testa' }).click();
    await button(ada, 'Berretto di lana', true).click();
    await button(ada, /^Casco da astronauta/).click();
    await ada.page.getByText(/livello 25/i).first().waitFor();
    await until(() => sql(`SELECT row_to_json(p)::text FROM pigeons p WHERE chat_id=${chatId}`), (v) => v.includes('crema') && v.includes('beanie') && !v.includes('astronaut'));
    await shot(ada, 'e2e-dress');
    await button(ada, 'Chiudi').first().click();
    await leo.page.getByTestId('nest-dress').click();
    await leo.page.getByRole('tab', { name: 'Piume' }).click();
    await leo.page.locator('[aria-label="Crema"][aria-pressed="true"]').waitFor();
    await button(leo, 'Chiudi', true).last().click();
  });
  await step('one hunger bar: the chat and the nest say the same thing', async () => {
    sql(`UPDATE pigeons SET hunger=30, hunger_updated_at=now() WHERE chat_id=${chatId}`);
    const read = async (route) => {
      await ada.open(route);
      const bar = ada.page.getByTestId('tummy').last();
      await bar.waitFor();
      assert.ok((await bar.locator('div > div').first().boundingBox()).height >= 7, 'the bar itself must show');
      return until(() => bar.getAttribute('aria-valuenow'), (v) => v === '70');
    };
    await read(`/chat/${chatId}`);
    await shot(ada, 'e2e-tummy-chat');
    await read(`/nest/${chatId}`);
  });
  await step('browser Back closes the wardrobe and stays in the nest', async () => {
    await ada.page.getByTestId('nest-dress').click();
    await ada.page.getByRole('tab', { name: 'Piume' }).waitFor();
    await ada.page.waitForTimeout(300);
    await ada.page.goBack();
    await ada.page.getByTestId('nest-dress').waitFor();
    assert.match(ada.page.url(), new RegExp(`/nest/${chatId}$`));
  });
  await step('the title has a bar of its own once the page is scrolled', async () => {
    const opacity = () => ada.page.getByTestId('nest-bar').evaluate((e) => Number(getComputedStyle(e).opacity));
    assert.equal(await opacity(), 0);
    await ada.page.mouse.move(195, 640);
    await ada.page.mouse.wheel(0, 900);
    await until(opacity, (v) => v === 1);
    await shot(ada, 'e2e-scrolled');
    await ada.page.mouse.wheel(0, -900);
    await until(opacity, (v) => v === 0);
  });
  await step('dragging the page moves far things less and never the ground under the pigeon', async () => {
    const tops = () => ada.page.evaluate(() => {
      const svgs = [...document.querySelectorAll('svg')].map((s) => s.getBoundingClientRect()).filter((r) => r.width >= 390).slice(0, 3);
      return [...svgs.map((r) => r.top), document.querySelector('[data-testid="nest-pigeon"]').getBoundingClientRect().top];
    });
    await ada.page.waitForTimeout(800);
    const before = await tops();
    await ada.page.mouse.move(195, 640);
    await ada.page.mouse.wheel(0, 200);
    await ada.page.waitForTimeout(500);
    const moved = (await tops()).map((top, i) => Math.round(before[i] - top));
    const [sky, back, front] = moved;
    assert.ok(sky < back && back < front, JSON.stringify(moved));
    assert.equal(front, 200);
    return `sky ${sky}, houses ${back}, ground ${front} for 200`;
  });

  if (!results[0]) throw new Error('without a pigeon the rest means nothing');

  // --- Games -------------------------------------------------------------------------------------------------------
  const startGame = async (game) => {
    await ada.open(`/games/${chatId}?game=${game}`);
    await button(ada, 'Si parte!').click();
    await ada.page.getByTestId('game-play').waitFor();
  };
  const bestOf = (game) => Number(sql(`SELECT COALESCE(MAX(score),0) FROM game_scores WHERE chat_id=${chatId} AND game='${game}'`));
  await step('Gran Premio: play, crash, score on the board', async () => {
    await startGame('race');
    const speed = await frames(ada, async () => {
      for (let i = 0; i < 60 && !(await ada.page.getByTestId('game-over').isVisible()); i += 1) {
        await ada.page.mouse.click(200, 400);
        await ada.page.waitForTimeout(430);
      }
    });
    await ada.page.getByTestId('game-over').waitFor({ timeout: 20_000 });
    const score = Number(await ada.page.getByTestId('game-result').innerText());
    await ada.page.getByTestId('score-saved').waitFor({ timeout: 12_000 });
    assert.equal(bestOf('race'), score);
    await shot(ada, 'e2e-race');
    return `score ${score}, ${JSON.stringify(speed)}`;
  });
  await step('browser Back pauses the match, and only the second one leaves it', async () => {
    await startGame('race');
    await ada.page.waitForTimeout(300);
    await ada.page.goBack();
    await ada.page.getByTestId('game-play-paused').waitFor();
    await ada.page.waitForTimeout(300);
    await ada.page.goBack();
    await ada.page.getByTestId('play-race').waitFor();
    assert.match(ada.page.url(), new RegExp(`/games/${chatId}`));
  });
  await step('Briciole: pause when the page is hidden, play to the end, challenge in the chat', async () => {
    await startGame('crumbs');
    await ada.page.evaluate(() => {
      Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true });
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await ada.page.getByTestId('game-play-paused').waitFor();
    await ada.page.evaluate(() => {
      Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true });
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await button(ada, 'Riprendi').click();
    await ada.page.getByTestId('game-play').waitFor();
    const speed = await frames(ada, async () => {
      for (let i = 0; i < 400 && await ada.page.getByTestId('game-play').isVisible(); i += 1) {
        await ada.page.mouse.move(195 + Math.sin(i / 3) * 160, 600);
        await ada.page.waitForTimeout(110);
      }
    });
    await ada.page.getByTestId('game-over').waitFor({ timeout: 10_000 });
    const score = Number(await ada.page.getByTestId('game-result').innerText());
    await ada.page.getByTestId('score-saved').waitFor({ timeout: 12_000 });
    assert.equal(bestOf('crumbs'), score);
    await shot(ada, 'e2e-crumbs');
    await button(ada, 'Sfida in chat').click();
    await until(() => sql(`SELECT COUNT(*) FROM messages WHERE chat_id=${chatId} AND content LIKE '%Briciole%'`), (v) => v === '1');
    return `score ${score}, ${JSON.stringify(speed)}`;
  });

  // --- Postcard -------------------------------------------------------------------------------------------------------
  await step('a written postcard is still there after Back', async () => {
    await ada.open(`/nest/${chatId}`);
    await ada.page.getByTestId('nest-postcard').click();
    await ada.page.getByRole('textbox').last().fill('Una bozza da finire');
    await ada.page.goBack();
    await ada.page.getByTestId('nest-postcard').click();
    await until(() => ada.page.getByRole('textbox').last().inputValue(), (v) => v === 'Una bozza da finire');
  });
  await step('postcard: take-off, sealed for the other person, no second one, landing', async () => {
    await leo.open(`/nest/${chatId}`);
    await leo.page.getByTestId('nest-pigeon').waitFor();
    await ada.open(`/postcard/${chatId}`);
    await ada.page.getByRole('textbox').last().fill('Saluti dal tetto più alto');
    await button(ada, 'Mare', true).click();
    await button(ada, /^Fai decollare/).click();
    await ada.page.getByTestId('postcard-sent').waitFor({ timeout: 9000 });
    const id = await until(() => sql(`SELECT p.message_id FROM postcards p JOIN messages m ON m.id=p.message_id WHERE m.chat_id=${chatId}`), Boolean);
    const read = async () => JSON.stringify(await api(pair.leo.token, 'GET', `/api/chats/${chatId}/messages`));
    assert.ok(!(await read()).includes('tetto più alto'), 'the text must not reach the other person in flight');
    // Leo's nest empties by itself, and nothing that needs the pigeon is offered.
    await leo.page.getByTestId('nest-away').waitFor();
    assert.match(await leo.page.getByTestId('nest-back-at').innerText(), /Torna (domani )?alle \d\d:\d\d/);
    assert.equal(await leo.page.getByTestId('nest-pigeon').count(), 0);
    for (const tile of ['postcard', 'games', 'dress']) assert.ok(await leo.page.getByTestId(`nest-${tile}`).isDisabled(), tile);
    await shot(leo, 'e2e-away-wide');
    for (const [route, name] of [[`/postcard/${chatId}`, 'postcard'], [`/games/${chatId}?game=race`, 'games']]) {
      await leo.open(route);
      await leo.page.getByText(/è in volo$/).last().waitFor();
      await shot(leo, `e2e-away-${name}`);
    }
    const second = { content: 'anch’io', postcard: { design: 'sea', flightSeconds: 600 } };
    await assert.rejects(api(pair.leo.token, 'POST', `/api/chats/${chatId}/messages`, second), /already_flying/);
    await assert.rejects(api(pair.leo.token, 'POST', `/api/chats/${chatId}/pigeon`, { action: 'feed' }), /pigeon\.away/);
    await leo.open(`/nest/${chatId}`);
    await leo.page.getByTestId('nest-away').waitFor();
    await ada.open(`/nest/${chatId}`);
    await ada.page.getByTestId('nest-away').waitFor();
    await shot(ada, 'e2e-away');
    await ada.open(`/postcard/${chatId}`);
    await ada.page.getByTestId('postcard-flying').waitFor();
    // The server looks for landings at its own pace, not at PIGEON_TICK_MS.
    sql(`UPDATE postcards SET arrives_at = now() WHERE message_id=${id}`);
    await until(() => sql(`SELECT landed_at IS NOT NULL FROM postcards WHERE message_id=${id}`), (v) => v === 't', 16_000);
    await until(read, (v) => v.includes('tetto più alto'));
    await button(ada, /^Fai decollare/).waitFor();
    await leo.page.getByTestId('nest-pigeon').waitFor();
  });

  // --- Sealed letters ---------------------------------------------------------------------------------------------------
  let secretId = 0;
  await step('sealed letters: request with the warnings, accept in the other browser', async () => {
    await ada.open(`/secret/new?username=${pair.leo.username}`);
    await ada.page.getByTestId('secret-facts').waitFor();
    await shot(ada, 'e2e-secret-new');
    await button(ada, /^Invia la richiesta/).click();
    await ada.page.waitForURL(/\/secret\/\d+$/);
    secretId = Number(ada.page.url().split('/').pop());
    await leo.open('/secret');
    await leo.page.getByTestId('secret-row-incoming').click();
    await shot(leo, 'e2e-secret-incoming');
    await button(leo, 'Accetta', true).click();
    await Promise.all([ada, leo].map((p) => p.page.getByTestId('secret-input').waitFor()));
    await ada.page.getByTestId('secret-facts').waitFor();
    await ada.page.getByTestId('secret-unverified').waitFor();
    await shot(ada, 'e2e-secret-first');
  });
  const SECRET = 'la chiave è sotto il terzo vaso';
  await step('letters both ways; the server stores no readable word', async () => {
    await ada.page.getByTestId('secret-input').fill(SECRET);
    await ada.page.getByTestId('secret-send').click();
    await leo.page.getByText(SECRET).waitFor();
    await leo.page.getByTestId('secret-input').fill('Ricevuto. Brucio questa lettera e ne scrivo un’altra.');
    await leo.page.getByTestId('secret-send').click();
    await ada.page.getByTestId('letter-theirs-received').waitFor();
    await ada.page.getByTestId('letter-mine-sent').waitFor();
    const dump = sql(`SELECT COALESCE(string_agg(e::text, ' '), '') FROM secret_envelopes e`);
    assert.ok(!dump.includes('vaso'));
    const stored = await ada.page.evaluate(() => JSON.stringify({ ...localStorage, ...sessionStorage }));
    assert.ok(!stored.includes('vaso'), 'no plaintext in browser storage');
  });
  await step('safety number: the same on both sides, then verified, then a new name is announced', async () => {
    const digits = [];
    for (const person of [ada, leo]) {
      await button(person, /Numero di sicurezza/).first().click();
      digits.push((await person.page.getByTestId('safety-number').innerText()).replace(/\D/g, ''));
    }
    assert.equal(digits[0].length, 60);
    assert.equal(digits[0], digits[1]);
    await shot(ada, 'e2e-secret-number');
    await button(ada, 'Sono identiche', true).click();
    await ada.page.getByText('Verificata', { exact: true }).waitFor();
    await leo.page.keyboard.press('Escape');
    await shot(ada, 'e2e-secret-thread');
    await shot(leo, 'e2e-secret-wide');
    await api(pair.leo.token, 'PATCH', '/api/me', { displayName: 'Leone' });
    await ada.page.reload();
    await ada.page.getByTestId('secret-renamed').waitFor();
    await ada.page.getByText('Verificata come Leo, ora si chiama Leone').first().waitFor();
    await ada.page.getByText(SECRET).waitFor();
    await shot(ada, 'e2e-secret-renamed');
  });
  await step('a draft is not kept, and the list never shows a word', async () => {
    await ada.page.getByTestId('secret-input').fill('bozza da dimenticare');
    await ada.open('/secret');
    await ada.page.getByTestId('secret-row-open').waitFor();
    assert.equal(await ada.page.getByText('vaso').count(), 0);
    await shot(ada, 'e2e-secret-list');
    await ada.page.getByTestId('secret-row-open').click();
    await ada.page.getByTestId('secret-input').waitFor();
    assert.equal(await ada.page.getByTestId('secret-input').inputValue(), '');
  });
  await step('sealed letters: back opens the normal chat with that person, then the chat list', async () => {
    if (!/\/secret\/\d+$/.test(ada.page.url())) await ada.open(`/secret/${secretId}`);
    await ada.page.getByTestId('secret-input').waitFor();
    await button(ada, 'Indietro', true).last().click();
    await ada.page.waitForURL(new RegExp(`/chat/${chatId}$`));
    await ada.page.goBack();
    await ada.page.waitForURL(/\/home$/);
    await ada.open(`/secret/${secretId}`);
    await ada.page.getByTestId('secret-input').waitFor();
  });
  await step('another device of the same person cannot read it', async () => {
    const session = await api(null, 'POST', '/api/auth/login', { username: pair.ada.username, password: 'supersecret1' });
    const other = await signIn(browser, { session });
    await other.open(`/secret/${secretId}`);
    await other.page.getByText('È su un altro dispositivo').waitFor();
    assert.equal(await other.page.getByText('vaso').count(), 0);
    await shot(other, 'e2e-secret-elsewhere');
    assert.deepEqual(other.errors, []);
    await other.context.close();
  });
  await step('close with confirmation: gone on both sides', async () => {
    await button(ada, 'Chiudi la corrispondenza').click();
    await button(ada, 'Distruggi le lettere', true).click();
    await leo.page.getByText('Corrispondenza chiusa').waitFor();
    assert.equal(await leo.page.getByText('vaso').count(), 0);
    await shot(leo, 'e2e-secret-closed');
  });
  await step('no errors, and nothing blocked by the security policy', async () => {
    const all = [...ada.errors, ...leo.errors];
    assert.deepEqual(all, []);
  });
} finally {
  await browser.close();
  server.close();
}
const failed = results.filter((ok) => !ok).length;
console.log(`${results.length - failed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
