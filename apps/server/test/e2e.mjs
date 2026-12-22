import WebSocket from 'ws';
import { execSync } from 'node:child_process';

// End-to-end API + WebSocket test. Requires the server to be running against
// Postgres (see README) and, for the pigeon/expiry checks, psql access to the
// compose database (override with PIGEON_PSQL="psql <conn>").
const BASE = process.env.PIGEON_API ?? 'http://127.0.0.1:4000';
const DB_EXEC = process.env.PIGEON_PSQL ?? 'docker exec pigeon-db-1 psql -U pigeon -d pigeon';
const WS_URL = BASE.replace(/^http/, 'ws') + '/ws';
const suffix = Math.random().toString(36).slice(2, 7);
const alice = `alice_${suffix}`;
const bob = `bob_${suffix}`;
const charlie = `charlie_${suffix}`;
const password = 'supersecret1';

let passed = 0;
function assert(cond, label) {
  if (!cond) { console.error('FAIL:', label); process.exitCode = 1; throw new Error(label); }
  passed++;
  console.log('ok -', label);
}

async function api(method, path, { token, body } = {}) {
  const res = await fetch(BASE + path, {
    method,
    headers: {
      'content-type': 'application/json',
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  let data = null;
  try { data = await res.json(); } catch {}
  return { status: res.status, data };
}

async function register(username) {
  const res = await api('POST', '/api/auth/register', { body: { username, password } });
  assert(res.status === 201, `register ${username}`);
  return { ...res.data, username };
}

function connect(token) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(`${WS_URL}?token=${encodeURIComponent(token)}`);
    const events = [];
    const waiters = [];
    ws.on('message', (raw) => {
      const ev = JSON.parse(raw.toString());
      events.push(ev);
      for (const w of [...waiters]) {
        if (w.match(ev)) { waiters.splice(waiters.indexOf(w), 1); w.resolve(ev); }
      }
    });
    ws.on('open', () => resolve({
      ws,
      events,
      waitFor(match, timeout = 4000) {
        const existing = events.find(match);
        if (existing) return Promise.resolve(existing);
        return new Promise((res, rej) => {
          const w = { match, resolve: res };
          waiters.push(w);
          setTimeout(() => { const i = waiters.indexOf(w); if (i >= 0) waiters.splice(i, 1); rej(new Error('ws timeout')); }, timeout);
        });
      },
      close() { ws.close(); },
    }));
    ws.on('error', reject);
  });
}

// 1. Auth
const a = await register(alice);
const b = await register(bob);
const c = await register(charlie);
assert(a.accessToken && a.refreshToken && a.user.id, 'tokens returned');

// duplicate username (case-insensitive)
const dup = await api('POST', '/api/auth/register', { body: { username: alice.toUpperCase(), password } });
assert(dup.status === 409 && dup.data.error.code === 'auth.username_taken', 'duplicate username rejected case-insensitively');

const badUsername = await api('POST', '/api/auth/register', { body: { username: 'a b', password } });
assert(badUsername.status === 400 && badUsername.data.error.code === 'auth.username_invalid', 'bad username rejected');
const badPass = await api('POST', '/api/auth/register', { body: { username: `x_${suffix}`, password: 'short' } });
assert(badPass.status === 400 && badPass.data.error.code === 'auth.password_invalid', 'short password rejected');

const login = await api('POST', '/api/auth/login', { body: { username: alice, password } });
assert(login.status === 200 && login.data.user.username === alice, 'login works');

// unauthorized access
const noAuth = await api('GET', '/api/me');
assert(noAuth.status === 401 && noAuth.data.error.code === 'auth.required', 'protected routes require auth');

// refresh rotation
const refreshed = await api('POST', '/api/auth/refresh', { body: { refreshToken: login.data.refreshToken } });
assert(refreshed.status === 200 && refreshed.data.refreshToken !== login.data.refreshToken, 'refresh rotates token');
const replay = await api('POST', '/api/auth/refresh', { body: { refreshToken: login.data.refreshToken } });
assert(replay.status === 401, 'old refresh token rejected');

// websockets
const wsA = await connect(a.accessToken);
const wsB = await connect(b.accessToken);
assert((await wsB.waitFor((e) => e.type === 'hello')).userId === b.user.id, 'ws hello received');

// 2. Search
const search = await api('GET', `/api/users/${bob}`, { token: a.accessToken });
assert(search.data.result && search.data.result.user.username === bob && search.data.result.chat === null, 'search finds bob without chat');
const searchSelf = await api('GET', `/api/users/${alice}`, { token: a.accessToken });
assert(searchSelf.data.result === null, 'search excludes self');
const searchNone = await api('GET', `/api/users/nobody_${suffix}`, { token: a.accessToken });
assert(searchNone.data.result === null, 'search unknown returns null');

// 3. Chat request
const req1 = await api('POST', '/api/chats/request', { token: a.accessToken, body: { username: bob, content: 'Hi Bob!' } });
assert(req1.status === 201 && req1.data.chatId, 'alice opens chat request');
const chatId = req1.data.chatId;
const newOnB = await wsB.waitFor((e) => e.type === 'message:new' && e.chatId === chatId);
assert(newOnB.message.content === 'Hi Bob!' && newOnB.message.userId === a.user.id, 'bob receives intro message over ws');
await wsB.waitFor((e) => e.type === 'chat:updated' && e.chatId === chatId);

const homeB = await api('GET', '/api/home', { token: b.accessToken });
assert(homeB.data.incoming.length === 1 && homeB.data.incoming[0].preview === 'Hi Bob!', 'bob sees incoming request');
const homeA = await api('GET', '/api/home', { token: a.accessToken });
assert(homeA.data.outgoing.length === 1 && homeA.data.conversations.length === 0, 'alice sees outgoing request');

// second intro message not allowed
const req2 = await api('POST', '/api/chats/request', { token: a.accessToken, body: { username: bob, content: 'Again' } });
assert(req2.status === 409 && req2.data.error.code === 'chat.request_already_sent', 'only one intro message allowed');

// bob cannot reply before accepting
const replyBefore = await api('POST', `/api/chats/${chatId}/messages`, { token: b.accessToken, body: { content: 'hello' } });
assert(replyBefore.status === 409 && replyBefore.data.error.code === 'chat.accept_to_reply', 'cannot reply before accepting');

// accept by requester rejected
const selfAccept = await api('POST', `/api/chats/${chatId}/accept`, { token: a.accessToken });
assert(selfAccept.status === 400 && selfAccept.data.error.code === 'chat_request.accept_own', 'requester cannot accept own request');

// 4. Accept
const accept = await api('POST', `/api/chats/${chatId}/accept`, { token: b.accessToken });
assert(accept.status === 200, 'bob accepts request');
const updA = await wsA.waitFor((e) => e.type === 'chat:updated' && e.chatId === chatId);
assert(Boolean(updA), 'alice gets chat:updated');
const homeA2 = await api('GET', '/api/home', { token: a.accessToken });
assert(homeA2.data.conversations.length === 1 && homeA2.data.outgoing.length === 0, 'conversation appears in dovecote');

// 5. Messaging
const stateA = await api('GET', `/api/chats/${chatId}`, { token: a.accessToken });
assert(stateA.data.canSend === true && stateA.data.messages.length === 1 && stateA.data.firstUnreadId === null, 'chat state for alice');
const stateB = await api('GET', `/api/chats/${chatId}`, { token: b.accessToken });
assert(stateB.data.firstUnreadId === stateA.data.messages[0].id, 'firstUnreadId for bob points at intro');

const msg1 = await api('POST', `/api/chats/${chatId}/messages`, { token: b.accessToken, body: { content: 'Hey Alice!', replyToId: req1.data.message.id } });
assert(msg1.status === 201 && msg1.data.message.replyTo.content === 'Hi Bob!', 'bob replies with quote');
const newOnA = await wsA.waitFor((e) => e.type === 'message:new' && e.message.content === 'Hey Alice!');
assert(newOnA.message.canEdit === false && newOnA.message.canDelete === false, 'alice cannot edit/delete bob message');
await wsB.waitFor((e) => e.type === 'message:new' && e.message.content === 'Hey Alice!');

// read receipt
const read = await api('POST', `/api/chats/${chatId}/read`, { token: a.accessToken, body: { lastMessageId: msg1.data.message.id } });
assert(read.status === 200 && read.data.lastReadMessageId === msg1.data.message.id, 'alice marks read');
const readEv = await wsB.waitFor((e) => e.type === 'chat:read' && e.userId === a.user.id);
assert(readEv.lastReadMessageId === msg1.data.message.id, 'bob receives read receipt');

// typing
await api('POST', `/api/chats/${chatId}/typing`, { token: a.accessToken, body: { typing: true } });
const typingEv = await wsB.waitFor((e) => e.type === 'typing' && e.userId === a.user.id);
assert(typingEv.typing === true, 'typing indicator relayed');

// edit
const edit = await api('PATCH', `/api/messages/${msg1.data.message.id}`, { token: b.accessToken, body: { content: 'Hey Alice!!' } });
assert(edit.status === 200 && edit.data.message.content === 'Hey Alice!!' && edit.data.message.editedAt, 'edit own message');
const editOther = await api('PATCH', `/api/messages/${msg1.data.message.id}`, { token: a.accessToken, body: { content: 'hack' } });
assert(editOther.status === 403, 'cannot edit others message');
const editEv = await wsA.waitFor((e) => e.type === 'message:updated' && e.message.id === msg1.data.message.id);
assert(editEv.message.content === 'Hey Alice!!', 'edit broadcast over ws');

// reactions
const react = await api('POST', `/api/messages/${msg1.data.message.id}/reactions`, { token: a.accessToken, body: { emoji: '❤️' } });
assert(react.status === 200 && react.data.message.reactions.length === 1 && react.data.message.reactions[0].mine === true, 'add reaction');
const reactEv = await wsB.waitFor((e) => e.type === 'message:updated' && e.message.id === msg1.data.message.id && e.message.reactions.length === 1);
assert(reactEv.message.reactions[0].mine === false && reactEv.message.reactions[0].emoji === '❤️', 'reaction broadcast is viewer-personalised');
const reactBad = await api('POST', `/api/messages/${msg1.data.message.id}/reactions`, { token: a.accessToken, body: { emoji: '💩' } });
assert(reactBad.status === 400, 'invalid reaction rejected');
const reactToggle = await api('POST', `/api/messages/${msg1.data.message.id}/reactions`, { token: a.accessToken, body: { emoji: '❤️' } });
assert(reactToggle.data.message.reactions.length === 0, 'same reaction toggles off');

// sticker
const sticker = await api('POST', `/api/chats/${chatId}/messages`, { token: a.accessToken, body: { sticker: 'dance' } });
assert(sticker.status === 201 && sticker.data.message.sticker === 'dance', 'send sticker');
const stickerEdit = await api('PATCH', `/api/messages/${sticker.data.message.id}`, { token: a.accessToken, body: { content: 'x' } });
assert(stickerEdit.status === 400 && stickerEdit.data.error.code === 'chat.sticker_edit', 'cannot edit sticker');
const stickerBad = await api('POST', `/api/chats/${chatId}/messages`, { token: a.accessToken, body: { sticker: 'moonwalk' } });
assert(stickerBad.status === 400, 'invalid sticker rejected');
const emptyMsg = await api('POST', `/api/chats/${chatId}/messages`, { token: a.accessToken, body: { content: '   ' } });
assert(emptyMsg.status === 400 && emptyMsg.data.error.code === 'chat.message_invalid', 'empty message rejected');
const longMsg = await api('POST', `/api/chats/${chatId}/messages`, { token: a.accessToken, body: { content: 'x'.repeat(1001) } });
assert(longMsg.status === 400 && longMsg.data.error.code === 'chat.message_too_long', 'too long message rejected');

// pin
const pin = await api('POST', `/api/chats/${chatId}/pin`, { token: a.accessToken, body: { messageId: msg1.data.message.id } });
assert(pin.status === 200 && pin.data.pinned.id === msg1.data.message.id, 'pin message');
await wsB.waitFor((e) => e.type === 'chat:pinned' && e.pinned && e.pinned.id === msg1.data.message.id);

// bookmark
const bm = await api('POST', `/api/messages/${msg1.data.message.id}/bookmark`, { token: b.accessToken });
assert(bm.data.bookmarked === true, 'bookmark message');
const bookmarks = await api('GET', '/api/me/bookmarks', { token: b.accessToken });
assert(bookmarks.data.items.length === 1 && bookmarks.data.items[0].message.id === msg1.data.message.id, 'bookmarks listed');

// delete
const del = await api('DELETE', `/api/messages/${msg1.data.message.id}`, { token: b.accessToken });
assert(del.status === 200 && del.data.message.deletedAt && del.data.message.content === '', 'delete message');
const delEv = await wsA.waitFor((e) => e.type === 'message:updated' && e.message.id === msg1.data.message.id && e.message.deletedAt);
assert(Boolean(delEv), 'delete broadcast');
const stateAfterDel = await api('GET', `/api/chats/${chatId}`, { token: a.accessToken });
assert(stateAfterDel.data.pinned === null, 'pin cleared after pinned message deleted');

// 6. Pigeon
const pReq = await api('POST', `/api/chats/${chatId}/pigeon`, { token: a.accessToken, body: { action: 'request' } });
assert(pReq.status === 200, 'pigeon requested');
const pEv = await wsB.waitFor((e) => e.type === 'pigeon:updated' && e.pigeon && e.pigeon.status === 'pending');
assert(pEv.pigeon.requestedByMe === false, 'bob sees pending pigeon not requested by him');
const pDup = await api('POST', `/api/chats/${chatId}/pigeon`, { token: b.accessToken, body: { action: 'request' } });
assert(pDup.status === 409 && pDup.data.error.code === 'pigeon.conflict_exists', 'second pigeon request conflicts');
const pAcceptOwn = await api('POST', `/api/chats/${chatId}/pigeon`, { token: a.accessToken, body: { action: 'accept' } });
assert(pAcceptOwn.status === 409 && pAcceptOwn.data.error.code === 'pigeon.conflict_own_request_accept', 'cannot accept own pigeon request');
const pAccept = await api('POST', `/api/chats/${chatId}/pigeon`, { token: b.accessToken, body: { action: 'accept' } });
assert(pAccept.status === 200, 'pigeon accepted');
const cooEv = await wsA.waitFor((e) => e.type === 'message:new' && e.message.userId === null);
assert(cooEv.message.content.length > 0, 'pigeon coos on acceptance');
const pActive = await wsA.waitFor((e) => e.type === 'pigeon:updated' && e.pigeon && e.pigeon.status === 'active');
assert(pActive.pigeon.name && pActive.pigeon.personality && pActive.pigeon.hunger === 30, 'active pigeon has name, personality, hunger');

// backdate last_spoke_at so the feed "nom" is allowed (2 minute gap rule)
const setPigeon = (sql) => execSync(`${DB_EXEC} -tAc "${sql}"`, { encoding: 'utf8' }).trim();
setPigeon(`UPDATE pigeons SET last_spoke_at = NOW() - INTERVAL '10 minutes' WHERE chat_id = ${chatId}`);

const feed = await api('POST', `/api/chats/${chatId}/pigeon`, { token: a.accessToken, body: { action: 'feed' } });
assert(feed.status === 200, 'feed pigeon');
const pFed = await wsA.waitFor((e) => e.type === 'pigeon:updated' && e.pigeon && e.pigeon.hunger === 0);
assert(pFed.pigeon.hunger === 0, 'hunger reduced by 40 (clamped to 0)');
const fedMsg = await wsB.waitFor((e) => e.type === 'message:new' && e.message.userId === null && e.message.id > cooEv.message.id);
assert(/nom|coo/i.test(fedMsg.message.content), 'pigeon sends fed message');

// feeding again right away does not spam messages
const feed2 = await api('POST', `/api/chats/${chatId}/pigeon`, { token: a.accessToken, body: { action: 'feed' } });
assert(feed2.status === 200, 'feed again');
await new Promise((r) => setTimeout(r, 300));
const pigeonMsgsNow = wsB.events.filter((e) => e.type === 'message:new' && e.message.userId === null && e.message.id > cooEv.message.id).length;
assert(pigeonMsgsNow === 1, 'second feed inside 2 minutes sends no extra pigeon message');

// spontaneous coo ticker: make Pip desperate and quiet for hours
setPigeon(`UPDATE pigeons SET hunger = 90, hunger_updated_at = NOW(), last_spoke_at = NOW() - INTERVAL '3 hours' WHERE chat_id = ${chatId}`);
const tickCoo = await wsB.waitFor((e) => e.type === 'message:new' && e.message.userId === null && e.message.id > fedMsg.message.id, 8000);
assert(/[a-z]/i.test(tickCoo.message.content), 'hungry pigeon coos from background ticker');

// disappearing messages expire via ticker
const disp = await api('POST', `/api/chats/${chatId}/disappearing`, { token: a.accessToken, body: { seconds: 3600 } });
assert(disp.status === 200 && disp.data.disappearingSeconds === 3600, 'disappearing set to 1 hour');
const ephemeral = await api('POST', `/api/chats/${chatId}/messages`, { token: a.accessToken, body: { content: 'this will vanish' } });
assert(ephemeral.status === 201 && ephemeral.data.message.expiresAt, 'new message gets expiry');
const dispBad = await api('POST', `/api/chats/${chatId}/disappearing`, { token: a.accessToken, body: { seconds: 123 } });
assert(dispBad.status === 400, 'invalid disappearing duration rejected');
setPigeon(`UPDATE messages SET expires_at = NOW() - INTERVAL '1 second' WHERE id = ${ephemeral.data.message.id}`);
const goneEv = await wsB.waitFor((e) => e.type === 'message:removed' && e.messageId === ephemeral.data.message.id, 13000);
assert(Boolean(goneEv), 'expired message removed over ws');

const style = await api('POST', `/api/chats/${chatId}/pigeon`, { token: b.accessToken, body: { action: 'style', style: { color: 'rosa', eyes: 'viola', food: 'pizza', accessories: ['crown', 'shoes', 'bogus'] } } });
assert(style.status === 200, 'style updated');
const pStyled = await wsA.waitFor((e) => e.type === 'pigeon:updated' && e.pigeon && e.pigeon.style.color === 'rosa');
assert(JSON.stringify(pStyled.pigeon.style.accessories) === JSON.stringify(['crown', 'shoes']) && pStyled.pigeon.style.food === 'pizza', 'style normalised');
const styleBad = await api('POST', `/api/chats/${chatId}/pigeon`, { token: b.accessToken, body: { action: 'decline' } });
assert(styleBad.status === 409 && styleBad.data.error.code === 'pigeon.conflict_no_pending', 'decline on active pigeon conflicts');

// search in chat
const found = await api('GET', `/api/chats/${chatId}/search?q=${encodeURIComponent('Hi Bob!')}`, { token: a.accessToken });
assert(found.data.results.length === 1, 'chat search finds message');
const foundPct = await api('GET', `/api/chats/${chatId}/search?q=${encodeURIComponent('%')}`, { token: a.accessToken });
assert(foundPct.data.results.length === 0, 'search treats % literally');

// pagination
const pageBefore = await api('GET', `/api/chats/${chatId}/messages?before=${sticker.data.message.id}`, { token: a.accessToken });
assert(pageBefore.data.messages.every((m) => m.id < sticker.data.message.id), 'messages before cursor');
const afterCursor = await api('GET', `/api/chats/${chatId}/messages?after=${sticker.data.message.id}`, { token: a.accessToken });
assert(afterCursor.data.messages.length >= 1, 'messages after cursor');

// 7. Charlie: request + decline + cancel flows
const cReq = await api('POST', '/api/chats/request', { token: c.accessToken, body: { username: alice, content: 'hi alice' } });
assert(cReq.status === 201, 'charlie requests alice');
const cDecline = await api('POST', `/api/chats/${cReq.data.chatId}/decline`, { token: a.accessToken });
assert(cDecline.status === 200, 'alice declines charlie');
const cAgain = await api('POST', '/api/chats/request', { token: c.accessToken, body: { username: alice, content: 'please' } });
assert(cAgain.status === 409 && cAgain.data.error.code === 'chat.request_declined', 'declined chat cannot be reopened');
const c2 = await api('POST', '/api/chats/request', { token: c.accessToken, body: { username: bob, content: 'hi bob' } });
const cCancel = await api('POST', `/api/chats/${c2.data.chatId}/cancel`, { token: c.accessToken });
assert(cCancel.status === 200, 'requester cancels request');
const homeBAfter = await api('GET', '/api/home', { token: b.accessToken });
assert(homeBAfter.data.incoming.length === 0, 'cancelled request disappears');

// 8. Block
const block = await api('POST', `/api/chats/${chatId}/block`, { token: b.accessToken });
assert(block.status === 200, 'bob blocks alice');
const sendBlocked = await api('POST', `/api/chats/${chatId}/messages`, { token: a.accessToken, body: { content: 'still there?' } });
assert(sendBlocked.status === 409 && sendBlocked.data.error.code === 'chat.blocked', 'blocked user cannot send');
wsB.events.splice(0, wsB.events.length);
const typingBlocked = await api('POST', `/api/chats/${chatId}/typing`, { token: a.accessToken, body: { typing: true } });
assert(typingBlocked.status === 200, 'typing request is ignored while blocked');
await new Promise((r) => setTimeout(r, 250));
assert(!wsB.events.some((e) => e.type === 'typing'), 'blocked user typing is not relayed');
const reactBlocked = await api('POST', `/api/messages/${req1.data.message.id}/reactions`, { token: a.accessToken, body: { emoji: '👍' } });
assert(reactBlocked.status === 409 && reactBlocked.data.error.code === 'chat.blocked', 'blocked user cannot react');
const pinBlocked = await api('POST', `/api/chats/${chatId}/pin`, { token: a.accessToken, body: { messageId: req1.data.message.id } });
assert(pinBlocked.status === 409 && pinBlocked.data.error.code === 'chat.blocked', 'blocked user cannot pin');
const homeBlocked = await api('GET', '/api/home', { token: a.accessToken });
assert(homeBlocked.data.conversations.length === 0, 'blocked chat hidden from home');
const unblock = await api('DELETE', `/api/chats/${chatId}/block`, { token: b.accessToken });
assert(unblock.status === 200, 'unblock');
const sendAfterUnblock = await api('POST', `/api/chats/${chatId}/messages`, { token: a.accessToken, body: { content: 'back!' } });
assert(sendAfterUnblock.status === 201, 'messages work after unblock');
const reqAccepted = await api('POST', '/api/chats/request', { token: a.accessToken, body: { username: bob, content: 'hello again' } });
assert(reqAccepted.status === 409 && reqAccepted.data.error.code === 'chat.already_open', 'request endpoint rejects existing accepted chats');

// report
const report = await api('POST', `/api/chats/${chatId}/report`, { token: a.accessToken, body: { reason: 'spam', details: 'test' } });
assert(report.status === 200, 'report accepted');
const reportBad = await api('POST', `/api/chats/${chatId}/report`, { token: a.accessToken, body: { reason: 'nope' } });
assert(reportBad.status === 400, 'invalid report reason rejected');

// 9. Profile updates
const patch = await api('PATCH', '/api/me', { token: a.accessToken, body: { avatarEmoji: 'egg', avatarColor: 'sky', locale: 'en', readReceipts: false, notifyPigeon: false } });
assert(patch.status === 200 && patch.data.user.avatarEmoji === 'egg' && patch.data.user.locale === 'en', 'profile patch');
const legacyAvatar = await api('PATCH', '/api/me', { token: a.accessToken, body: { avatarEmoji: '🪺' } });
assert(legacyAvatar.status === 200 && legacyAvatar.data.user.avatarEmoji === 'nest', 'legacy emoji avatar is migrated to the avatar id');
const badAvatar = await api('PATCH', '/api/me', { token: a.accessToken, body: { avatarEmoji: 'nope' } });
assert(badAvatar.status === 400 && badAvatar.data.error.code === 'auth.avatar_invalid', 'unknown avatar rejected');
const rename = await api('PATCH', '/api/me', { token: a.accessToken, body: { username: `alice2_${suffix}` } });
assert(rename.status === 200 && rename.data.user.username === `alice2_${suffix}`, 'rename');
const renameTaken = await api('PATCH', '/api/me', { token: a.accessToken, body: { username: bob } });
assert(renameTaken.status === 409, 'rename to taken username rejected');

// read receipts disabled: bob should not get chat:read
await wsB.events.splice(0, wsB.events.length);
const readHidden = await api('POST', `/api/chats/${chatId}/read`, { token: a.accessToken, body: { lastMessageId: sendAfterUnblock.data.message.id } });
assert(readHidden.status === 200, 'mark read with receipts off');
await new Promise((r) => setTimeout(r, 300));
assert(!wsB.events.some((e) => e.type === 'chat:read'), 'no read receipt event when receipts disabled');

// password change invalidates old tokens
const pw = await api('POST', '/api/me/password', { token: a.accessToken, body: { currentPassword: password, newPassword: 'newpassword2' } });
assert(pw.status === 200 && pw.data.accessToken, 'password change issues new tokens');
const oldToken = await api('GET', '/api/me', { token: a.accessToken });
assert(oldToken.status === 401, 'old access token invalid after password change');
const oldLogin = await api('POST', '/api/auth/login', { body: { username: `alice2_${suffix}`, password } });
assert(oldLogin.status === 401, 'old password rejected');

// 10. Rate limits: login failures
for (let i = 0; i < 5; i++) {
  const r = await api('POST', '/api/auth/login', { body: { username: bob, password: 'wrong-password' } });
  assert(r.status === 401, `failed login ${i + 1}`);
}
const limited = await api('POST', '/api/auth/login', { body: { username: bob, password } });
assert(limited.status === 429 && limited.data.error.code === 'auth.too_many_attempts', 'login rate limited after 5 failures');

// message rate limit (20 per 10s)
const spamChat = await api('POST', `/api/chats/${chatId}/messages`, { token: b.accessToken, body: { content: 'spam 0' } });
let lastStatus = 0;
for (let i = 1; i <= 25; i++) {
  const r = await api('POST', `/api/chats/${chatId}/messages`, { token: b.accessToken, body: { content: `spam ${i}` } });
  lastStatus = r.status;
  if (lastStatus === 429) break;
}
assert(lastStatus === 429, 'message rate limit kicks in');

// 11. Delete account
const delAcc = await api('DELETE', '/api/me', { token: c.accessToken, body: { password } });
assert(delAcc.status === 200, 'delete account');
const loginDeleted = await api('POST', '/api/auth/login', { body: { username: charlie, password } });
assert(loginDeleted.status === 401, 'deleted account cannot log in');

wsA.close(); wsB.close();
console.log(`\nALL ${passed} CHECKS PASSED`);
process.exit(process.exitCode ?? 0);
