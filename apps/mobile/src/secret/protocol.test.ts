/// <reference types="node" />
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { test } from 'node:test';
import { xchacha20poly1305 } from '@noble/ciphers/chacha.js';
import { x25519 } from '@noble/curves/ed25519.js';
import { hkdf } from '@noble/hashes/hkdf.js';
import { hmac } from '@noble/hashes/hmac.js';
import { sha256, sha512 } from '@noble/hashes/sha2.js';
import { SecretError } from './errors';
import {
  BUCKETS, decryptLetter, deriveChains, encodeFields, encryptLetter, ForwardKeys, fromBase64, generateKeyPair, MAX_JUMP, MAX_SKIPPED,
  openRecord, pad, safetyNumber, sealRecord, sharedSecret, toBase64, unpad, work, type Chains, type ReceiveChain, type Sealed,
  type SendChain,
} from './protocol';

const random = (n: number) => new Uint8Array(crypto.randomBytes(n));
const hex = (s: string) => new Uint8Array(Buffer.from(s.replace(/\s/g, ''), 'hex'));
const toHex = (b: Uint8Array) => Buffer.from(b).toString('hex');
const code = (expected: string) => (err: unknown) => err instanceof SecretError && err.code === expected;
const CHAT = 42;
const fromA = { chatId: CHAT, senderId: 1 };

function pair(): { a: Chains; b: Chains } {
  const [ka, kb] = [generateKeyPair(random), generateKeyPair(random)];
  return { a: deriveChains('requester', ka, kb.publicKey, CHAT), b: deriveChains('accepter', kb, ka.publicKey, CHAT) };
}
function many(chain: SendChain, count: number): Sealed[] {
  const out: Sealed[] = [];
  let next = chain;
  for (let i = 0; i < count; i += 1) {
    const step = encryptLetter(next, fromA, { text: `n${i}`, sentAt: i }, random);
    out.push(step.sealed);
    next = step.chain;
  }
  return out;
}

test('primitives match their published vectors', () => {
  // RFC 7748, 6.1
  const a = hex('77076d0a7318a57d3c16c17251b26645df4c2f87ebc0992ab177fba51db92c2a');
  const bPublic = hex('de9edb7d7b7dc1b4d35b61c2ece435373f8343c85b78674dadfc7e146f882b4f');
  assert.equal(toHex(x25519.getPublicKey(a)), '8520f0098930a754748b7ddcb43ef75a0dbf3a0d26381af4eba4a98eaa9b4e6a');
  assert.equal(toHex(sharedSecret(a, bPublic)), '4a5d9d5ba4ce2de1728e3bf480350f25e07e21c947d19e3376f09b3c1e161742');
  // RFC 5869, A.1
  assert.equal(
    toHex(hkdf(sha256, hex('0b'.repeat(22)), hex('000102030405060708090a0b0c'), hex('f0f1f2f3f4f5f6f7f8f9'), 42)),
    '3cb25f25faacd57a90434f64d0362f2a2d2d0a90cf1a5a4c5db02d56ecc4c5bf34007208d5b887185865',
  );
  // RFC 4231, case 2
  assert.equal(
    toHex(hmac(sha256, new TextEncoder().encode('Jefe'), new TextEncoder().encode('what do ya want for nothing?'))),
    '5bdcc146bf60754e6a042426089575c75a003f089d2739839dec58b964ec3843',
  );
  assert.equal(toHex(sha512(new TextEncoder().encode('abc'))).slice(0, 32), 'ddaf35a193617abacc417349ae204131');
  // draft-irtf-cfrg-xchacha-03, A.3.1
  const sealed = xchacha20poly1305(
    hex('808182838485868788898a8b8c8d8e8f909192939495969798999a9b9c9d9e9f'),
    hex('404142434445464748494a4b4c4d4e4f5051525354555657'),
    hex('50515253c0c1c2c3c4c5c6c7'),
  ).encrypt(new TextEncoder().encode("Ladies and Gentlemen of the class of '99: If I could offer you only one tip for the future, sunscreen would be it."));
  assert.equal(toHex(sealed.subarray(0, 16)), 'bd6d179d3e83d43b9576579493c0e939');
  assert.equal(toHex(sealed.subarray(-16)), 'c0875924c1c7987947deafd8780acf49');
});

test('the key schedule matches an independent implementation in node:crypto', () => {
  const [ka, kb] = [generateKeyPair(random), generateKeyPair(random)];
  const field = (b: Buffer) => Buffer.concat([Buffer.from([0, 0, 0, b.length]), b]);
  const chat = Buffer.alloc(8);
  chat.writeBigUInt64BE(BigInt(CHAT));
  const salt = crypto.createHash('sha256').update(Buffer.concat(
    [Buffer.from('pigeon-secret/v1 salt'), chat, Buffer.from(ka.publicKey), Buffer.from(kb.publicKey)].map(field),
  )).digest();
  const der = (prefix: string, key: Uint8Array) => Buffer.concat([Buffer.from(prefix, 'hex'), key]);
  const shared = crypto.diffieHellman({
    privateKey: crypto.createPrivateKey({ key: der('302e020100300506032b656e04220420', ka.secretKey), format: 'der', type: 'pkcs8' }),
    publicKey: crypto.createPublicKey({ key: der('302a300506032b656e032100', kb.publicKey), format: 'der', type: 'spki' }),
  });
  const chain = (from: string) => {
    const info = Buffer.concat([Buffer.from('pigeon-secret/v1 chain'), Buffer.from(from)].map(field));
    return Buffer.from(crypto.hkdfSync('sha256', shared, salt, info, 32)).toString('hex');
  };
  const a = deriveChains('requester', ka, kb.publicKey, CHAT);
  assert.equal(toHex(a.send.key), chain('requester'));
  assert.equal(toHex(a.receive.key), chain('accepter'));
  const next = encryptLetter(a.send, fromA, { text: 'x', sentAt: 1 }, random).chain;
  assert.equal(toHex(next.key), crypto.createHmac('sha256', Buffer.from(chain('requester'), 'hex')).update(Buffer.from([2])).digest('hex'));
});

test('field encoding is unambiguous', () => {
  assert.notDeepEqual(encodeFields('ab', 'c'), encodeFields('a', 'bc'));
  assert.notDeepEqual(encodeFields('a'), encodeFields('a', ''));
  assert.throws(() => encodeFields(-1));
  assert.throws(() => encodeFields(1.5));
});

test('both directions work and use different keys', () => {
  const { a, b } = pair();
  assert.deepEqual(a.send.key, b.receive.key);
  assert.deepEqual(b.send.key, a.receive.key);
  assert.notDeepEqual(a.send.key, a.receive.key);
  const text = 'Ciao 🕊️ più';
  const one = encryptLetter(a.send, fromA, { text, sentAt: 1_790_000_000_000 }, random);
  assert.deepEqual(decryptLetter(b.receive, fromA, one.sealed).letter, { text, sentAt: 1_790_000_000_000 });
  const two = encryptLetter(b.send, { chatId: CHAT, senderId: 2 }, { text: 'back', sentAt: 2 }, random);
  assert.equal(decryptLetter(a.receive, { chatId: CHAT, senderId: 2 }, two.sealed).letter.text, 'back');
});

test('malformed, low-order and reflected keys are refused', () => {
  const mine = generateKeyPair(random);
  const low = [
    '00'.repeat(32), `01${'00'.repeat(31)}`,
    'e0eb7a7c3b41b8ae1656e3faf19fc46ada098deb9c32b1fd866205165f49b800',
    '5f9c95bca3508c24b1d0b1559c83ef5b04445cc4581c8e86d8224eddd09f1157',
    `ec${'ff'.repeat(30)}7f`, `ed${'ff'.repeat(30)}7f`, `ee${'ff'.repeat(30)}7f`,
  ];
  for (const key of low) for (const top of [0, 0x80]) {
    const point = hex(key).map((v, i) => (i === 31 ? v | top : v));
    assert.throws(() => deriveChains('requester', mine, point, CHAT), code('secret.key_invalid'), key);
  }
  for (const n of [0, 31, 33]) assert.throws(() => deriveChains('requester', mine, new Uint8Array(n).fill(9), CHAT), code('secret.key_invalid'));
  for (const top of [0, 0x80]) {
    const again = mine.publicKey.map((v, i) => (i === 31 ? v | top : v)); // X25519 ignores the top bit
    assert.throws(() => deriveChains('requester', mine, again, CHAT), code('secret.key_invalid'));
  }
});

test('a broken random source stops everything', () => {
  assert.throws(() => generateKeyPair((n) => new Uint8Array(n)), /Random source/);
  assert.throws(() => generateKeyPair(() => new Uint8Array(3).fill(1)), /Random source/);
});

test('out of order, replay, and message keys used once', () => {
  const { a, b } = pair();
  const letters = many(a.send, 5);
  let chain: ReceiveChain = b.receive;
  for (const i of [2, 0, 4, 1, 3]) {
    const out = decryptLetter(chain, fromA, letters[i]);
    assert.equal(out.letter.text, `n${i}`);
    chain = out.chain;
  }
  assert.deepEqual([chain.next, chain.skipped.length, chain.dropped], [5, 0, 0]);
  for (const letter of letters) assert.throws(() => decryptLetter(chain, fromA, letter), code('secret.replayed'));
});

test('any changed field is refused and changes nothing', () => {
  const { a, b } = pair();
  const letters = many(a.send, 4);
  const chain = decryptLetter(b.receive, fromA, letters[1]).chain; // 0 is skipped, 1 read
  const frozen = JSON.stringify(chain, (_, v) => (v instanceof Uint8Array ? toHex(v) : v));
  const flip = (bytes: Uint8Array, at: number) => bytes.map((v, i) => (i === at ? v ^ 1 : v));
  for (const good of [letters[0], letters[2]]) {
    const bad: Array<[Sealed, typeof fromA]> = [
      [{ ...good, nonce: flip(good.nonce, 0) }, fromA],
      [{ ...good, nonce: flip(good.nonce, 23) }, fromA],
      ...[0, 60, good.ciphertext.length - 1].map((at): [Sealed, typeof fromA] => [{ ...good, ciphertext: flip(good.ciphertext, at) }, fromA]),
      [{ ...good, ciphertext: good.ciphertext.subarray(1) }, fromA],
      [{ ...good, nonce: good.nonce.subarray(1) }, fromA],
      [{ ...good, counter: 3 }, fromA],
      [{ ...good, counter: -1 }, fromA],
      [{ ...good, counter: 2 ** 31 }, fromA],
      [good, { ...fromA, chatId: 43 }],
      [good, { ...fromA, senderId: 2 }],
    ];
    for (const [sealed, context] of bad) assert.throws(() => decryptLetter(chain, context, sealed), SecretError);
  }
  assert.equal(JSON.stringify(chain, (_, v) => (v instanceof Uint8Array ? toHex(v) : v)), frozen);
  assert.equal(decryptLetter(chain, fromA, letters[0]).letter.text, 'n0', 'the skipped key survived the attacks');
  assert.throws(() => decryptLetter(b.send as never, fromA, letters[0]), 'the other direction does not open it');
});

test('more than 200 skipped: the newest 200 stay readable, the chat goes on, the jump is bounded', () => {
  const { a, b } = pair();
  const letters = many(a.send, 252);
  const { chain } = decryptLetter(b.receive, fromA, letters[250]);
  assert.deepEqual([chain.skipped.length, chain.dropped], [MAX_SKIPPED, 50]);
  assert.throws(() => decryptLetter(chain, fromA, letters[49]), code('secret.replayed'));
  assert.equal(decryptLetter(chain, fromA, letters[50]).letter.text, 'n50');
  assert.equal(decryptLetter(chain, fromA, letters[251]).letter.text, 'n251');
  const far = { ...letters[0], counter: MAX_JUMP + 1 };
  assert.throws(() => decryptLetter(b.receive, fromA, far), code('secret.too_far_ahead'));
});

test('keys worked out for a junk letter are reused, stay correct, and are erased once passed', () => {
  const { a, b } = pair();
  const letters = many(a.send, 400);
  const junk = (counter: number): Sealed => ({ counter, nonce: random(24), ciphertext: random(144) });
  const ahead = new ForwardKeys();
  let chain: ReceiveChain = b.receive;
  const read = (i: number) => {
    const out = decryptLetter(chain, fromA, letters[i], ahead);
    assert.equal(out.letter.text, `n${i}`);
    chain = out.chain;
  };
  const start = work.chainSteps;
  for (let i = 0; i < 200; i += 1) assert.throws(() => decryptLetter(chain, fromA, junk(MAX_JUMP - i), ahead), code('secret.decrypt_failed'));
  assert.equal(work.chainSteps - start, MAX_JUMP + 1);
  for (const i of [0, 1, 150, 40, 399, 398]) read(i);
  assert.equal(work.chainSteps - start, MAX_JUMP + 1, 'honest letters use the same keys');
  let plain: ReceiveChain = b.receive;
  for (const i of [0, 1, 150, 40, 399, 398]) plain = decryptLetter(plain, fromA, letters[i]).chain;
  assert.deepEqual(chain, plain, 'the chain is the same as without the shortcut');

  const [first] = ahead.reach(chain, chain.next);
  ahead.passed(chain.next);
  assert.ok([...first.messageKey, ...first.nextKey].every((v) => v === 0));
  // Keys of another chain, or of an older state of this one, are never used.
  assert.equal(decryptLetter(b.receive, fromA, letters[3], ahead).letter.text, 'n3');
});

test('padding hides the length inside buckets and is read back strictly', () => {
  const size = (text: string) => pad({ text, sentAt: 0 }).length;
  assert.equal(size('a'), size('a'.repeat(118)));
  assert.equal(size('a'.repeat(119)), 256);
  assert.equal(size('🕊'.repeat(1000)), 4096);
  assert.throws(() => size('a'.repeat(4087)), code('secret.too_long'));
  for (const text of ['', '\0\0', 'x\u0080', '\uFEFFx', 'a'.repeat(118)]) assert.equal(unpad(pad({ text, sentAt: 7 })).text, text);
  assert.equal(unpad(pad({ text: 'a', sentAt: 8.64e15 })).sentAt, 8.64e15);
  for (const sentAt of [8.64e15 + 1, Number.MAX_SAFE_INTEGER]) assert.throws(() => unpad(pad({ text: 'a', sentAt })), code('secret.malformed'));
  const good = pad({ text: 'a', sentAt: 0 });
  for (const bad of [new Uint8Array(128), good.map((v, i) => (i === 0 ? 2 : v)), good.map((v, i) => (i === 127 ? 5 : v)), good.map((v, i) => (i === 9 ? 0xff : v))]) {
    assert.throws(() => unpad(bad), code('secret.malformed'));
  }
  assert.ok(BUCKETS.at(-1)! + 16 <= 8192, 'fits the server limit');
});

test('safety number: 60 digits, same on both sides, different for other keys', () => {
  const [ka, kb] = [generateKeyPair(random).publicKey, generateKeyPair(random).publicKey];
  assert.match(safetyNumber(ka, kb), /^\d{60}$/);
  assert.notEqual(safetyNumber(ka, kb), safetyNumber(ka, generateKeyPair(random).publicKey));
  assert.notEqual(safetyNumber(ka, kb), safetyNumber(kb, ka));
});

test('records open only with their key and under their name', () => {
  const key = random(32);
  const sealed = sealRecord(key, 'one', { text: 'ciao' }, random);
  assert.deepEqual(openRecord(key, 'one', sealed), { text: 'ciao' });
  assert.throws(() => openRecord(key, 'two', sealed));
  assert.throws(() => openRecord(random(32), 'one', sealed));
});

test('base64 accepts one spelling only', () => {
  assert.deepEqual(fromBase64(toBase64(hex('fffefd'))), hex('fffefd'));
  for (const bad of ['__79', 'AB==', 'A', '!!!!', 'AAA', ' AAAA', null, 5]) assert.throws(() => fromBase64(bad), code('secret.malformed'), String(bad));
});
