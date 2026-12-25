// Chat screens in real browsers, against a real server. From apps/mobile:
//   EXPO_PUBLIC_API_URL=http://localhost:4111 npx expo export --platform web --output-dir <web>
//   (server on 4111, database `chatui`, CORS_ORIGINS=http://localhost:4121)
//   node e2e/chat.mjs <web> [folder for pictures] [messages|actions|group|gestures|offline|long|looks|back|paths|details|small|forward|broken ...]
import path from 'node:path';
import { adopt, api, check, createPair, launch, makeFiles, serveWeb, signIn, sql, summary, WEB } from './chat-helpers.mjs';

const [, , web, out = path.join(web ?? '.', '..', 'shots'), ...only] = process.argv;
if (!web) throw new Error('usage: node e2e/chat.mjs <exported web folder> [pictures folder] [parts]');
const wants = (part) => only.length === 0 || only.includes(part);

const server = await serveWeb(path.resolve(web));
const browser = await launch();
const files = await makeFiles(browser, path.join(out, 'files'));
const id = (name) => `[data-testid="${name}"]`;
const INPUT = id('composer-input');

/** A person in a browser, with the few gestures the tests need. */
async function join(person, chatId, options = {}) {
  const view = await signIn(browser, person, options);
  const { page } = view;
  page.setDefaultTimeout(9000);
  const label = (text) => page.getByLabel(text, { exact: true });
  const me = {
    ...view, person, touch: (options.width ?? 390) < 700,
    go: async (route) => { await view.open(route); },
    chat: async (idOfChat = chatId) => { await view.open(`/chat/${idOfChat}`); await page.waitForSelector(INPUT); },
    say: async (text) => { await page.fill(INPUT, text); if (me.touch) await label('Invia').click(); else await page.press(INPUT, 'Enter'); },
    sees: (text, timeout = 9000) => page.getByText(text).last().waitFor({ timeout }).then(() => true, () => false),
    has: (selector, timeout = 9000) => page.locator(selector).last().waitFor({ timeout }).then(() => true, () => false),
    attach: async (item) => { await page.click(id('attach')); await page.getByRole('menuitem', { name: item, exact: true }).click(); },
    pick: async (item, list) => { const chooser = page.waitForEvent('filechooser'); await me.attach(item); await (await chooser).setFiles(list); },
    menuOn: async (text, row = '[data-row]') => {
      await page.waitForTimeout(400); // the sheet before this one is still closing
      const target = page.locator(row).getByText(text).last();
      if (me.touch) { const box = await target.boundingBox(); await page.mouse.move(box.x + 8, box.y + 8); await page.mouse.down(); await page.waitForTimeout(450); await page.mouse.up(); } else await target.click({ button: 'right' });
    },
    choose: (item) => page.getByRole('menuitem', { name: item, exact: true }).click(),
    shot: (name) => page.screenshot({ path: path.join(out, `${name}.png`) }),
    end: () => page.evaluate(() => { const el = document.querySelector('[data-testid="message-list"]'); return el.scrollHeight - el.scrollTop - el.clientHeight; }),
  };
  return me;
}

async function part(name, run) {
  if (!wants(name)) return;
  console.log(`\n${name}`);
  const people = [];
  const enter = async (...args) => { const who = await join(...args); people.push(who); return who; };
  try {
    await run(enter);
  } catch (error) {
    check(`${name} runs to the end`, false, error.stack.split('\n').slice(0, 6).join('\n'));
    for (const [i, who] of people.entries()) await who.shot(`failed-${name}-${i}`).catch(() => undefined);
  }
  const noise = /ERR_INTERNET_DISCONNECTED|WebSocket|Failed to load resource/;
  for (const who of people) {
    const errors = who.errors.filter((e) => !noise.test(e));
    check(`no errors on ${who.person.displayName}'s page`, errors.length === 0, errors.slice(0, 3).join(' | '));
    await who.context.close();
  }
}

// --- Every kind of message, from one person to the other --------------------------------------------------
await part('messages', async (enter) => {
  const pair = await createPair();
  await adopt(pair, null, 4);
  const { chatId } = pair;
  const ada = await enter(pair.ada, chatId);
  const leo = await enter(pair.leo, chatId, { width: 1280, height: 900 });
  await ada.chat();
  await leo.chat();

  await ada.say('Sabato giro ai *Navigli*? https://example.org/mappa');
  check('text arrives', await leo.sees('Navigli'));
  check('read feathers', await ada.has(id('delivery-read')));
  await leo.say('Volentieri! _Porto io il mais_');
  await leo.say('🌽🌽🌽');
  check('emoji alone are large', await ada.sees('🌽🌽🌽') && await ada.page.getByText('🌽🌽🌽').last().evaluate((e) => parseFloat(getComputedStyle(e).fontSize)) >= 36);

  await ada.pick('Foto e video', [files['foto-1.jpg']]);
  await ada.page.getByLabel('Aggiungi una didascalia…').fill('Guarda che tramonto');
  await ada.page.locator(id('attachment-preview')).getByRole('button', { name: 'Invia' }).click();
  check('photo with a caption arrives', await leo.sees('Guarda che tramonto') && await leo.has(id('photo')));
  const [photo] = sql(`SELECT width || 'x' || height || ' ' || size_bytes || ' ' || (thumb_key IS NOT NULL) FROM media WHERE kind = 'image' ORDER BY id DESC LIMIT 1`).split('\n');
  check('photo is made smaller, with a preview', /^2048x1344 .* true$/.test(photo), photo);

  await leo.pick('Foto e video', [files['foto-1.jpg'], files['foto-2.jpg'], files['foto-3.jpg']]);
  await leo.page.locator(id('attachment-preview')).getByRole('button', { name: 'Invia' }).click();
  await ada.page.waitForFunction(() => document.querySelectorAll('[data-testid="photo"]').length >= 4, null, { timeout: 15000 });
  check('three photos make one album', await ada.page.locator(id('row-theirs')).last().locator(id('photo')).count() === 3);

  await ada.pick('Foto e video', [files['clip.webm']]);
  await ada.page.locator(id('attachment-preview')).getByRole('button', { name: 'Invia' }).click();
  await leo.page.waitForFunction(() => document.querySelectorAll('[data-testid="photo"]').length >= 5, null, { timeout: 15000 });
  await leo.page.locator(id('photo')).last().click();
  await leo.page.waitForSelector(`${id('viewer')} video`);
  await leo.page.waitForTimeout(700);
  check('video plays', await leo.page.locator(`${id('viewer')} video`).evaluate((v) => v.currentTime > 0 && v.videoWidth > 0));
  await leo.page.keyboard.press('ArrowLeft');
  await leo.page.waitForTimeout(400);
  await leo.shot('viewer');
  check('arrows move to the photo before', await leo.page.locator(`${id('viewer')} video`).count() === 0);
  await leo.page.mouse.move(500, 400);
  await leo.page.mouse.wheel(0, -400);
  await leo.page.waitForTimeout(200);
  check('the wheel zooms', (await leo.page.locator(`${id('viewer')} > div`).first().evaluate((e) => new DOMMatrix(getComputedStyle(e).transform).a)) > 1.5);
  const download = leo.page.waitForEvent('download');
  await leo.page.getByLabel('Scarica o condividi').click();
  check('photo downloads', /\.jpg$/.test((await download).suggestedFilename()));
  await leo.page.keyboard.press('Escape');

  await leo.pick('File', [files['lista.txt']]);
  await leo.page.locator(id('attachment-preview')).getByRole('button', { name: 'Invia' }).click();
  check('file arrives', await ada.sees('lista della spesa.txt'));

  await leo.page.click(id('mic'));
  await leo.page.waitForTimeout(1700);
  await leo.page.getByLabel('Invia vocale').click();
  check('voice message arrives', await ada.page.getByLabel('Riproduci vocale').last().waitFor().then(() => true, () => false));
  await ada.page.getByLabel('Riproduci vocale').last().click();
  check('voice message plays', await ada.page.getByLabel('Metti in pausa').waitFor({ timeout: 4000 }).then(() => true, () => false));

  await ada.page.click(id('open-panel'));
  await ada.page.getByText('Sticker', { exact: true }).click();
  await ada.page.waitForTimeout(300);
  await ada.shot('stickers-phone');
  await ada.page.click(id('sticker-dance'));
  check('sticker arrives', await leo.has(id('sticker')));
  await ada.page.getByText('Emoji', { exact: true }).click();
  await ada.page.getByLabel('Cerca un’emoji').fill('pizza');
  await ada.page.click(id('emoji-🍕'));
  check('emoji goes into the text', await ada.page.inputValue(INPUT) === '🍕');
  await ada.page.fill(INPUT, '');
  await ada.page.click(id('open-panel'));

  await leo.attach('Sondaggio');
  await leo.page.getByLabel('Domanda').fill('Dove si mangia?');
  await leo.page.getByLabel('Risposta 1').fill('Panzerotti');
  await leo.page.getByLabel('Risposta 2').fill('Briciole in piazza');
  await leo.shot('poll-new');
  await leo.page.getByRole('button', { name: 'Crea sondaggio' }).click();
  check('poll arrives', await ada.sees('Dove si mangia?'));
  await ada.page.getByText('Briciole in piazza').last().click();
  check('vote is counted for both', await leo.sees('1 persona ha votato'));

  await ada.attach('Cartolina');
  await ada.page.getByTestId('postcard-field').fill('Qui tutto bene. Il mais è ottimo.');
  await ada.shot('postcard-new');
  await ada.page.getByRole('button', { name: /^Fai decollare/ }).click();
  check('postcard is in flight', await leo.has(id('postcard-left')));
  check('its text is still a secret', !(await leo.page.content()).includes('Il mais è ottimo'));
  check('its author can read it', await ada.sees('Il mais è ottimo'));
  await leo.page.waitForTimeout(2600);
  await leo.shot('postcard-flying');
  check('ordinary messages go on meanwhile', await (async () => { await leo.say('Intanto si chiacchiera'); return ada.sees('Intanto si chiacchiera'); })());
  sql(`UPDATE postcards SET arrives_at = NOW() - INTERVAL '1 second' WHERE landed_at IS NULL`);
  check('postcard lands', await leo.has(id('postcard-open'), 45000));
  await leo.shot('postcard-landed');
  await leo.page.click(id('postcard-open'));
  await leo.page.waitForTimeout(900);
  check('and can be turned over', await leo.sees('Il mais è ottimo'));
  await leo.shot('postcard-open');
  await ada.shot('messages-phone');
  check('gallery shows the photos', await (async () => { await ada.go(`/chat/${chatId}/media`); return ada.has(id('gallery-item')); })());
  await ada.shot('media-phone');
  await ada.go(`/chat/${chatId}/info`);
  await ada.sees('Segnala Leo');
  await ada.page.waitForTimeout(600);
  await ada.shot('info-phone');
});

// --- What you can do with a message -----------------------------------------------------------------------------
await part('actions', async (enter) => {
  const pair = await createPair();
  const { chatId } = pair;
  const ada = await enter(pair.ada, chatId);
  const leo = await enter(pair.leo, chatId, { width: 1280, height: 900 });
  await ada.chat();
  await leo.chat();
  await leo.say('Portate voi le briciole');
  await ada.sees('Portate voi le briciole');

  await ada.menuOn('Portate voi le briciole');
  await ada.page.waitForSelector(id('reaction-bar'));
  await ada.page.waitForTimeout(350);
  await ada.shot('menu-phone');
  await ada.page.getByLabel('Reagisci con ❤️').click();
  check('reaction arrives', await leo.has(id('reaction')));

  await ada.menuOn('Portate voi le briciole');
  await ada.choose('Rispondi');
  await ada.page.waitForTimeout(400);
  await ada.say('Ci penso io');
  check('reply quotes the message', await leo.has(id('quote')));

  const box = await ada.page.getByText('Ci penso io').last().boundingBox();
  const cdp = await ada.context.newCDPSession(ada.page);
  const touch = (type, x) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y: box.y + 8 }] });
  await touch('touchStart', box.x + 10);
  for (let i = 1; i <= 10; i += 1) await touch('touchMove', box.x + 10 + i * 9);
  await touch('touchEnd', 0);
  check('swipe to the right answers', await ada.has(id('replying'), 3000));
  await ada.page.getByLabel('Annulla').last().click();

  await leo.page.locator(id('row-mine')).getByText('Portate voi le briciole').hover();
  check('hover shows the buttons', await leo.has(id('hover-tools'), 2000));
  await leo.shot('hover-computer');
  await leo.menuOn('Portate voi le briciole', id('row-mine'));
  await leo.page.waitForTimeout(300);
  await leo.shot('menu-computer');
  await leo.choose('Modifica');
  await leo.page.waitForFunction((s) => document.querySelector(s).value !== '', INPUT);
  await leo.say('Portate voi le briciole, per favore');
  check('edit arrives', await ada.sees('per favore') && await ada.sees('modificato'));
  await leo.page.focus(INPUT);
  await leo.page.keyboard.press('ArrowUp');
  check('arrow up edits the last message', await leo.has(id('editing'), 3000));
  await leo.page.keyboard.press('Escape');

  await leo.menuOn('per favore', id('row-mine'));
  await leo.choose('Fissa in alto');
  check('pinned bar shows for both', await ada.has(id('pinned')));
  await leo.menuOn('Ci penso io');
  await leo.choose('Copia');
  await leo.menuOn('Ci penso io');
  await leo.choose('Salva messaggio');
  check('message is saved', await leo.sees('Salvato nei messaggi salvati.'));

  await leo.say('Da buttare');
  await ada.sees('Da buttare');
  await leo.menuOn('Da buttare');
  await leo.choose('Elimina');
  await leo.page.getByRole('button', { name: 'Elimina', exact: true }).click();
  check('deletion arrives', await ada.sees('Messaggio eliminato'));

  await leo.page.evaluate(async () => {
    const c = new OffscreenCanvas(300, 200); const g = c.getContext('2d'); g.fillStyle = '#ff9db8'; g.fillRect(0, 0, 300, 200);
    const data = new DataTransfer(); data.items.add(new File([await c.convertToBlob({ type: 'image/png' })], 'incollata.png', { type: 'image/png' }));
    window.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
  });
  check('pasted picture opens the preview', await leo.has(id('attachment-preview'), 3000));
  await leo.page.getByLabel('Annulla').last().click();

  await leo.page.fill(INPUT, 'bozza a metà');
  await leo.page.waitForTimeout(900);
  await leo.chat();
  check('draft survives a reload', await leo.page.inputValue(INPUT) === 'bozza a metà');
  await leo.page.fill(INPUT, '');

  await leo.page.click(id('chat-menu'));
  await leo.page.waitForTimeout(250);
  await leo.shot('chat-menu-computer');
  await leo.choose('Messaggi effimeri');
  await leo.choose('1 ora');
  check('disappearing messages turn on', await leo.sees('Messaggi effimeri: 1 ora.'));

  await leo.page.click(id('chat-menu'));
  await leo.choose('Blocca Ada');
  await leo.page.getByRole('button', { name: 'Blocca', exact: true }).click();
  check('blocking replaces the composer', await leo.has(id('gate')) && await ada.has(id('gate')));
  await leo.page.getByRole('button', { name: 'Sblocca Ada' }).click();
  check('unblocking brings it back', await leo.has(INPUT));
});

// --- Adoption, then a group ------------------------------------------------------------------------------------------
await part('group', async (enter) => {
  const pair = await createPair();
  const { chatId } = pair;
  const ada = await enter(pair.ada, chatId);
  const leo = await enter(pair.leo, chatId, { width: 1280, height: 900 });
  await ada.chat();
  await leo.chat();
  await ada.page.getByRole('button', { name: 'Scegli', exact: true }).click();
  await ada.page.waitForTimeout(900);
  await ada.shot('dovecote-phone');
  await ada.page.getByRole('button', { name: /^Porta .+ nel nido$/ }).first().click();
  check('adoption request reaches the other', await leo.has(id('pigeon-request')));
  await leo.shot('adoption-computer');
  await leo.page.getByRole('button', { name: 'Accetta', exact: true }).click();
  check('both meet the pigeon', await leo.has(id('reveal')) && await ada.has(id('reveal')));
  await ada.page.waitForTimeout(700);
  await ada.shot('reveal-phone');
  for (const who of [ada, leo]) { await who.page.locator(id('reveal')).waitFor(); await who.page.keyboard.press('Escape'); }
  check('strip shows the pigeon', await ada.has(id('pigeon-strip')));
  await leo.page.waitForTimeout(500);
  await leo.page.getByLabel(/^Accarezza/).click();
  check('petting works', await leo.sees('si gode la carezza'));

  const bea = (await createPair()).leo;
  sql(`UPDATE users SET created_at = NOW() - INTERVAL '30 days'`);
  const first = await api(pair.ada.token, 'POST', '/api/chats/request', { username: bea.username, content: 'Ciao Bea' });
  await api(bea.token, 'POST', `/api/chats/${first.chatId}/accept`);
  await api(bea.token, 'PATCH', '/api/me', { displayName: 'Bea' });
  bea.displayName = 'Bea';
  const group = (await api(pair.ada.token, 'POST', '/api/chats/group', { title: 'Piccioni di Porta Romana', usernames: [pair.leo.username, bea.username] })).chatId;
  const third = await enter(bea, group);
  await third.chat(group);
  await ada.chat(group);
  await leo.chat(group);
  await ada.say('Chi viene domenica?');
  await third.say('Io! Con i pattini');
  await third.say('e il mais');
  check('names are shown in a group', await leo.sees('Bea'));
  await leo.page.focus(INPUT);
  await leo.page.keyboard.type('Bravissima @be');
  check('mentions are suggested', await leo.has(id('mentions'), 3000));
  await leo.shot('mention-computer');
  await leo.page.keyboard.press('Enter');
  await leo.page.waitForTimeout(150);
  check('mention is filled in', (await leo.page.inputValue(INPUT)).includes(`@${bea.username} `), await leo.page.inputValue(INPUT));
  await leo.page.keyboard.press('Enter');
  check('mention arrives', await third.sees('Bravissima'));
  check('mention is stored', sql(`SELECT array_length(mentions, 1) FROM messages WHERE chat_id = ${group} ORDER BY id DESC LIMIT 1`) === '1');
  await ada.page.waitForTimeout(700);
  await ada.menuOn('Chi viene domenica?');
  await ada.choose('Info messaggio');
  check('message info says who has read it', await ada.sees('Letto da') && await ada.page.getByRole('dialog').getByText('Bea').count() > 0);
  await ada.page.waitForTimeout(350);
  await ada.shot('info-message-phone');
  await ada.page.keyboard.press('Escape');
  await leo.shot('group-computer');
  await ada.page.waitForTimeout(400);
  await ada.menuOn('Chi viene domenica?');
  await ada.choose('Inoltra');
  await ada.page.getByRole('dialog').getByText('Leo').last().click();
  await ada.page.getByRole('dialog').getByText('Bea').last().click();
  await ada.page.getByRole('button', { name: 'Inoltra a 2 chat' }).click();
  check('forwarding to two chats at once', await ada.sees('Inoltrato a 2 chat.'));
  await third.page.waitForTimeout(6000); // the banner for the forwarded copy has gone
  await third.shot('group-phone');
  await third.menuOn('Bravissima');
  await third.choose('Segnala messaggio');
  await third.page.getByRole('button', { name: 'Invia segnalazione' }).click();
  check('a group message can be reported', await third.sees('Segnalazione inviata: grazie, la controlliamo.'));
  await third.page.click(id('chat-menu'));
  await third.page.waitForTimeout(300);
  check('members cannot change disappearing messages', await third.page.getByRole('menuitem', { name: 'Messaggi effimeri' }).count() === 0);
});

// --- Gestures and corners ---------------------------------------------------------------------------------------------------
await part('gestures', async (enter) => {
  const pair = await createPair();
  const { chatId } = pair;
  await adopt(pair, null, 3);
  const post = (content) => api(pair.leo.token, 'POST', `/api/chats/${chatId}/messages`, { content });
  const ada = await enter(pair.ada, chatId);
  const { page } = ada;
  await ada.chat();
  await page.waitForTimeout(500);
  const mic = await page.locator(id('mic')).boundingBox();
  const [x, y] = [mic.x + 20, mic.y + 20];
  const count = () => Number(sql(`SELECT count(*) FROM messages WHERE chat_id = ${chatId} AND media_id IS NOT NULL`));
  await page.mouse.move(x, y); await page.mouse.down();
  await page.waitForTimeout(1700);
  await ada.shot('voice-held-phone');
  await page.mouse.up();
  check('hold and let go sends a voice message', await page.getByLabel('Riproduci vocale').waitFor().then(() => true, () => false));
  await page.waitForTimeout(500);
  const sent = count();
  await page.mouse.move(x, y); await page.mouse.down();
  await page.waitForTimeout(1300);
  await page.mouse.move(x - 60, y); await page.mouse.move(x - 130, y);
  await page.mouse.up();
  await page.waitForTimeout(900);
  check('sliding left throws it away', count() === sent && await ada.has(INPUT, 1000));
  await page.mouse.move(x, y); await page.mouse.down();
  await page.waitForTimeout(1000);
  await page.mouse.move(x, y - 40); await page.mouse.move(x, y - 90);
  await page.mouse.up();
  await page.waitForTimeout(500);
  check('sliding up keeps recording without the finger', await page.getByLabel('Invia vocale').count() === 1);
  await ada.shot('voice-locked-phone');
  await page.getByLabel('Annulla').last().click();

  await api(pair.leo.token, 'PATCH', '/api/me', { locale: 'en' });
  pair.leo.session.user.locale = 'en';
  const leo = await enter(pair.leo, chatId, { width: 1280, height: 900, locale: 'en' });
  await leo.page.waitForTimeout(100);
  await leo.chat();
  await leo.page.focus(INPUT);
  await leo.page.keyboard.type('I am typing');
  check('typing is shown', await ada.has(id('typing'), 4000));
  await ada.shot('typing-phone');
  await leo.page.fill(INPUT, '');

  await page.locator(id('row-mine')).last().waitFor();
  await ada.say('Vola!');
  await page.waitForTimeout(330);
  await ada.shot('flourish-phone');
  await leo.page.evaluate(async () => {
    const data = new DataTransfer(); data.items.add(new File(['miglio'], 'miglio.txt', { type: 'text/plain' }));
    window.dispatchEvent(new DragEvent('dragenter', { dataTransfer: data, bubbles: true }));
    window.dispatchEvent(new DragEvent('drop', { dataTransfer: data, bubbles: true, cancelable: true }));
  });
  check('a dropped file opens the preview', await leo.has(id('attachment-preview'), 3000));
  await leo.page.waitForTimeout(400);
  await leo.shot('drop-computer');
  await leo.page.getByLabel('Cancel').last().click();
  await leo.page.click(id('open-panel'));
  await leo.page.waitForTimeout(400);
  await leo.shot('emoji-computer-en');
  await leo.page.keyboard.press('Escape');

  // Away while forty messages arrive: the chat opens at the first of them.
  await ada.go('/home');
  await page.waitForTimeout(700);
  sql(`INSERT INTO messages (chat_id, user_id, author_kind, content) SELECT ${chatId}, id, 'user', 'Arretrato ' || i FROM users, generate_series(1, 40) i WHERE username = '${pair.leo.username}'`);
  await post('Ultimo arretrato');
  await ada.chat();
  await page.waitForTimeout(900);
  const line = await page.locator(id('unread-line')).boundingBox();
  check('opens at the first unread message', Boolean(line) && line.y > 60 && line.y < 700, JSON.stringify(line));
  await ada.shot('unread-phone');

  // Going from chat to chat in the wide layout must not pile up conversations.
  const other = (await createPair()).leo;
  sql(`UPDATE users SET created_at = NOW() - INTERVAL '30 days'`);
  const more = await api(pair.leo.token, 'POST', '/api/chats/request', { username: other.username, content: 'Ciao!' });
  await api(other.token, 'POST', `/api/chats/${more.chatId}/accept`);
  for (let i = 0; i < 3; i += 1) {
    for (const chat of [more.chatId, chatId]) {
      await leo.page.locator(`a[href="/chat/${chat}"], [data-testid="chat-row-${chat}"]`).first().click({ timeout: 2500 }).catch(() => leo.page.getByText(chat === chatId ? 'Ada' : other.displayName, { exact: true }).first().click());
      await leo.page.waitForTimeout(350);
    }
  }
  await leo.page.getByText(other.displayName, { exact: true }).first().click();
  await api(pair.ada.token, 'POST', `/api/chats/${chatId}/messages`, { content: 'Ehi, di qua' });
  const banner = leo.page.getByRole('button', { name: 'Ada: Ehi, di qua' });
  check('a message in another chat shows a banner', await banner.waitFor({ timeout: 4000 }).then(() => true, () => false));
  await leo.page.getByText('Ada', { exact: true }).nth(1).click();
  await leo.page.waitForSelector(id('pigeon-strip'));
  await leo.page.waitForTimeout(300);
  check('which goes away when that chat opens', await banner.count() === 0);
  await api(pair.ada.token, 'POST', `/api/chats/${chatId}/messages`, { content: 'Eccoti' });
  await leo.sees('Eccoti');
  await leo.page.waitForTimeout(400);
  check('no banner for the open chat', await leo.page.getByRole('button', { name: 'Ada: Eccoti' }).count() === 0);

  // The flying pigeon: in the upper half, never in the way of a tap, always back home.
  await leo.page.getByLabel('Let the pigeon fly').click();
  let low = 0; let blocked = 0; let flew = false; let home = false;
  for (let i = 0; i < 150 && !(flew && home); i += 1) {
    await leo.page.waitForTimeout(200);
    const bird = await leo.page.evaluate(() => {
      const layer = [...document.querySelectorAll('div')].find((d) => d.style.zIndex === '8' || getComputedStyle(d).zIndex === '8' && getComputedStyle(d).pointerEvents === 'none');
      const el = layer?.firstElementChild; if (!el) return null;
      const b = el.getBoundingClientRect(); const list = document.querySelector('[data-testid="message-list"]').getBoundingClientRect();
      const top = document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2);
      return { y: b.y + b.height / 2 - list.top, half: list.height / 2, blocks: Boolean(top && layer.contains(top)) };
    });
    if (!bird) continue;
    if (bird.y > 40) flew = true; else home = flew && bird.y < 0;
    low = Math.max(low, bird.y - bird.half); blocked += bird.blocks ? 1 : 0;
  }
  check('the pigeon flies, stays high and lets taps through', flew && low < 25 && blocked === 0, JSON.stringify({ flew, low, blocked }));
  check('and goes back home', home);

  const lists = await leo.page.locator(id('message-list')).count();
  check('one conversation is mounted', lists === 1, String(lists));
});

// --- No network -----------------------------------------------------------------------------------------------------------
await part('offline', async (enter) => {
  const pair = await createPair();
  const ada = await enter(pair.ada, pair.chatId);
  const leo = await enter(pair.leo, pair.chatId, { width: 1280, height: 900 });
  await api(pair.leo.token, 'POST', `/api/chats/${pair.chatId}/messages`, { poll: { question: 'Pizza?', options: ['Bianca', 'Rossa'], multiple: false } });
  await ada.chat();
  await leo.chat();
  await ada.say('Da correggere');
  check('a message to correct later', await leo.sees('Da correggere'));
  await ada.sees('Rossa');
  await ada.context.setOffline(true);
  await ada.page.getByRole('radio', { name: 'Rossa' }).click();
  check('a vote that did not arrive is taken back', await ada.sees(/Nessuna connessione/) && await ada.page.getByRole('radio', { name: /^Rossa/ }).getAttribute('aria-checked') === 'false');
  await ada.menuOn('Da correggere', id('row-mine'));
  await ada.choose('Modifica');
  await ada.page.waitForFunction((s) => document.querySelector(s).value !== '', INPUT);
  await ada.page.fill(INPUT, 'Corretto con pazienza');
  await ada.page.getByLabel('Salva', { exact: true }).click();
  await ada.sees(/Nessuna connessione/);
  check('a correction that did not arrive is still in the field', await ada.page.waitForFunction((s) => document.querySelector(s).value === 'Corretto con pazienza', INPUT).then(() => true, () => false) && await ada.has(id('editing')));
  await ada.page.getByLabel('Annulla', { exact: true }).last().click();
  await ada.say('Scritto in galleria');
  await ada.say('anche questo');
  check('waits with an egg', await ada.has(id('delivery-sending')));
  await ada.shot('offline-phone');
  await ada.page.waitForTimeout(1500);
  check('nobody has it yet', await leo.page.getByText('Scritto in galleria').count() === 0);
  await ada.context.setOffline(false);
  check('leaves by itself, in order', await leo.sees('anche questo', 25000) && await leo.page.locator(id('row-theirs')).last().innerText().then((x) => x.includes('anche questo')));
  check('once', await leo.page.getByText('Scritto in galleria', { exact: false }).count() >= 1 && sql(`SELECT count(*) FROM messages WHERE chat_id = ${pair.chatId} AND content = 'Scritto in galleria'`) === '1');
  await ada.context.route('**/api/chats/*/messages', (route) => (route.request().method() === 'POST' ? route.fulfill({ status: 400, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: '{"error":{"code":"chat.message_invalid","message":"no"}}' }) : route.continue()));
  await ada.say('rifiutato');
  check('a refused message offers to retry', await ada.has(id('retry')));
  await ada.shot('failed-phone');
  await ada.context.unroute('**/api/chats/*/messages');
  await ada.page.click(id('retry'));
  check('and retrying sends it', await leo.sees('rifiutato'));
});

// --- A postcard older than the messages on screen, on a small phone ------------------------------------------------
await part('away', async (enter) => {
  const pair = await createPair();
  const { chatId } = pair;
  await adopt(pair, null, 4);
  await api(pair.ada.token, 'POST', `/api/chats/${chatId}/messages`, { content: 'Torno presto', postcard: { design: 'skyline', flightSeconds: 28800 } });
  sql(`INSERT INTO messages (chat_id, user_id, author_kind, content) SELECT ${chatId}, (SELECT id FROM users WHERE username = '${pair.leo.username}'), 'user', 'riga ' || i FROM generate_series(1, 120) i`);
  const leo = await enter(pair.leo, chatId, { width: 360, height: 740 });
  await leo.chat();
  check('the chat says that the pigeon is out', await leo.sees(/In volo con una cartolina/));
  await leo.shot('away-phone');
  sql(`UPDATE postcards SET arrives_at = NOW() - INTERVAL '1 second' WHERE landed_at IS NULL`);
  check('and that it is back', await leo.page.getByText(/In volo con una cartolina/).last().waitFor({ state: 'detached', timeout: 45000 }).then(() => true, () => false));

  await leo.go('/settings/data');
  await leo.page.getByRole('button', { name: /^Elimina account/ }).last().click();
  await leo.page.getByRole('button', { name: 'Continua' }).last().click();
  const last = leo.page.getByRole('button', { name: 'Elimina definitivamente' });
  await last.waitFor();
  await leo.page.waitForTimeout(500);
  await leo.shot('dialog-phone');
  check('long words stay inside their button', await last.evaluate((e) => {
    const box = e.getBoundingClientRect();
    const range = document.createRange();
    range.selectNodeContents(e);
    const words = range.getBoundingClientRect();
    return words.left >= box.left && words.right <= box.right;
  }));
});

// --- 3000 messages --------------------------------------------------------------------------------------------------------------
await part('long', async (enter) => {
  const pair = await createPair();
  const { chatId } = pair;
  await adopt(pair, null, 2);
  sql(`INSERT INTO messages (chat_id, user_id, author_kind, content, created_at)
       SELECT ${chatId}, CASE WHEN (i / 3) % 2 = 0 THEN (SELECT id FROM users WHERE username = '${pair.ada.username}') ELSE (SELECT id FROM users WHERE username = '${pair.leo.username}') END, 'user',
         'Messaggio ' || i || repeat(' coo', i % 23), NOW() - (3001 - i) * INTERVAL '7 minutes' FROM generate_series(1, 3000) i`);
  const rows = sql(`SELECT min(id) FILTER (WHERE content LIKE 'Messaggio 2000%') || ',' || min(id) FILTER (WHERE content LIKE 'Messaggio 2950%') FROM messages WHERE chat_id = ${chatId}`).split(',').map(Number);
  sql(`UPDATE messages SET created_at = created_at - INTERVAL '40 days' WHERE chat_id = ${chatId} AND content IN ('Ciao Leo!', 'Eccomi!')`);
  const leo = await enter(pair.leo, chatId, { width: 1280, height: 900 });
  const { page } = leo;
  await leo.chat();
  await page.waitForTimeout(900);
  check('unread line is in view when the chat opens', await page.locator(id('unread-line')).count() === 0 || await page.locator(id('unread-line')).isVisible());
  await page.keyboard.press('Escape');
  if (await page.locator(id('to-bottom')).count()) await page.click(id('to-bottom'));
  await page.waitForTimeout(400);
  check('goes to the end', await leo.end() < 5, String(await leo.end()));

  // Scroll up for a while: the row under the eye must not jump when older pages arrive.
  await page.hover(id('message-list'));
  let worst = 0;
  const started = Date.now();
  for (let i = 0; i < 60; i += 1) {
    const before = await page.evaluate(() => {
      const list = document.querySelector('[data-testid="message-list"]'); const top = list.getBoundingClientRect().top;
      const row = [...list.querySelectorAll('[data-row]')].find((r) => r.getBoundingClientRect().bottom > top + 200);
      return { key: row.dataset.row, y: row.getBoundingClientRect().top, s: list.scrollTop };
    });
    await page.mouse.wheel(0, -500);
    await page.waitForTimeout(70);
    const after = await page.evaluate((key) => {
      const row = document.querySelector(`[data-row="${key}"]`); return row ? row.getBoundingClientRect().top : null;
    }, before.key);
    if (after !== null) worst = Math.max(worst, Math.abs(after - before.y - 500));
  }
  const drawn = await page.locator('[data-row]').count();
  check('scrolling back is steady', worst < 60, `worst jump ${worst}px`);
  check('few rows exist at once', drawn <= 172, String(drawn));
  console.log(`     60 wheel turns in ${Date.now() - started} ms, ${drawn} rows drawn, worst jump ${Math.round(worst)} px`);

  await api(pair.ada.token, 'POST', `/api/chats/${chatId}/messages`, { content: 'Arrivato mentre leggevi' });
  await page.waitForTimeout(600);
  check('a new message does not move the page, but is counted', await page.getByLabel('1 nuovo messaggio: vai in fondo').count() === 1);
  await leo.shot('long-computer');
  await page.click(id('to-bottom'));
  await page.waitForTimeout(500);
  check('jump to the bottom', await leo.end() < 5 && await page.getByText('Arrivato mentre leggevi').last().isVisible());

  const t0 = Date.now();
  await page.click('[aria-label="Cerca nella chat"]');
  await page.fill(id('search-input'), 'Messaggio 2000');
  await page.locator(id('search-count')).waitFor();
  await page.locator(`[data-row="m${rows[0]}"]`).waitFor({ timeout: 25000 });
  await page.waitForTimeout(300);
  check('search jumps a thousand messages back', await page.locator(`[data-row="m${rows[0]}"]`).evaluate((r) => { const b = r.getBoundingClientRect(); return b.top > 60 && b.bottom < innerHeight - 60; }));
  console.log(`     found in ${Date.now() - t0} ms`);
  await leo.shot('search-computer');
  await leo.go(`/chat/${chatId}?msg=${rows[1]}`);
  await page.locator(`[data-row="m${rows[1]}"]`).waitFor({ timeout: 15000 });
  check('a link to a message opens there', await page.locator(`[data-row="m${rows[1]}"]`).isVisible());

  // One reaction must draw one row.
  await leo.chat();
  await page.waitForTimeout(800);
  if (await page.locator(id('to-bottom')).count()) await page.click(id('to-bottom'));
  await page.waitForTimeout(500);
  const changed = await page.evaluate(async () => {
    window.__rows = new Set();
    new MutationObserver((list) => list.forEach((m) => { const r = (m.target.nodeType === 1 ? m.target : m.target.parentElement)?.closest('[data-row]'); if (r) window.__rows.add(r.dataset.row); }))
      .observe(document.querySelector('[data-testid="message-list"]'), { subtree: true, childList: true, characterData: true, attributes: true });
  }).then(async () => {
    const last = sql(`SELECT max(id) FROM messages WHERE chat_id = ${chatId} AND author_kind = 'user'`);
    await api(pair.ada.token, 'POST', `/api/messages/${last}/reactions`, { emoji: '🔥' });
    await page.waitForSelector(id('reaction'));
    return page.evaluate(() => window.__rows.size);
  });
  check('a reaction touches one row', changed === 1, String(changed));
});

// --- Pictures in both themes and sizes ----------------------------------------------------------------------------------------------
await part('looks', async (enter) => {
  const pair = await createPair();
  const { chatId } = pair;
  await adopt(pair, { color: 'azzurro', hat: 'cappello' }, 6).catch(() => adopt(pair, null, 6));
  const setup = await enter(pair.ada, chatId);
  await setup.chat();
  const post = (who, body) => api(pair[who].token, 'POST', `/api/chats/${chatId}/messages`, body).then((r) => r.message);
  const hello = await post('leo', { content: 'Piccione appena visto sul balcone. Indossava un *cappello*.' });
  await post('ada', { content: 'Era il nostro, lo riconosco dal passo', replyToId: hello.id });
  await setup.pick('Foto e video', [files['foto-1.jpg'], files['foto-2.jpg'], files['foto-3.jpg']]);
  await setup.page.locator(id('attachment-preview')).getByRole('button', { name: 'Invia' }).click();
  await setup.page.waitForTimeout(2500);
  const nice = await post('leo', { content: 'Che foto! Domenica si torna lì?' });
  await api(pair.ada.token, 'POST', `/api/messages/${nice.id}/reactions`, { emoji: '❤️' });
  await post('leo', { poll: { question: 'A che ora?', options: ['All’alba, come i piccioni', 'Dopo il caffè'], multiple: false } });
  await post('ada', { sticker: 'happy' });
  await post('ada', { content: 'Io voto caffè ☕' });
  for (const theme of ['light', 'dark']) {
    for (const [name, width, height] of [['phone', 390, 844], ['computer', 1280, 900]]) {
      const who = await enter(pair.ada, chatId, { width, height, theme });
      await who.chat();
      await who.page.waitForTimeout(1600);
      await who.shot(`chat-${name}-${theme}`);
    }
  }
});

// --- The browser's Back button ---------------------------------------------------------------------------------------------
await part('back', async (enter) => {
  const pair = await createPair();
  const { chatId } = pair;
  await adopt(pair, null, 3);
  const at = (who) => who.page.evaluate(() => window.location.pathname);
  const dialogs = (who) => who.page.getByRole('dialog').count();
  const back = async (who) => { await who.page.evaluate(() => window.history.back()); await who.page.waitForTimeout(450); };
  for (const [name, width, height] of [['phone', 390, 844], ['computer', 1280, 900]]) {
    const ada = await enter(pair.ada, chatId, { width, height });
    const { page } = ada;
    const inChat = async () => (await at(ada)) === `/chat/${chatId}` && page.locator(INPUT).isVisible();
    await ada.go('/home');
    await page.locator(id(`chat-${chatId}`)).click();
    await page.waitForSelector(INPUT);
    await page.waitForTimeout(700);

    await page.click(id('open-panel'));
    await page.waitForSelector(id('panel'));
    await page.waitForTimeout(300);
    await back(ada);
    check(`${name}: Back closes the emoji panel`, await page.locator(id('panel')).count() === 0 && await inChat(), await at(ada));

    await page.click(id('chat-menu'));
    await page.waitForTimeout(400);
    const menu = await dialogs(ada);
    await back(ada);
    check(`${name}: Back closes a menu`, menu === 1 && await dialogs(ada) === 0 && await inChat(), `${menu} ${await dialogs(ada)} ${await at(ada)}`);

    await ada.menuOn('Eccomi!');
    await page.waitForTimeout(300);
    await page.getByLabel('Tutte le reazioni').click();
    await page.waitForTimeout(600);
    const sheet = await dialogs(ada);
    await back(ada);
    check(`${name}: menu to sheet, then Back`, sheet === 1 && await dialogs(ada) === 0 && await inChat(), `${sheet} ${await dialogs(ada)} ${await at(ada)}`);

    await ada.menuOn('Ciao Leo!');
    await ada.choose('Elimina');
    await page.waitForTimeout(500);
    await back(ada);
    check(`${name}: Back closes a dialog and answers no`, await dialogs(ada) === 0 && await inChat() && await page.locator('[data-row]').getByText('Ciao Leo!').count() === 1);

    await ada.pick('Foto e video', [files['foto-1.jpg']]);
    await page.waitForSelector(id('attachment-preview'));
    await page.waitForTimeout(500);
    await back(ada);
    check(`${name}: Back closes the attachment preview`, await page.locator(id('attachment-preview')).count() === 0 && await inChat());
    await ada.pick('Foto e video', [files['foto-1.jpg']]);
    await page.locator(id('attachment-preview')).getByRole('button', { name: 'Invia' }).click();
    await page.locator(id('photo')).last().waitFor();
    await page.waitForTimeout(1500);
    await page.locator(id('photo')).last().click();
    await page.waitForSelector(id('viewer'));
    await page.waitForTimeout(400);
    await back(ada);
    check(`${name}: Back closes a photo`, await page.locator(id('viewer')).count() === 0 && await inChat());

    // Closed by hand, then a menu item that opens a screen: neither leaves a step behind.
    await page.click(id('chat-menu'));
    await page.waitForTimeout(400);
    await page.keyboard.press('Escape');
    await page.waitForTimeout(500);
    await page.click(id('chat-menu'));
    await page.getByRole('menuitem', { name: 'Info contatto', exact: true }).click();
    await page.waitForURL(`**/chat/${chatId}/info`);
    await page.waitForTimeout(700);
    await back(ada);
    check(`${name}: a menu item opens a screen, Back returns to the chat`, await inChat() && await dialogs(ada) === 0, await at(ada));
    await back(ada);
    check(`${name}: and the next Back to the list`, (await at(ada)) === '/home', await at(ada));
    await page.evaluate(() => window.history.forward());
    await page.waitForTimeout(700);
    check(`${name}: Forward opens the chat again`, await inChat(), await at(ada));
  }
});

// --- From page to page, as people do, and always the expected way back ---------------------------------------------------
await part('paths', async (enter) => {
  const pair = await createPair();
  const { chatId } = pair;
  await adopt(pair, null, 3);
  const other = await createPair();
  const second = (await api(pair.ada.token, 'POST', '/api/chats/request', { username: other.leo.username, content: 'Ciao di nuovo!' })).chatId;
  await api(other.leo.token, 'POST', `/api/chats/${second}/accept`);
  const group = (await api(pair.ada.token, 'POST', '/api/chats/group', { title: 'Gita', usernames: [pair.leo.username] })).chatId;
  const start = async (width, height) => {
    const ada = await enter(pair.ada, chatId, { width, height });
    const { page } = ada;
    const at = () => page.evaluate(() => window.location.pathname);
    const pause = (ms = 500) => page.waitForTimeout(ms);
    return {
      ada, page, at, pause,
      row: async (n) => { await page.locator(`${id(`chat-${n}`)}:visible`).first().click(); await pause(); },
      back: async () => { await page.evaluate(() => window.history.back()); await pause(); },
      arrow: async () => { await page.getByRole('button', { name: 'Indietro', exact: true }).locator('visible=true').last().click(); await pause(); },
      lands: async (what, path) => { const now = await at(); check(what, now === path, now); },
      ask: () => page.getByText('Uscire senza salvare?').locator('visible=true').count(),
    };
  };

  // Computer: the list stays next to the page.
  {
    const { ada, page, at, pause, row, back, arrow, lands, ask } = await start(1280, 900);
    await ada.go('/home');
    await row(chatId);
    await page.waitForSelector(INPUT);
    await page.click(id('open-panel'));
    await page.waitForSelector(id('panel'));
    await pause();
    await row(second);
    await page.locator(`${INPUT}:visible`).last().fill('solo per la seconda');
    await page.locator(`${INPUT}:visible`).last().press('Enter');
    await pause(1200);
    const where = sql(`SELECT chat_id FROM messages WHERE content = 'solo per la seconda' ORDER BY id DESC LIMIT 1`);
    check('emoji panel open, another chat from the list: the message goes to that one', (await at()) === `/chat/${second}` && where === String(second), `${await at()} ${where}`);
    for (const n of [chatId, group, second, chatId]) await row(n);
    await back();
    await lands('many chats, one Back: the list', '/home');

    await row(chatId);
    await page.click(id('chat-menu'));
    await page.getByRole('menuitem', { name: 'Info contatto', exact: true }).click();
    await pause();
    await row(second);
    await arrow();
    await lands('info, another chat, X: the list', '/home');

    await page.getByRole('tab', { name: 'Profilo' }).click();
    await pause();
    await page.getByText('Modifica profilo').locator('visible=true').first().click();
    await page.waitForSelector(id('bio'));
    await page.fill(id('bio'), 'non salvata');
    await pause();
    await row(chatId);
    check('unsaved profile, a chat from the list: asks first', await ask() === 1 && (await at()) === '/settings/profile', await at());
    await page.getByRole('button', { name: 'Resta', exact: true }).click();
    await pause();
    check('stay: nothing lost', await page.locator(`${id('bio')}:visible`).inputValue() === 'non salvata');
    await row(chatId);
    await page.getByRole('button', { name: 'Scarta', exact: true }).click();
    await pause(900);
    await lands('discard: the chat', `/chat/${chatId}`);
    check('and no more questions', await ask() === 0);
    await back();
    check('then Back does not return to the form', !(await at()).startsWith('/settings') && await ask() === 0, await at());

    await page.getByRole('tab', { name: 'Profilo' }).click();
    await pause();
    await page.getByText('Aspetto e lingua', { exact: true }).locator('visible=true').first().click();
    await pause();
    await page.getByRole('tab', { name: 'Chat' }).first().click();
    await pause();
    await lands('from a settings page to the chats', '/home');
    await back();
    check('Back does not walk through the settings again', !(await at()).startsWith('/settings'), await at());
  }

  // Phone.
  {
    const { ada, page, at, pause, row, back, arrow, lands } = await start(390, 844);
    for (const [from, to] of [[`/chat/${chatId}/info`, `/chat/${chatId}`], [`/nest/${chatId}`, `/chat/${chatId}`], [`/games/${chatId}`, `/chat/${chatId}`], [`/postcard/${chatId}`, `/chat/${chatId}`],
      [`/group/${group}`, `/chat/${group}`], ['/settings/appearance', '/profile'], ['/secret/new', '/secret'], [`/chat/${chatId}`, '/home']]) {
      await ada.go(from);
      await pause(700);
      await arrow();
      await lands(`opened by its address, ${from.replace(/\d+/, 'N')}: the arrow goes to where it belongs`, to);
    }
    await ada.go('/home');
    await row(chatId);
    await page.waitForSelector(INPUT);
    await pause();
    const inChat = async () => (await at()) === `/chat/${chatId}` && page.locator(`${INPUT}:visible`).count();
    await ada.menuOn('Ciao Leo!');
    await ada.choose('Rispondi');
    await page.waitForSelector(id('replying'));
    await pause();
    await back();
    check('Back cancels a reply first', await page.locator(id('replying')).count() === 0 && await inChat(), await at());
    await ada.menuOn('Ciao Leo!');
    await ada.choose('Modifica');
    await page.waitForSelector(id('editing'));
    await pause();
    await back();
    check('Back cancels an edit first', await page.locator(id('editing')).count() === 0 && await inChat(), await at());
    await page.click(id('chat-menu'));
    await page.getByRole('menuitem', { name: 'Cerca nella chat', exact: true }).click();
    await page.waitForSelector(id('search-input'));
    await pause();
    await back();
    check('Back closes the search first', await page.locator(id('search-input')).count() === 0 && await inChat(), await at());
    await page.click(id('open-panel'));
    await page.waitForSelector(id('panel'));
    await page.evaluate(() => document.activeElement?.blur());
    await page.keyboard.press('Escape');
    await pause();
    check('Escape closes the emoji panel from anywhere', await page.locator(id('panel')).count() === 0 && await inChat());
    await back();
    await lands('and then Back goes to the list', '/home');

    await row(group);
    await page.click(id('chat-menu'));
    await page.getByRole('menuitem', { name: 'Info gruppo', exact: true }).click();
    await pause();
    await api(pair.ada.token, 'DELETE', `/api/chats/${group}/members/${pair.ada.session.user.id}`);
    await pause(1500);
    await lands('a group that is gone: the list', '/home');
    await ada.go('/questa/pagina/non-esiste');
    check('a wrong address: our own page', await ada.sees('Qui non c’è niente'));
    await arrow();
    await lands('with a way out', '/home');
  }
});

// --- Long texts, message info, quotes, notes, keyboard ----------------------------------------------------------------------
await part('details', async (enter) => {
  const pair = await createPair();
  const { chatId } = pair;
  await adopt(pair, null, 3);
  const post = async (who, body) => (await api(pair[who].token, 'POST', `/api/chats/${chatId}/messages`, body)).message;
  const ada = await enter(pair.ada, chatId, { width: 1280, height: 900 });
  const { page } = ada;
  await ada.chat();

  await page.fill(INPUT, 'a'.repeat(3900));
  check('the counter appears near the limit', await page.locator(id('counter')).innerText() === '3900/4000');
  const long = Array.from({ length: 1000 }, (_, i) => `parola${i}`).join(' ');
  await page.fill(INPUT, long);
  check('a long text stays whole in the field', (await page.inputValue(INPUT)).length === long.length && /3 messaggi/.test(await page.locator(id('counter')).innerText()));
  await ada.shot('long-text-computer');
  await page.press(INPUT, 'Enter');
  await page.waitForTimeout(1500);
  const stored = sql(`SELECT string_agg(content, ' ' ORDER BY id) FROM messages WHERE chat_id = ${chatId} AND content LIKE 'parola%'`);
  check('it leaves in three messages, in order, with nothing lost', stored === long, String(stored.length));
  await page.fill(INPUT, 'b'.repeat(41000));
  await page.press(INPUT, 'Enter');
  await page.waitForTimeout(400);
  check('an absurd text is refused and kept', (await page.inputValue(INPUT)).length === 41000 && await page.locator(id('toasts')).getByText('Troppo lungo: togli 1000 caratteri').count() === 1);
  const note = await page.locator(id('toasts')).last().boundingBox();
  const field = await page.locator(INPUT).boundingBox();
  check('notes stay off the chat and the search on a computer', note.y > 700 && note.x + note.width <= field.x, JSON.stringify(note));
  await ada.shot('toast-computer');
  await page.fill(INPUT, '');
  await ada.pick('Foto e video', [files['foto-1.jpg']]);
  await page.getByLabel('Aggiungi una didascalia…').fill('c'.repeat(4002));
  const send = page.locator(id('attachment-preview')).getByRole('button', { name: 'Invia' });
  check('a caption that is too long is not cut, and waits', await ada.has(id('caption-counter')) && await send.isDisabled());
  await ada.shot('long-caption-computer');
  await page.getByLabel('Aggiungi una didascalia…').fill('breve');
  await send.click();
  check('a shorter one leaves', await ada.sees('breve'));

  // Info in a chat of two.
  const question = await post('ada', { content: 'Domani alle 8 al bar?' });
  await ada.sees('Domani alle 8 al bar?');
  await ada.menuOn('Domani alle 8 al bar?');
  await ada.choose('Info messaggio');
  check('info: not delivered yet', await ada.has(id('receipt-sent'), 4000));
  const leo = await enter(pair.leo, chatId, { width: 360, height: 740 });
  await leo.chat();
  check('info changes to read while it is open', await ada.has(id('receipt-read'), 8000));
  await page.waitForTimeout(400);
  await ada.shot('info-direct-computer');
  await page.keyboard.press('Escape');

  // A quote follows the original.
  await post('leo', { content: 'Meglio alle 9', replyToId: question.id });
  await leo.has(id('quote'));
  await api(pair.ada.token, 'PATCH', `/api/messages/${question.id}`, { content: 'Domani alle 9 al bar?' });
  const quoteOf = (who, text) => who.page.locator(id('quote')).getByText(text).last().waitFor({ timeout: 5000 }).then(() => true, () => false);
  check('a quote follows an edit, on both sides', await quoteOf(ada, 'Domani alle 9 al bar?') && await quoteOf(leo, 'Domani alle 9 al bar?'));

  // Notes on a phone.
  await leo.page.click(id('to-bottom'));
  await leo.page.waitForTimeout(600);
  await leo.menuOn('Meglio alle 9');
  await leo.choose('Copia');
  await leo.page.locator(id('toasts')).last().waitFor();
  const phone = await leo.page.locator(id('toasts')).last().boundingBox();
  check('notes leave the header free on a phone', phone.y >= 60, JSON.stringify(phone));
  await leo.shot('toast-phone');

  // Messages from the keyboard.
  await page.waitForTimeout(500);
  await page.focus(id('message-list'));
  await page.keyboard.press('ArrowUp');
  const focused = () => page.evaluate(() => document.activeElement?.closest('[data-row]')?.textContent ?? '');
  check('arrow up goes to the last message', (await focused()).includes('Meglio alle 9'), await focused());
  // The pigeon may have said something in between.
  for (let i = 0; i < 5 && !(await focused()).startsWith('Domani alle 9'); i += 1) await page.keyboard.press('ArrowUp');
  check('and on to the ones before', (await focused()).startsWith('Domani alle 9'), await focused());
  await ada.shot('keyboard-computer');
  await page.keyboard.press('Enter');
  check('Enter opens its menu', await page.getByRole('menuitem', { name: 'Modifica', exact: true }).waitFor({ timeout: 3000 }).then(() => true, () => false));
  await page.waitForTimeout(300);
  await ada.shot('keyboard-menu-computer');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(500);
  check('Escape closes it and the message keeps its place', (await focused()).startsWith('Domani alle 9'), await focused());
  await page.keyboard.press('ContextMenu');
  check('the menu key does the same', await page.getByRole('menuitem', { name: 'Modifica', exact: true }).waitFor({ timeout: 3000 }).then(() => true, () => false));
  await page.keyboard.press('Escape');

  const group = (await api(pair.leo.token, 'POST', '/api/chats/group', { title: 'Gli Amici Del Corso Di Ceramica Del Martedì Sera', usernames: [pair.ada.username] })).chatId;
  await leo.chat(group);
  const pill = await leo.page.locator(id('chat-start')).boundingBox();
  check('a long group name stays inside its label', pill.x >= 8 && pill.x + pill.width <= 352, JSON.stringify(pill));
  await leo.shot('group-long-name-360');
});

await part('small', async (enter) => {
  const pair = await createPair();
  await adopt(pair);
  const { ada, leo, chatId } = pair;
  const post = (who, body) => api(who.token, 'POST', `/api/chats/${chatId}/messages`, body).then((r) => r.message.id);
  const said = await post(leo, { content: 'Pizza stasera?' });
  await api(leo.token, 'POST', `/api/messages/${said}/reactions`, { emoji: '🔥' });
  const poll = await post(leo, { poll: { question: 'Dove?', options: ['Piazza', 'Tetto', 'Parco'] } });
  const me = await enter(ada, chatId);
  const { page } = me;
  await me.chat();

  await me.menuOn('Pizza stasera?');
  await me.choose('Reazioni');
  await page.waitForTimeout(700); // the menu makes room for the list
  check('the menu says who reacted', await page.getByText('Reazioni', { exact: true }).count() === 1 && await page.getByText('Qualcuno', { exact: true }).count() === 0);
  await me.shot('small-reactors');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(500);
  const chip = await page.locator(id('reaction')).first().boundingBox();
  await page.mouse.move(chip.x + 8, chip.y + 8); await page.mouse.down(); await page.waitForTimeout(700); await page.mouse.up();
  check('so does a long press, without reacting', await page.getByText('Reazioni', { exact: true }).waitFor().then(() => true, () => false));
  await page.waitForTimeout(400);
  check('nobody reacted by accident', sql(`SELECT COUNT(*) FROM message_reactions WHERE message_id = ${said}`) === '1');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(400);

  await page.click(id('poll-peck'));
  check('the pigeon pecks an answer', await me.has(id('poll-pecked')));
  check('and does it once', await page.locator(id('poll-peck')).count() === 0);
  check('it is not a vote', sql(`SELECT COUNT(*) FROM poll_votes WHERE message_id = ${poll}`) === '0' && await me.sees('Ancora nessun voto'));
  await me.shot('small-poll');

  await me.go(`/nest/${chatId}`);
  await page.getByText('Le vostre cartoline').click();
  check('an album without postcards says so', await me.sees('Ancora nessuna cartolina'));
  await me.shot('small-album-empty');
  const cards = [await post(leo, { content: 'Dal mare, con sabbia ovunque.', postcard: { design: 'sea', flightSeconds: 600 } })];
  sql(`UPDATE postcards SET landed_at = NOW(), souvenir = 'shell' WHERE message_id = ${cards[0]}`);
  cards.push(await post(ada, { content: 'Dai monti!', postcard: { design: 'mountains', flightSeconds: 600 } }));
  sql(`UPDATE postcards SET landed_at = NOW() WHERE message_id = ${cards[1]}`);
  await me.go(`/chat/${chatId}/postcards`);
  check('landed postcards are in the album', await me.has(id('album-card')) && await page.locator(id('album-card')).count() === 2);
  check('a card not turned yet keeps its secret', await me.sees('Da girare nella chat') && await page.getByText('Dal mare').count() === 0);
  await me.shot('small-album');
  await page.locator(id('album-card')).last().click();
  await page.waitForSelector(id('postcard-open'));
  check('a tap goes to the card in the chat', new URL(page.url()).pathname === `/chat/${chatId}`);
  await page.click(id('postcard-open'));
  await me.sees('Dal mare');
  await me.go(`/chat/${chatId}/postcards`);
  check('once turned, the album shows the words', await me.sees('Dal mare'));

  await me.go('/home');
  const row = page.locator(id(`chat-${chatId}`));
  await row.click({ button: 'right' });
  await me.choose('Segna come da leggere');
  check('a dot marks the chat to come back to', await me.has(id('marked-unread')));
  await me.shot('small-unread');
  await page.reload();
  check('and stays', await me.has(id('marked-unread')));
  await page.getByRole('tab', { name: /Da leggere/ }).click();
  check('it is among the ones to read', await row.count() === 1);
  await row.click();
  await page.waitForSelector(INPUT);
  await page.waitForTimeout(500);
  check('opening it clears the dot, on the server too', sql(`SELECT marked_unread FROM chat_members WHERE chat_id = ${chatId} AND user_id = ${ada.session.user.id}`) === 'f');

  // More unread messages than one page: the first of them is one tap away.
  const first = sql(`INSERT INTO messages (chat_id, user_id, content) SELECT ${chatId}, ${leo.session.user.id}, 'Riga *' || n || '*' FROM generate_series(1, 230) n RETURNING id`).split('\n')[0];
  sql(`UPDATE chat_reads SET last_read_message_id = ${Number(first) - 1} WHERE chat_id = ${chatId} AND user_id = ${ada.session.user.id}`);
  await me.go('/home');
  check('previews have no formatting marks', await me.sees('Riga 230') && await page.getByText('Riga *230*').count() === 0);
  // This device already had the chat and fills the gap by itself; a new one starts from the newest page.
  const fresh = await enter(ada, chatId);
  await fresh.chat();
  await fresh.page.click(id('to-first-unread'));
  const line = fresh.page.locator(id('unread-line'));
  await line.waitFor();
  await fresh.page.waitForTimeout(900);
  const box = await line.boundingBox();
  check('the button goes to the first unread', box !== null && box.y > 60 && box.y < 760 && (await fresh.page.locator('[data-row]', { has: line }).textContent()).includes('Riga 1'), JSON.stringify(box));
  check('and is gone', await fresh.page.locator(id('to-first-unread')).count() === 0);
  await fresh.shot('small-first-unread');
  await post(leo, { content: 'Torno subito', postcard: { design: 'sea', flightSeconds: 600 } });
  await me.go('/home');
  check('the list shows the pigeon on its way', await page.getByLabel(/in volo con una cartolina/).waitFor().then(() => true, () => false));
  await me.shot('small-away');
  check('the page says its language', await page.evaluate(() => document.documentElement.lang) === 'it');
});

// --- The answer to a forward gets lost: trying again must not send a second copy ----------------------------------
await part('forward', async (enter) => {
  const pair = await createPair();
  const { chatId, ada, leo } = pair;
  await api(leo.token, 'POST', `/api/chats/${chatId}/messages`, { content: 'Da inoltrare' });
  const { chatId: groupId } = await api(ada.token, 'POST', '/api/chats/group', { title: 'Gita', usernames: [leo.username] });
  const me = await enter(ada, chatId);
  await me.chat();
  let lost = 0;
  await me.page.route('**/forward', async (route) => {
    if (lost++ > 0) return route.continue();
    await route.fetch();
    return route.abort();
  });
  await me.menuOn('Da inoltrare');
  await me.page.getByRole('menuitem', { name: 'Inoltra', exact: true }).click();
  await me.page.getByText('Gita').last().click();
  const go = me.page.getByRole('button', { name: /^Inoltra/ }).last();
  await go.click();
  await me.page.waitForTimeout(1200);
  await go.click();
  await me.page.waitForTimeout(1200);
  check('the forward was tried twice', lost === 2, String(lost));
  check('but arrived once', sql(`SELECT count(*) FROM messages WHERE chat_id = ${groupId} AND content = 'Da inoltrare'`) === '1');
});

// --- Saved data that breaks the app: "restart" must lead out of it, even offline -----------------------------------
await part('broken', async (enter) => {
  const pair = await createPair();
  const { chatId, ada } = pair;
  await api(pair.leo.token, 'POST', `/api/chats/${chatId}/messages`, { content: 'Ciao' });
  const me = await enter(ada);
  const { page } = me;
  await me.go('/home');
  await page.locator(id(`chat-${chatId}`)).click();
  await page.waitForSelector(INPUT);
  await page.fill(INPUT, 'a metà');
  await page.waitForTimeout(1500);
  await page.route('**/api/home', (route) => route.abort()); // no help from the server
  await page.goto(`${WEB}/legal`);
  await page.waitForTimeout(800);
  await page.evaluate(() => new Promise((resolve, reject) => {
    const open = indexedDB.open('pigeon-cache', 1);
    open.onerror = reject;
    open.onsuccess = () => {
      const tx = open.result.transaction('kv', 'readwrite');
      const saved = tx.objectStore('kv').get('home');
      saved.onsuccess = () => {
        const home = saved.result;
        const spoil = (value) => (typeof value === 'string' ? { broken: value } : value && typeof value === 'object' ? Object.fromEntries(Object.entries(value).map(([k, v]) => [k, spoil(v)])) : value);
        home.conversations = home.conversations.map(spoil);
        tx.objectStore('kv').put(home, 'home');
      };
      tx.oncomplete = () => { open.result.close(); resolve(); };
      tx.onabort = reject;
    };
  }));
  await page.goto(`${WEB}/home`);
  const crashed = page.getByText('Il piccione è inciampato');
  check('damaged data show the crash screen', await crashed.waitFor().then(() => true, () => false));
  await page.getByText('Riparti').click();
  await page.waitForTimeout(1500);
  check('one restart is not enough', await crashed.isVisible());
  await page.getByText('Riparti').click();
  await page.waitForTimeout(2500);
  check('the second one throws the copy away and starts', !(await crashed.isVisible()));
  me.errors.length = 0; // provoked above
  await page.unroute('**/api/home');
  await page.reload();
  await page.locator(id(`chat-${chatId}`)).click();
  check('chats come back from the server', await me.sees('Ciao'));
  check('the draft is still there', await page.inputValue(INPUT) === 'a metà');
});

await browser.close();
server.close();
const { passed, failed } = summary();
console.log(`\n${passed} passed, ${failed} failed (${WEB})`);
process.exit(failed ? 1 : 0);
