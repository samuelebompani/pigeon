// Uploads, downloads, profile pictures, postcards in flight, notifications, export and stats.
import assert from 'node:assert/strict';
import http from 'node:http';
import { after, test } from 'node:test';
import { boot, fails, files, MP4, PNG, settle } from './harness';

const t = await boot('media_push_test', { MEDIA_QUOTA_BYTES: String(3 * 1024 * 1024) });
const { call, say, person, befriend, group, connect, upload, raw, db } = t;
const push = await import('../src/push');
const { config } = await import('../src/config');
after(t.close);

type Sent = { userId: number; body: string; title: string };
const sent: Sent[] = [];
let answer = 201;
push.setWebSender(async (subscription: any, payload: any) => {
  const data = typeof payload === 'string' ? JSON.parse(payload) : payload;
  sent.push({ userId: subscription.user_id, body: data.body, title: data.title });
  if (answer !== 201) throw Object.assign(new Error('gone'), { statusCode: answer });
  return answer as never;
});
const keys = { p256dh: Buffer.concat([Buffer.from([4]), Buffer.alloc(64, 1)]).toString('base64url'), auth: Buffer.alloc(16, 1).toString('base64url') };
const subscribe = (who: any, endpoint = `https://push.example.com/${who.id}`) => call(who, 'POST', '/push/web/subscription', { endpoint, keys });

test('photos and videos: sent, seen by the partner, streamed in ranges', async () => {
  const [a, b, eve] = [await person('a'), await person('b'), await person('e')];
  const chatId = await befriend(a, b);
  const up = await upload(a, 'video', MP4, 'volo.mp4', { thumb: new Blob([PNG]), width: '640', height: '480', durationMs: '2500' });
  assert.equal(up.status, 201, JSON.stringify(up.body));
  const { media } = up.body;
  assert.deepEqual([media.kind, media.mime, media.width, media.height, media.durationMs, media.sizeBytes], ['video', 'video/mp4', 640, 480, 2500, MP4.length]);
  fails(await call(b, 'POST', `/chats/${chatId}/messages`, { mediaId: media.mediaId }), 400, 'media.invalid'); // not theirs
  assert.equal((await call(a, 'POST', `/chats/${chatId}/messages`, { mediaId: media.mediaId, content: 'guarda' })).status, 201);
  fails(await call(a, 'POST', `/chats/${chatId}/messages`, { mediaId: media.mediaId }), 400, 'media.invalid'); // once only

  const seen = (await call(b, 'GET', `/chats/${chatId}`)).body.messages.at(-1).media;
  const whole = await raw(null, 'GET', seen.url);
  assert.deepEqual(Buffer.from(await whole.arrayBuffer()), MP4);
  assert.equal(whole.headers.get('accept-ranges'), 'bytes');
  const part = await raw(null, 'GET', seen.url, { headers: { range: 'bytes=10-19' } });
  assert.equal(part.status, 206);
  assert.equal(part.headers.get('content-range'), `bytes 10-19/${MP4.length}`);
  assert.deepEqual(Buffer.from(await part.arrayBuffer()), MP4.subarray(10, 20));
  const tail = await raw(null, 'GET', seen.url, { headers: { range: 'bytes=-5' } });
  assert.equal((await tail.arrayBuffer()).byteLength, 5);
  assert.equal((await raw(null, 'GET', seen.url, { headers: { range: 'bytes=999999-' } })).status, 416);
  assert.deepEqual(Buffer.from(await (await raw(null, 'GET', seen.thumbUrl)).arrayBuffer()), PNG);
  assert.equal((await raw(null, 'GET', seen.url.replace(/sig=.{4}/, 'sig=aaaa'))).status, 401);
  assert.equal((await raw(null, 'GET', seen.url.replace(/v=\d+/, `v=${eve.id}`))).status, 401);

  const gallery = await call(b, 'GET', `/chats/${chatId}/media?kind=video`);
  assert.equal(gallery.body.messages.length, 1);
  assert.equal(gallery.body.hasMore, false);
  assert.equal((await call(b, 'GET', `/chats/${chatId}/media?kind=image`)).body.messages.length, 0);
  assert.equal((await call(b, 'GET', `/chats/${chatId}/media?kind=boh`)).status, 400);
});

test('uploads are checked by content, size and shape, and leave nothing behind', async () => {
  const a = await person('a');
  const before = await files(t.uploads);
  const html = Buffer.from('<html><script>alert(1)</script></html>');
  const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"/>');
  for (const [kind, data] of [['image', html], ['image', svg], ['video', PNG], ['image', MP4], ['avatar', MP4]] as Array<[string, Buffer]>) {
    fails(await upload(a, kind, data, 'x.png'), 415, 'media.unsupported');
  }
  fails(await upload(a, 'image', PNG, 'x.png', { thumb: new Blob([html as BlobPart]) }), 415, 'media.unsupported');
  fails(await upload(a, 'image', PNG, 'x.png', { thumb: new Blob([PNG, Buffer.alloc(520 * 1024)] as BlobPart[]) }), 413, 'media.too_large');
  fails(await upload(a, 'boh', PNG, 'x.png'), 400, 'media.invalid');
  fails(await upload(a, 'image', Buffer.alloc(0), 'x.png'), 400, 'media.invalid');
  fails(await upload(a, 'image', PNG, 'x.png', { width: 'largo' }), 400, 'media.invalid');
  fails(await upload(a, 'avatar', Buffer.concat([PNG, Buffer.alloc(5 * 1024 * 1024)]), 'x.png'), 413, 'media.too_large');
  const broken = await raw(a, 'POST', '/api/media?kind=image', { body: '--b\r\nnope', headers: { 'content-type': 'multipart/form-data; boundary=b' } });
  assert.equal(broken.status, 400);
  assert.equal((await raw(a, 'POST', '/api/media?kind=image', { body: '{}', headers: { 'content-type': 'application/json' } })).status, 400);
  assert.deepEqual(await files(t.uploads), before);
});

test('a refused upload on a slow line still gets its answer, and the connection survives', async () => {
  const agent = new http.Agent({ keepAlive: true, maxSockets: 1 });
  const slowPost = (route: string, chunks: number) => new Promise<{ status?: number; reused: boolean }>((resolve, reject) => {
    const req = http.request(`${t.base}${route}`, {
      agent, method: 'POST',
      headers: { authorization: 'Bearer scaduto', 'content-type': 'multipart/form-data; boundary=b', 'content-length': chunks * 70_000 },
    }, (res) => { res.resume(); res.on('end', () => resolve({ status: res.statusCode, reused: req.reusedSocket })); });
    req.on('error', reject);
    void (async () => {
      for (let i = 0; i < chunks; i += 1) { req.write(Buffer.alloc(70_000)); await settle(150); }
      req.end();
    })();
  });
  assert.equal((await slowPost('/api/chats/1/messages', 8)).status, 413);
  assert.equal((await slowPost('/api/media?kind=image', 8)).status, 401);
  await settle(700);
  assert.deepEqual(await slowPost('/api/media?kind=image', 1), { status: 401, reused: true });
  agent.destroy();
});

test('an uploaded web page is only ever a download', async () => {
  const [a, b] = [await person('a'), await person('b')];
  const chatId = await befriend(a, b);
  const { body: { media } } = await upload(a, 'file', Buffer.from('<script>alert(1)</script>'), '../../pagina "strana"\r\nx: y è.html');
  await call(a, 'POST', `/chats/${chatId}/messages`, { mediaId: media.mediaId });
  const res = await raw(null, 'GET', media.url);
  assert.equal(res.headers.get('content-type'), 'application/octet-stream');
  assert.match(res.headers.get('content-disposition') ?? '', /^attachment; filename=/);
  assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
  assert.match(res.headers.get('content-security-policy') ?? '', /sandbox/);
  assert.ok(!media.fileName.includes('/') && !media.fileName.includes('\n'));
});

test('quota, full disk and parallel uploads', async () => {
  const a = await person('a');
  const big = Buffer.alloc(1024 * 1024, 1);
  const results = await Promise.all([1, 2, 3, 4].map((n) => upload(a, 'file', big, `${n}.bin`)));
  assert.ok(results.filter((r) => r.status === 201).length <= 2, 'parallel uploads must not jump the quota');
  assert.ok(results.every((r) => r.status === 201 || r.body.error.code === 'media.quota_exceeded'));
  while ((await upload(a, 'file', big, 'x.bin')).status === 201);
  fails(await upload(a, 'file', big, 'x.bin'), 413, 'media.quota_exceeded');
  const b = await person('b');
  const minimum = config.mediaMinFreeBytes;
  config.mediaMinFreeBytes = Number.MAX_SAFE_INTEGER;
  try { fails(await upload(b, 'image', PNG, 'x.png'), 507, 'media.disk_full'); } finally { config.mediaMinFreeBytes = minimum; }
});

test('deleting a message deletes its file, unless it was forwarded', async () => {
  const [a, b, c] = [await person('a'), await person('b'), await person('c')];
  const [ab, ac] = [await befriend(a, b), await befriend(a, c)];
  const one = (await upload(a, 'image', PNG, '1.png')).body.media;
  const { body: { message } } = await call(a, 'POST', `/chats/${ab}/messages`, { mediaId: one.mediaId });
  const copy = (await call(a, 'POST', `/messages/${message.id}/forward`, { toChatId: ac })).body.message;
  await call(a, 'DELETE', `/messages/${message.id}`);
  assert.equal((await raw(null, 'GET', one.url)).status, 200);
  const count = (await files(t.uploads)).length;
  await call(a, 'DELETE', `/messages/${copy.id}`);
  assert.equal((await files(t.uploads)).length, count - 1);
});

test('voice notes still work', async () => {
  const [a, b] = [await person('a'), await person('b')];
  const chatId = await befriend(a, b);
  const form = new FormData();
  form.append('file', new Blob([Buffer.alloc(900, 3)], { type: 'audio/webm;codecs=opus' }), 'v.webm');
  form.append('durationMs', '1500');
  const res = await raw(a, 'POST', '/api/media/voice', { body: form });
  assert.equal(res.status, 201);
  const { media } = (await res.json()) as any;
  const message = (await call(a, 'POST', `/chats/${chatId}/messages`, { voiceId: media.id })).body.message;
  assert.equal(message.voice.durationMs, 1500);
  assert.equal((await raw(null, 'GET', message.voice.url)).headers.get('content-type'), 'audio/webm');
  fails(await call(a, 'POST', `/chats/${chatId}/messages`, { mediaId: media.id }), 400, 'media.invalid');
});

test('profile: display name, bio, theme and picture', async () => {
  const [a, b] = [await person('a'), await person('b')];
  await befriend(a, b);
  const { body: { media } } = await upload(a, 'avatar', PNG, 'io.png');
  const res = await call(a, 'PATCH', '/me', { displayName: ' Ada\u202e  P. ', bio: 'coo', theme: 'dark', avatarMediaId: media.mediaId });
  assert.deepEqual([res.body.user.displayName, res.body.user.bio, res.body.user.theme], ['Ada P.', 'coo', 'dark']);
  const { partner } = (await call(b, 'GET', '/home')).body.conversations[0];
  assert.equal(partner.displayName, 'Ada P.');
  assert.equal((await raw(null, 'GET', partner.avatarUrl)).status, 200);
  assert.equal((await call(b, 'PATCH', '/me', { avatarMediaId: media.mediaId })).status, 400);
  assert.equal((await call(a, 'PATCH', '/me', { displayName: 'x'.repeat(41) })).status, 400);
  assert.equal((await call(a, 'PATCH', '/me', { avatarMediaId: null, displayName: null })).body.user.avatarUrl, null);
  assert.equal((await raw(null, 'GET', partner.avatarUrl)).status, 404);
});

test('text, photo and postcard feed the real pigeon', async () => {
  const [a, b] = [await person('a'), await person('b')];
  const chatId = await befriend(a, b);
  fails(await call(a, 'POST', `/chats/${chatId}/messages`, { content: 'ciao', postcard: { design: 'sea', flightSeconds: 600 } }), 409, 'postcard.no_pigeon');
  await db.exec(`INSERT INTO pigeons (chat_id, status, requested_by, name, personality) VALUES ($1, 'active', $2, 'Gino', 'lazy')`, [chatId, a.id]);
  const xp = async () => (await db.query<{ xp: number }>('SELECT xp FROM pigeons WHERE chat_id = $1', [chatId]))[0].xp;
  await say(a, chatId, 'ciao Gino');
  const photo = (await upload(b, 'image', PNG, 'p.png')).body.media;
  assert.equal((await call(b, 'POST', `/chats/${chatId}/messages`, { mediaId: photo.mediaId })).status, 201);
  await settle(300);
  const chatted = await xp();
  assert.ok(chatted > 0, 'chatting gives experience');
});

test('a postcard in flight says nothing to anybody but its author', async () => {
  const { runPostcardTick } = await import('../src/postcards');
  const [a, b, c] = [await person('a'), await person('b'), await person('c')];
  const chatId = await befriend(a, b);
  const other = await befriend(b, c);
  await db.exec(`INSERT INTO pigeons (chat_id, status, requested_by, name, personality) VALUES ($1, 'active', $2, 'Gino', 'lazy')`, [chatId, a.id]);
  await subscribe(b);
  const socket = await connect(b);
  sent.length = 0;
  const res = await call(a, 'POST', `/chats/${chatId}/messages`, { content: 'ti aspetto a Trieste', postcard: { design: 'sea', flightSeconds: 600 } });
  assert.equal(res.status, 201, JSON.stringify(res.body));
  const { id } = res.body.message;
  assert.equal(res.body.message.content, 'ti aspetto a Trieste');
  const event = await socket.waitFor((e) => e.type === 'message:new' && e.message.id === id);
  assert.equal(event.message.content, '');
  assert.equal(event.message.postcard.landed, false);

  await say(b, chatId, 'cosa sarà?', { replyToId: id });
  await call(b, 'POST', `/messages/${id}/bookmark`);
  await call(b, 'POST', `/chats/${chatId}/pin`, { messageId: id });
  fails(await call(b, 'POST', `/messages/${id}/forward`, { toChatId: other }), 409, 'postcard.in_flight');
  const old = { ...b, v2: false };
  for (const who of [b, old]) {
    for (const route of ['/home', `/chats/${chatId}`, `/chats/${chatId}/messages`, `/chats/${chatId}/search?q=Trieste`, '/search/messages?q=Trieste', '/me/bookmarks', '/me/export']) {
      const view = await call(who, 'GET', route);
      assert.equal(view.status, 200, route);
      assert.ok(!JSON.stringify(view.body).includes('Trieste'), `${route} leaks the postcard`);
    }
  }
  await settle();
  assert.ok(sent.length > 0 && !JSON.stringify(sent).includes('Trieste'), 'push leaks the postcard');
  assert.ok(!JSON.stringify(socket.events).includes('Trieste'), 'an event leaks the postcard');
  assert.equal((await call(a, 'GET', '/search/messages?q=Trieste')).body.results.length, 1);

  await db.exec("UPDATE postcards SET arrives_at = NOW() - INTERVAL '1 second' WHERE message_id = $1", [id]);
  sent.length = 0;
  await runPostcardTick();
  assert.equal((await socket.waitFor((e) => e.type === 'postcard:landed')).message.content, 'ti aspetto a Trieste');
  await settle();
  assert.deepEqual(sent.map((s) => [s.userId, s.body]), [[b.id, '📮 Volo finito! C\'è una cartolina per te.']]);
  assert.equal((await call(b, 'GET', '/search/messages?q=Trieste')).body.results.length, 1);
});

test('web push: real VAPID keys, endpoints checked, dead ones dropped', async () => {
  const [a, b] = [await person('a'), await person('b')];
  const chatId = await befriend(a, b);
  const { body: { publicKey } } = await call(a, 'GET', '/push/web/key');
  assert.equal(Buffer.from(publicKey, 'base64url').length, 65);
  assert.equal((await push.vapidKeys()).publicKey, publicKey);
  for (const bad of ['http://push.example.com/x', 'https://127.0.0.1/x', 'https://localhost/x', 'https://[::1]/x', 'https://10.0.0.1/', 'https://db:5432/', 'https://169.254.169.254/latest', 'https://push.example.com:8443/x', 'boh']) {
    fails(await subscribe(b, bad), 400, 'push.endpoint_invalid');
  }
  assert.equal((await call(b, 'POST', '/push/web/subscription', { endpoint: 'https://push.example.com/b', keys: { p256dh: 'x', auth: 'y' } })).status, 400);
  assert.equal((await subscribe(b)).status, 200);
  const next = async (action: () => Promise<unknown>) => { sent.length = 0; await action(); await settle(); return sent.filter((s) => s.userId === b.id); };
  assert.deepEqual((await next(() => say(a, chatId, 'ciao'))).map((s) => s.body), ['ciao']);

  await call(b, 'PATCH', `/chats/${chatId}/settings`, { mutedUntil: '2099-01-01T00:00:00Z' });
  assert.equal((await next(() => say(a, chatId, 'muto'))).length, 0);
  await call(b, 'PATCH', `/chats/${chatId}/settings`, { mutedUntil: null });
  await call(b, 'PATCH', '/me', { notifyMessages: false });
  assert.equal((await next(() => say(a, chatId, 'spento'))).length, 0);
  await call(b, 'PATCH', '/me', { notifyMessages: true });

  answer = 410;
  assert.equal((await next(() => say(a, chatId, 'morto'))).length, 1);
  answer = 201;
  assert.equal((await next(() => say(a, chatId, 'nessuno'))).length, 0);
  assert.equal((await db.query('SELECT 1 FROM web_push_subscriptions WHERE user_id = $1', [b.id])).length, 0);
});

test('a mention gets through a muted group', async () => {
  const [a, b] = [await person('a'), await person('b')];
  const chatId = await group(a, [b], 'Tetto');
  await subscribe(b);
  await call(b, 'PATCH', `/chats/${chatId}/settings`, { mutedUntil: '2099-01-01T00:00:00Z' });
  sent.length = 0;
  await say(a, chatId, 'chiacchiere');
  await say(a, chatId, 'tocca a te', { mentions: [b.id] });
  await settle();
  assert.deepEqual(sent.map((s) => [s.title, s.body]), [['Tetto', `${a.name}: tocca a te`]]);
});

test('logging out silences the browser', async () => {
  const [a, b] = [await person('a'), await person('b')];
  const login = await call(null, 'POST', '/auth/login', { identifier: b.name, username: b.name, password: 'piccione-123' });
  assert.equal(login.status, 200, JSON.stringify(login.body));
  const device = { ...b, token: login.body.accessToken };
  await subscribe(device);
  assert.equal((await db.query('SELECT 1 FROM web_push_subscriptions WHERE user_id = $1', [b.id])).length, 1);
  await call(device, 'POST', '/auth/logout', { refreshToken: login.body.refreshToken });
  const chatId = await befriend(a, b);
  sent.length = 0;
  await say(a, chatId, 'ci sei?');
  await settle();
  assert.equal(sent.filter((s) => s.userId === b.id).length, 0);
});

test('export has everything of mine; admin stats are for admins and count people only', async () => {
  const [a, b] = [await person('a'), await person('b')];
  const chatId = await group(a, [b], 'Esporto');
  const photo = (await upload(a, 'file', Buffer.from('pdf'), 'conto.pdf')).body.media;
  await call(a, 'POST', `/chats/${chatId}/messages`, { mediaId: photo.mediaId, content: 'il conto' });
  const poll = await call(a, 'POST', `/chats/${chatId}/messages`, { poll: { question: 'Paghi?', options: ['si', 'no'] } });
  await call(a, 'POST', `/messages/${poll.body.message.id}/vote`, { options: [1] });
  await say(b, chatId, 'parole di b');
  const { body } = await call(a, 'GET', '/me/export');
  const text = JSON.stringify(body);
  for (const expected of ['il conto', 'conto.pdf', 'Paghi?', 'Esporto']) assert.ok(text.includes(expected), expected);
  assert.ok(!text.includes('parole di b'));
  assert.deepEqual(body.pollVotes, [{ question: 'Paghi?', choice: 'no' }]);

  fails(await call(a, 'GET', '/admin/stats'), 403, 'admin.required');
  await db.exec('UPDATE users SET is_admin = TRUE WHERE id = $1', [a.id]);
  const stats = await call(a, 'GET', '/admin/stats');
  assert.equal(stats.status, 200, JSON.stringify(stats.body));
  const [{ people, total }] = await db.query<{ people: number; total: number }>(
    "SELECT COUNT(*) FILTER (WHERE author_kind = 'user')::int AS people, COUNT(*) FILTER (WHERE author_kind <> 'system')::int AS total FROM messages");
  assert.equal(stats.body.messages.human, people);
  assert.equal(stats.body.messages.total, total);
  assert.ok(stats.body.groups.total >= 1 && stats.body.media.files >= 1);
});
