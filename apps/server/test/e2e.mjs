import WebSocket from 'ws';
import { execSync } from 'node:child_process';

// End-to-end API + WebSocket test. Requires the server to be running against
// Postgres (see README) and, for the pigeon/expiry checks, psql access to the
// compose database (override with PIGEON_PSQL="psql <conn>").
const BASE = process.env.PIGEON_API ?? 'http://127.0.0.1:4000';
const DB_EXEC = process.env.PIGEON_PSQL ?? 'docker exec pigeon-db-1 psql -U pigeon -d pigeon';
const WS_URL = BASE.replace(/^http/, 'ws') + '/ws';
const suffix = Math.random().toString(36).slice(2, 7);
const runSql = (sql) => execSync(`${DB_EXEC} -tAc "${sql}"`, { encoding: 'utf8' }).trim();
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

async function api(method, path, { token, body, ip } = {}) {
  const res = await fetch(BASE + path, {
    method,
    headers: {
      'content-type': 'application/json',
      // This script walks through the current app's journeys; review.test.ts covers what old apps get.
      'x-pigeon-client': '2',
      ...(ip ? { 'x-forwarded-for': ip } : {}),
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  let data = null;
  try { data = await res.json(); } catch {}
  return { status: res.status, data };
}

async function register(username) {
  // Unique fake IP per account: the per-IP register limit must not make reruns flaky.
  const res = await api('POST', '/api/auth/register', { ip: `reg-${username}`, body: { username, password, acceptTerms: true } });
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
const dup = await api('POST', '/api/auth/register', { ip: 'test-ip-0', body: { username: alice.toUpperCase(), password, acceptTerms: true } });
assert(dup.status === 409 && dup.data.error.code === 'auth.username_taken', 'duplicate username rejected case-insensitively');

const badUsername = await api('POST', '/api/auth/register', { ip: 'test-ip-1', body: { username: 'a b', password } });
assert(badUsername.status === 400 && badUsername.data.error.code === 'auth.username_invalid', 'bad username rejected');
const badPass = await api('POST', '/api/auth/register', { ip: 'test-ip-2', body: { username: `x_${suffix}`, password: 'short' } });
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
assert(replay.data.refreshToken === refreshed.data.refreshToken, 'a retried refresh within a minute repeats its answer');
const minuteLater = () => runSql(`UPDATE refresh_tokens SET rotated_at = rotated_at - INTERVAL '61 seconds', last_used_at = last_used_at - INTERVAL '61 seconds' WHERE user_id = ${login.data.user.id}`);
minuteLater();
const lostAnswer = await api('POST', '/api/auth/refresh', { body: { refreshToken: login.data.refreshToken } });
assert(lostAnswer.data.refreshToken === refreshed.data.refreshToken, 'a late retry works while the new tokens are unused');
await api('GET', '/api/me', { token: lostAnswer.data.accessToken });
minuteLater();
const lateReplay = await api('POST', '/api/auth/refresh', { body: { refreshToken: login.data.refreshToken } });
assert(lateReplay.status === 401, 'old refresh token rejected once the new ones were used');

// consent, active sessions and data export
const noTerms = await api('POST', '/api/auth/register', { ip: 'test-ip-3', body: { username: `noterms_${suffix}`, password } });
assert(noTerms.status === 400 && noTerms.data.error.code === 'auth.terms_required', 'registration requires terms acceptance');
const meA = await api('GET', '/api/me', { token: a.accessToken });
assert(meA.status === 200 && meA.data.user.termsVersion && meA.data.user.needsTermsAcceptance === false, 'terms acceptance recorded');
runSql(`UPDATE users SET terms_version = '2000-01-01' WHERE id = ${a.user.id}`);
const meOld = await api('GET', '/api/me', { token: a.accessToken });
assert(meOld.data.user.needsTermsAcceptance === true, 'outdated terms flagged');
const blockedByTerms = await api('GET', '/api/home', { token: a.accessToken });
assert(blockedByTerms.status === 403 && blockedByTerms.data.error.code === 'auth.terms_required', 'outdated terms block service endpoints');
const reaccept = await api('POST', '/api/me/terms', { token: a.accessToken, body: { accept: true } });
assert(reaccept.status === 200 && reaccept.data.user.needsTermsAcceptance === false, 'terms re-accepted');
const homeAfterTerms = await api('GET', '/api/home', { token: a.accessToken });
assert(homeAfterTerms.status === 200, 'service reachable again after accepting terms');

const sessions = await api('GET', '/api/me/sessions', { token: a.accessToken });
assert(sessions.status === 200 && sessions.data.sessions.length === 2, 'both sessions listed');
assert(sessions.data.sessions.filter((s) => s.current).length === 1, 'exactly one session marked current');
const otherSession = sessions.data.sessions.find((s) => !s.current);
const revoked = await api('DELETE', `/api/me/sessions/${otherSession.id}`, { token: a.accessToken });
assert(revoked.status === 200 && revoked.data.current === false, 'single session revoked');
const revokedAccess = await api('GET', '/api/me', { token: login.data.accessToken });
assert(revokedAccess.status === 401, 'revoked session access token rejected immediately');
const revokeOthers = await api('POST', '/api/me/sessions/revoke-others', { token: a.accessToken });
assert(revokeOthers.status === 200, 'revoke all other sessions');
const sessionsAfter = await api('GET', '/api/me/sessions', { token: a.accessToken });
assert(sessionsAfter.data.sessions.length === 1 && sessionsAfter.data.sessions[0].current, 'only current session left');

const exportA = await api('GET', '/api/me/export', { token: a.accessToken });
assert(exportA.status === 200 && exportA.data.account.username === alice, 'export includes the account');
assert(Array.isArray(exportA.data.messages) && Array.isArray(exportA.data.blockedUsers), 'export has data sections');

// account recovery with one-time codes
const recoveryUser = `recover_${suffix}`;
const recoveryReg = await api('POST', '/api/auth/register', { ip: 'test-ip-4', body: { username: recoveryUser, password, acceptTerms: true } });
assert(recoveryReg.status === 201 && recoveryReg.data.recoveryCodes?.length === 10, 'recovery codes issued at registration');
const recoveryCode = recoveryReg.data.recoveryCodes[0];
const recoveredPassword = 'brandnewsecret2';
const recover = await api('POST', '/api/auth/recover', { body: { username: recoveryUser, code: recoveryCode.toLowerCase(), newPassword: recoveredPassword } });
assert(recover.status === 200 && recover.data.user.username === recoveryUser && recover.data.accessToken, 'recovery code resets password and logs in');
const oldRefreshAfterRecover = await api('POST', '/api/auth/refresh', { body: { refreshToken: recoveryReg.data.refreshToken } });
assert(oldRefreshAfterRecover.status === 401, 'old refresh token revoked after recovery');
const oldAccessAfterRecover = await api('GET', '/api/me', { token: recoveryReg.data.accessToken });
assert(oldAccessAfterRecover.status === 401, 'old access token invalidated after recovery');
const oldPasswordLogin = await api('POST', '/api/auth/login', { body: { username: recoveryUser, password } });
assert(oldPasswordLogin.status === 401, 'old password rejected after recovery');
const newPasswordLogin = await api('POST', '/api/auth/login', { body: { username: recoveryUser, password: recoveredPassword } });
assert(newPasswordLogin.status === 200, 'new password works after recovery');
const reuseRecovery = await api('POST', '/api/auth/recover', { body: { username: recoveryUser, code: recoveryCode, newPassword: 'anothersecret3' } });
assert(reuseRecovery.status === 401 && reuseRecovery.data.error.code === 'auth.invalid_recovery_code', 'recovery code is single-use');
const recoveryStatus = await api('GET', '/api/me/recovery-codes', { token: recover.data.accessToken });
assert(recoveryStatus.status === 200 && recoveryStatus.data.total === 10 && recoveryStatus.data.remaining === 9, 'used recovery code is counted');
const regenWrong = await api('POST', '/api/me/recovery-codes', { token: recover.data.accessToken, body: { password: 'wrong-password' } });
assert(regenWrong.status === 400 && regenWrong.data.error.code === 'auth.password_wrong', 'regenerating codes requires current password');
const regen = await api('POST', '/api/me/recovery-codes', { token: recover.data.accessToken, body: { password: recoveredPassword } });
assert(regen.status === 200 && regen.data.codes.length === 10 && regen.data.remaining === 10, 'recovery codes regenerated');
const staleRecovery = await api('POST', '/api/auth/recover', { body: { username: recoveryUser, code: recoveryReg.data.recoveryCodes[1], newPassword: 'whatever123' } });
assert(staleRecovery.status === 401, 'previous recovery codes stop working after regeneration');

// email recovery setup and generic request
const mailUser = `mail_${suffix}`;
const mail = `${suffix}@example.test`;
const mailReg = await api('POST', '/api/auth/register', { ip: 'test-ip-5', body: { username: mailUser, password, email: mail, acceptTerms: true } });
assert(mailReg.status === 201 && mailReg.data.user.email === mail, 'recovery email stored at registration');
const mailDup = await api('POST', '/api/auth/register', { ip: 'test-ip-6', body: { username: `mail2_${suffix}`, password, email: mail.toUpperCase(), acceptTerms: true } });
assert(mailDup.status === 409 && mailDup.data.error.code === 'auth.email_taken', 'duplicate recovery email rejected case-insensitively');
const badMail = await api('POST', '/api/auth/register', { ip: 'test-ip-7', body: { username: `mail3_${suffix}`, password, email: 'not-an-email', acceptTerms: true } });
assert(badMail.status === 400 && badMail.data.error.code === 'auth.email_invalid', 'invalid email rejected');
const emailReq = await api('POST', '/api/auth/recover/request', { body: { identifier: mail } });
assert(emailReq.status === 200 && emailReq.data.ok === true, 'email recovery request returns generic ok');
const emailReqUnknown = await api('POST', '/api/auth/recover/request', { body: { identifier: `nobody_${suffix}` } });
assert(emailReqUnknown.status === 200 && emailReqUnknown.data.ok === true, 'unknown email recovery request is indistinguishable');
const emailBadCode = await api('POST', '/api/auth/recover/email', { body: { identifier: mail, code: '000000', newPassword: 'whatever123' } });
assert(emailBadCode.status === 401 && emailBadCode.data.error.code === 'auth.invalid_email_code', 'wrong email code rejected');
const emailChangeWrong = await api('POST', '/api/me/email', { token: mailReg.data.accessToken, body: { email: `new_${mail}`, password: 'wrong-password' } });
assert(emailChangeWrong.status === 400 && emailChangeWrong.data.error.code === 'auth.password_wrong', 'changing recovery email requires password');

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

// last seen is opt-in and hidden by default
const seenOff = await api('GET', `/api/chats/${chatId}`, { token: b.accessToken });
assert(seenOff.data.partner.lastSeenAt === null, 'last seen hidden by default');
const optIn = await api('PATCH', '/api/me', { token: a.accessToken, body: { showLastSeen: true } });
assert(optIn.status === 200 && optIn.data.user.showLastSeen === true, 'last seen enabled');
await api('GET', '/api/me', { token: a.accessToken }); // touch presence
const seenOn = await api('GET', `/api/chats/${chatId}`, { token: b.accessToken });
assert(typeof seenOn.data.partner.lastSeenAt === 'string', 'opt-in last seen shared with partner');
const optOut = await api('PATCH', '/api/me', { token: a.accessToken, body: { showLastSeen: false } });
assert(optOut.status === 200 && optOut.data.user.showLastSeen === false, 'last seen disabled');
const seenAfterOff = await api('GET', `/api/chats/${chatId}`, { token: b.accessToken });
assert(seenAfterOff.data.partner.lastSeenAt === null, 'last seen hidden after opt-out');

// second active conversation (used by forward), with a dedicated user
const dave = await register(`dave_${suffix}`);
const reqC = await api('POST', '/api/chats/request', { token: a.accessToken, body: { username: dave.username, content: 'Ciao Dave' } });
assert(reqC.status === 201 && reqC.data.chatId, 'second chat requested');
const chatCId = reqC.data.chatId;
const acceptC = await api('POST', `/api/chats/${chatCId}/accept`, { token: dave.accessToken });
assert(acceptC.status === 200, 'second chat accepted');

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

// export contains the user's own content
const exportMsg = await api('GET', '/api/me/export', { token: a.accessToken });
assert(exportMsg.data.messages.some((m) => m.content === 'Hi Bob!'), 'export includes own messages');

// forward a message to another conversation
const fwd = await api('POST', `/api/messages/${msg1.data.message.id}/forward`, { token: a.accessToken, body: { toChatId: chatCId } });
assert(fwd.status === 201 && fwd.data.message.forwarded === true && fwd.data.message.content === 'Hey Alice!', 'message forwarded');
const fwdSame = await api('POST', `/api/messages/${msg1.data.message.id}/forward`, { token: a.accessToken, body: { toChatId: chatId } });
assert(fwdSame.status === 400 && fwdSame.data.error.code === 'chat.forward_same_chat', 'forwarding into the same chat rejected');
const fwdCross = await api('POST', `/api/messages/${msg1.data.message.id}/forward`, { token: c.accessToken, body: { toChatId: chatCId } });
assert(fwdCross.status === 404, 'cannot forward a message from a chat you are not in');

// global message search across conversations
const gSearch = await api('GET', `/api/search/messages?q=${encodeURIComponent('Hey Alice')}`, { token: a.accessToken });
assert(gSearch.status === 200 && gSearch.data.results.some((r) => r.partner.username === bob && r.message.content.includes('Hey Alice')), 'global message search');

// voice notes: upload, play via signed url, single use
const voiceForm = new FormData();
voiceForm.append('file', new Blob([Buffer.from('fake-webm-audio-'.repeat(60))], { type: 'audio/webm' }), 'voice.webm');
voiceForm.append('durationMs', '1500');
const voiceUpload = await fetch(`${BASE}/api/media/voice`, {
  method: 'POST',
  headers: { authorization: `Bearer ${a.accessToken}` },
  body: voiceForm,
});
assert(voiceUpload.status === 201, 'voice uploaded');
const uploaded = await voiceUpload.json();
const voiceMsg = await api('POST', `/api/chats/${chatId}/messages`, { token: a.accessToken, body: { voiceId: uploaded.media.id } });
assert(voiceMsg.status === 201 && voiceMsg.data.message.voice?.mediaId === uploaded.media.id, 'voice message sent');
const voiceBadDuration = new FormData();
voiceBadDuration.append('file', new Blob([Buffer.from('x')], { type: 'audio/webm' }), 'voice.webm');
voiceBadDuration.append('durationMs', '999999999');
const badDuration = await fetch(`${BASE}/api/media/voice`, {
  method: 'POST',
  headers: { authorization: `Bearer ${a.accessToken}` },
  body: voiceBadDuration,
});
assert(badDuration.status === 400, 'absurd voice duration rejected');
const voicePlay = await fetch(BASE + voiceMsg.data.message.voice.url);
assert(voicePlay.status === 200 && (voicePlay.headers.get('content-type') ?? '').includes('audio/webm'), 'signed voice url plays');
const voiceTampered = await fetch(BASE + voiceMsg.data.message.voice.url.replace(/sig=[^&]+/, 'sig=deadbeef'));
assert(voiceTampered.status === 401, 'tampered voice url rejected');
const voiceReuse = await api('POST', `/api/chats/${chatId}/messages`, { token: a.accessToken, body: { voiceId: uploaded.media.id } });
assert(voiceReuse.status === 400 && voiceReuse.data.error.code === 'chat.voice_invalid', 'voice upload is single-use');
const voiceEdit = await api('PATCH', `/api/messages/${voiceMsg.data.message.id}`, { token: a.accessToken, body: { content: 'x' } });
assert(voiceEdit.status === 400 && voiceEdit.data.error.code === 'chat.media_edit', 'voice messages cannot be edited');
const voiceForward = await api('POST', `/api/messages/${voiceMsg.data.message.id}/forward`, { token: a.accessToken, body: { toChatId: chatCId } });
assert(voiceForward.status === 201 && voiceForward.data.message.voice?.mediaId === uploaded.media.id, 'voice message forwarded with its media');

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
const reactBad = await api('POST', `/api/messages/${msg1.data.message.id}/reactions`, { token: a.accessToken, body: { emoji: 'abc' } });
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
const longMsg = await api('POST', `/api/chats/${chatId}/messages`, { token: a.accessToken, body: { content: 'x'.repeat(4001) } });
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
const cooEv = await wsA.waitFor((e) => e.type === 'message:new' && e.message.authorKind === 'pigeon');
assert(cooEv.message.content.length > 0, 'pigeon coos on acceptance');
const pActive = await wsA.waitFor((e) => e.type === 'pigeon:updated' && e.pigeon && e.pigeon.status === 'active');
assert(pActive.pigeon.name && pActive.pigeon.personality && pActive.pigeon.hunger === 30, 'active pigeon has name, personality, hunger');
assert(typeof pActive.pigeon.stage === 'string', 'active pigeon carries its fixed life stage');

// shared dovecote: list, reserve by swapping, decline, then swap for real
const dc = await api('GET', '/api/dovecote', { token: a.accessToken });
assert(dc.status === 200 && dc.data.pigeons.length >= 3, 'dovecote lists adoptable pigeons');
const candidate = dc.data.pigeons[0];
assert(
  candidate.name && candidate.personality && candidate.style && candidate.stage,
  'dovecote candidate is complete',
);
const activeName = pActive.pigeon.name;
const registryCount = Number(runSql('SELECT COUNT(*) FROM pigeon_registry'));
assert(registryCount >= dc.data.pigeons.length, 'every dovecote candidate is tracked in the registry');
const candidateReg = runSql(`SELECT registry_id FROM dovecote WHERE id = ${candidate.id}`);
const oldReg = runSql(`SELECT registry_id FROM pigeons WHERE chat_id = ${chatId}`);
assert(candidateReg && oldReg, 'dovecote candidates and adopted pigeons have registry entries');
const swapReq = await api('POST', `/api/chats/${chatId}/pigeon`, {
  token: a.accessToken,
  body: { action: 'request', poolId: candidate.id },
});
assert(swapReq.status === 200, 'swap requested');
assert(runSql(`SELECT status FROM pigeon_registry WHERE id = ${candidateReg}`) === 'reserved', 'reserved candidate is tracked as reserved');
const swapPending = await wsB.waitFor(
  (e) => e.type === 'pigeon:updated' && e.pigeon && e.pigeon.status === 'active'
    && e.pigeon.pending && e.pigeon.pending.candidate.id === candidate.id,
);
assert(swapPending.pigeon.pending.replacesActive === true, 'swap keeps the current pigeon while pending');
const dcReserved = await api('GET', '/api/dovecote', { token: b.accessToken });
assert(!dcReserved.data.pigeons.some((p) => p.id === candidate.id), 'reserved pigeon leaves the dovecote');
const swapDecline = await api('POST', `/api/chats/${chatId}/pigeon`, { token: b.accessToken, body: { action: 'decline' } });
assert(swapDecline.status === 200, 'swap declined');
assert(runSql(`SELECT status FROM pigeon_registry WHERE id = ${candidateReg}`) === 'dovecote', 'declined candidate returns to dovecote status');
const dcBack = await api('GET', '/api/dovecote', { token: b.accessToken });
assert(dcBack.data.pigeons.some((p) => p.id === candidate.id), 'declined pigeon returns to the dovecote');
const stillActive = await api('GET', `/api/chats/${chatId}`, { token: a.accessToken });
assert(
  stillActive.data.pigeon.name === activeName && stillActive.data.pigeon.pending === null,
  'declined swap leaves the pigeon untouched',
);
const swapReq2 = await api('POST', `/api/chats/${chatId}/pigeon`, {
  token: a.accessToken,
  body: { action: 'request', poolId: candidate.id },
});
assert(swapReq2.status === 200, 'swap requested again');
const swapAccept = await api('POST', `/api/chats/${chatId}/pigeon`, { token: b.accessToken, body: { action: 'accept' } });
assert(swapAccept.status === 200, 'swap accepted');
const afterSwap = await api('GET', `/api/chats/${chatId}`, { token: a.accessToken });
assert(afterSwap.data.pigeon.name === candidate.name, 'new pigeon moved in');
assert(afterSwap.data.pigeon.stage === candidate.stage, 'life stage follows the pigeon');
const dcAfter = await api('GET', '/api/dovecote', { token: a.accessToken });
assert(
  dcAfter.data.pigeons.some((p) => p.origin === 'returned') && !dcAfter.data.pigeons.some((p) => p.name === activeName),
  'old pigeon is back in the shared dovecote, without the name it had in the chat',
);
assert(runSql(`SELECT status || ':' || origin FROM pigeon_registry WHERE id = ${oldReg}`) === 'dovecote:returned', 'old pigeon keeps its registry entry as returned');
assert(runSql(`SELECT status || ':' || chat_id FROM pigeon_registry WHERE id = ${candidateReg}`) === `adopted:${chatId}`, 'new pigeon is tracked as adopted');
assert(runSql(`SELECT registry_id FROM pigeons WHERE chat_id = ${chatId}`) === candidateReg, 'live pigeon points at its registry entry');
assert(Number(runSql(`SELECT adoptions FROM pigeon_registry WHERE id = ${oldReg}`)) >= 1 && Number(runSql(`SELECT adoptions FROM pigeon_registry WHERE id = ${candidateReg}`)) >= 1, 'adoption counts are tracked');

// backdate last_spoke_at and old coos so the feed "nom" is allowed
// (5 minute gap rule + hourly pigeon message cap)
const setPigeon = (sql) => execSync(`${DB_EXEC} -tAc "${sql}"`, { encoding: 'utf8' }).trim();
setPigeon(`UPDATE messages SET created_at = NOW() - INTERVAL '2 hours' WHERE chat_id = ${chatId} AND author_kind = 'pigeon'`);
setPigeon(`UPDATE pigeons SET last_spoke_at = NOW() - INTERVAL '10 minutes' WHERE chat_id = ${chatId}`);

const feed = await api('POST', `/api/chats/${chatId}/pigeon`, { token: a.accessToken, body: { action: 'feed' } });
assert(feed.status === 200, 'feed pigeon');
const pFed = await wsA.waitFor((e) => e.type === 'pigeon:updated' && e.pigeon && e.pigeon.hunger === 0);
assert(pFed.pigeon.hunger === 0, 'hunger reduced by 40 (clamped to 0)');
const fedMsgId = Number(setPigeon(`SELECT COALESCE(MAX(id), 0) FROM messages WHERE chat_id = ${chatId} AND author_kind = 'pigeon'`));
assert(fedMsgId > cooEv.message.id, 'pigeon sends fed message');

// feeding again right away does not spam messages
const feed2 = await api('POST', `/api/chats/${chatId}/pigeon`, { token: a.accessToken, body: { action: 'feed' } });
assert(feed2.status === 200, 'feed again');
await new Promise((r) => setTimeout(r, 300));
const pigeonMsgsNow = wsB.events.filter((e) => e.type === 'message:new' && e.message.authorKind === 'pigeon' && e.message.id > fedMsgId).length;
assert(pigeonMsgsNow === 0, 'second feed inside 2 minutes sends no extra pigeon message');

// spontaneous coo ticker: make Pip desperate and quiet for hours (and age earlier
// coos out of the hourly cap so the background tick is allowed to speak)
setPigeon(`UPDATE messages SET created_at = NOW() - INTERVAL '2 hours' WHERE chat_id = ${chatId} AND author_kind = 'pigeon'`);
setPigeon(`UPDATE pigeons SET hunger = 90, hunger_updated_at = NOW(), last_spoke_at = NOW() - INTERVAL '3 hours' WHERE chat_id = ${chatId}`);
const tickCoo = await wsB.waitFor((e) => e.type === 'message:new' && e.message.authorKind === 'pigeon' && e.message.id > fedMsgId, 8000);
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

const style = await api('POST', `/api/chats/${chatId}/pigeon`, { token: b.accessToken, body: { action: 'style', style: { color: 'marrone', eyes: 'viola', food: 'biscotto', accessories: ['beanie', 'shoes', 'bogus'] } } });
assert(style.status === 200, 'style updated');
// Match the exact style change: a swap earlier in the test may also have had color 'rosa'.
const pStyled = await wsA.waitFor(
  (e) => e.type === 'pigeon:updated' && e.pigeon
    && e.pigeon.style.color === 'marrone' && e.pigeon.style.food === 'biscotto'
    && e.pigeon.style.accessories.includes('beanie'),
);
assert(JSON.stringify(pStyled.pigeon.style.accessories) === JSON.stringify(['beanie', 'shoes']) && pStyled.pigeon.style.food === 'biscotto', 'style normalised');
assert(runSql(`SELECT color || ':' || food || ':' || COALESCE(accessories, '') FROM pigeon_registry WHERE id = ${candidateReg}`) === 'marrone:biscotto:beanie,shoes', 'registry mirrors style changes');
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
assert(!homeBlocked.data.conversations.some((conv) => conv.chatId === chatId), 'blocked chat hidden from home');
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
