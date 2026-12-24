/// <reference types="node" />
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { decryptLetter, deriveChains, encryptLetter, generateKeyPair, openRecord, sealRecord } from './protocol';
import { decodeUtf8, encodeUtf8 } from './utf8';

const encoder = new TextEncoder();
const strict = () => new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
const attempt = (run: () => string) => {
  try {
    return run();
  } catch {
    return null; // refused
  }
};
const same = (bytes: Uint8Array) => {
  const expected = attempt(() => strict().decode(bytes));
  assert.equal(attempt(() => decodeUtf8(bytes)), expected, Buffer.from(bytes).toString('hex'));
  return expected !== null;
};
const below = (n: number) => Math.floor(Math.random() * n);

test('encoding gives the bytes of TextEncoder, lone surrogates included', () => {
  for (let point = 0; point <= 0x10ffff; point += 1) {
    const text = String.fromCodePoint(point);
    if (!Buffer.from(encodeUtf8(text)).equals(Buffer.from(encoder.encode(text)))) assert.fail(point.toString(16));
  }
  const kinds = [() => below(0x80), () => below(0x800), () => below(0x10000), () => 0xd800 + below(0x800)];
  for (let i = 0; i < 20_000; i += 1) {
    const text = String.fromCharCode(...Array.from({ length: below(24) }, () => kinds[below(4)]()));
    assert.deepEqual(encodeUtf8(text), encoder.encode(text));
  }
  assert.deepEqual([...encodeUtf8('\ud83d')], [0xef, 0xbf, 0xbd]);
});

test('decoding accepts and refuses exactly what a fatal TextDecoder does', () => {
  // Bytes near every limit, alone and followed by a valid one.
  const edges = [0x00, 0x41, 0x7f, 0x80, 0x8f, 0x90, 0x9f, 0xa0, 0xbf, 0xc0, 0xc1, 0xc2, 0xdf, 0xe0, 0xed, 0xef, 0xf0, 0xf4, 0xf5, 0xff];
  for (const a of edges) for (const b of edges) for (const c of edges) {
    same(Uint8Array.of(a, b, c));
    same(Uint8Array.of(a, b, c, 0x80));
    same(Uint8Array.of(a, b));
  }
  let accepted = 0;
  for (let i = 0; i < 60_000; i += 1) {
    const bytes = i % 2 ? globalThis.crypto.getRandomValues(new Uint8Array(below(6)))
      : encoder.encode(String.fromCodePoint(below(0xd800), 0xe000 + below(0x102000), below(0x80)));
    if (i % 4 === 0) bytes[below(bytes.length)] ^= 1 << below(8); // almost right
    if (same(bytes)) accepted += 1;
  }
  assert.ok(accepted > 10_000 && accepted < 60_000);
  for (const hex of ['c080', 'e08080', 'f0808080', 'eda080', 'edbfbf', 'f4908080', 'e282', '80']) {
    assert.throws(() => decodeUtf8(Buffer.from(hex, 'hex')), TypeError, hex);
  }
  assert.equal(decodeUtf8(encoder.encode('\ufeffcoo')), '\ufeffcoo', 'nothing is dropped');
  const long = '🕊à'.repeat(50_000);
  assert.equal(decodeUtf8(encodeUtf8(long)), long);
  assert.equal(decodeUtf8(encoder.encode(`xx${long}`).subarray(2)), long, 'a view into a larger buffer');
});

test('letters and records work on a device without TextEncoder and TextDecoder', () => {
  const saved = { TextEncoder: globalThis.TextEncoder, TextDecoder: globalThis.TextDecoder };
  const random = (n: number) => globalThis.crypto.getRandomValues(new Uint8Array(n));
  Object.assign(globalThis, { TextEncoder: undefined, TextDecoder: undefined });
  try {
    const [a, b] = [generateKeyPair(random), generateKeyPair(random)];
    const context = { chatId: 1, senderId: 2 };
    const { sealed } = encryptLetter(deriveChains('requester', a, b.publicKey, 1).send, context, { text: 'più 🕊️', sentAt: 5 }, random);
    assert.equal(decryptLetter(deriveChains('accepter', b, a.publicKey, 1).receive, context, sealed).letter.text, 'più 🕊️');
    const key = random(32);
    assert.deepEqual(openRecord(key, 'x', sealRecord(key, 'x', { t: 'è 🕊' }, random)), { t: 'è 🕊' });
  } finally {
    Object.assign(globalThis, saved);
  }
});
