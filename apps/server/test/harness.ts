// Boots the whole server in this process, against its own schema of a throwaway Postgres.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import pg from 'pg';
import WebSocket from 'ws';

export type Res = { status: number; body: any; headers: Headers };
export type Person = { id: number; name: string; token: string; v2: boolean };
export type Socket = {
  events: any[];
  send: (event: object) => void;
  waitFor: (match: (event: any) => boolean, ms?: number) => Promise<any>;
  close: () => Promise<void>;
  closed: Promise<void>;
  isOpen: () => boolean;
};

export const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
export const MP4 = Buffer.concat([Buffer.from([0, 0, 0, 24]), Buffer.from('ftypisom0000isommp42'), Buffer.alloc(5000, 7)]);

export async function boot(schema: string, env: Record<string, string> = {}) {
  const url = process.env.TEST_DATABASE_URL;
  if (!url) throw new Error('Set TEST_DATABASE_URL to a throwaway database');
  const uploads = await fs.mkdtemp(path.join(os.tmpdir(), `${schema}-`));
  const setup = new pg.Client({ connectionString: url });
  await setup.connect();
  await setup.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE; CREATE SCHEMA ${schema}`);
  await setup.end();
  Object.assign(process.env, {
    DATABASE_URL: `${url}?options=-c%20search_path%3D${schema}`,
    UPLOAD_DIR: uploads,
    JWT_SECRET: 'integration-tests-only-secret-0123456789',
    MEDIA_MIN_FREE_BYTES: '1000000',
    ...env,
  });
  const db = await import('../src/db');
  const { startServer } = await import('../src/server');
  const server = await startServer({ port: 0, host: '127.0.0.1', ticks: false });
  const base = `http://127.0.0.1:${server.port}`;
  const sockets: WebSocket[] = [];

  async function raw(person: Person | null, method: string, route: string, init: { body?: BodyInit; headers?: Record<string, string> } = {}): Promise<Response> {
    return fetch(route.startsWith('http') ? route : `${base}${route}`, {
      method,
      body: init.body,
      ...(init.body instanceof ReadableStream ? { duplex: 'half' } : {}),
      headers: {
        ...(person ? { authorization: `Bearer ${person.token}` } : {}),
        ...(person?.v2 === false ? {} : { 'x-pigeon-client': '2' }),
        ...init.headers,
      },
    });
  }

  async function call(person: Person | null, method: string, route: string, body?: unknown, headers: Record<string, string> = {}): Promise<Res> {
    const res = await raw(person, method, `/api${route}`, {
      body: body === undefined ? undefined : JSON.stringify(body),
      headers: { ...(body === undefined ? {} : { 'content-type': 'application/json' }), ...headers },
    });
    return { status: res.status, headers: res.headers, body: await res.json().catch(() => null) };
  }

  let counter = 0;
  async function person(name: string, opts: { v2?: boolean } = {}): Promise<Person> {
    counter += 1;
    const username = `${name}_${counter}`;
    const res = await call(null, 'POST', '/auth/register', { username, password: 'piccione-123', acceptTerms: true }, { 'x-forwarded-for': `10.0.0.${counter}` });
    assert.equal(res.status, 201, JSON.stringify(res.body));
    // Old enough not to hit the limits for new accounts.
    await db.exec("UPDATE users SET created_at = NOW() - INTERVAL '30 days' WHERE id = $1", [res.body.user.id]);
    return { id: res.body.user.id, name: username, token: res.body.accessToken, v2: opts.v2 ?? true };
  }

  /** An open chat between two people, through the real request flow. */
  async function befriend(a: Person, b: Person): Promise<number> {
    await db.exec('DELETE FROM contact_requests'); // the daily quota is not what these tests are about
    const request = await call(a, 'POST', '/chats/request', { username: b.name, content: 'coo?' });
    assert.equal(request.status, 201, JSON.stringify(request.body));
    assert.equal((await call(b, 'POST', `/chats/${request.body.chatId}/accept`)).status, 200);
    return request.body.chatId;
  }

  async function group(owner: Person, members: Person[], title = 'Stormo'): Promise<number> {
    for (const member of members) await befriend(owner, member);
    const res = await call(owner, 'POST', '/chats/group', { title, usernames: members.map((m) => m.name) });
    assert.equal(res.status, 201, JSON.stringify(res.body));
    return res.body.chatId;
  }

  async function say(who: Person, chatId: number, content: string, extra: object = {}): Promise<any> {
    const res = await call(who, 'POST', `/chats/${chatId}/messages`, { content, ...extra });
    assert.equal(res.status, 201, JSON.stringify(res.body));
    return res.body.message;
  }

  async function upload(who: Person, kind: string, data: Uint8Array, name: string, extra: Record<string, string | Blob> = {}): Promise<Res> {
    const form = new FormData();
    form.append('file', new Blob([data as BlobPart]), name);
    for (const [key, value] of Object.entries(extra)) form.append(key, value);
    const res = await raw(who, 'POST', `/api/media?kind=${kind}`, { body: form });
    return { status: res.status, headers: res.headers, body: await res.json() };
  }

  async function connect(who: Person): Promise<Socket> {
    const ws = new WebSocket(`${base.replace('http', 'ws')}/ws?token=${who.token}${who.v2 ? '&client=2' : ''}`);
    sockets.push(ws);
    const events: any[] = [];
    ws.on('message', (data) => events.push(JSON.parse(String(data))));
    const waitFor = async (match: (event: any) => boolean, ms = 3000) => {
      for (const end = Date.now() + ms; Date.now() < end; await new Promise((r) => setTimeout(r, 10))) {
        const found = events.find(match);
        if (found) return found;
      }
      throw new Error(`event not received; got ${events.map((e) => e.type).join(', ')}`);
    };
    await new Promise((resolve, reject) => ws.once('open', resolve).once('error', reject));
    await waitFor((e) => e.type === 'hello');
    const closed = new Promise<void>((resolve) => ws.once('close', () => resolve()));
    return {
      events, waitFor, closed,
      isOpen: () => ws.readyState === WebSocket.OPEN,
      send: (event) => ws.send(JSON.stringify(event)),
      close: () => { ws.close(); return closed; },
    };
  }

  async function close(): Promise<void> {
    sockets.forEach((ws) => ws.terminate());
    await server.close();
    await db.pool.end();
    await fs.rm(uploads, { recursive: true, force: true });
  }

  return { base, db, uploads, raw, call, person, befriend, group, say, upload, connect, close };
}

export const fails = (res: Res, status: number, code: string) =>
  assert.deepEqual([res.status, res.body?.error?.code], [status, code]);
/** Lets events that should NOT arrive have their chance to. */
export const settle = (ms = 150) => new Promise((resolve) => setTimeout(resolve, ms));
export const files = async (dir: string): Promise<string[]> =>
  (await fs.readdir(dir, { recursive: true, withFileTypes: true })).filter((e) => e.isFile()).map((e) => e.name).sort();
