// The cryptographic protocol of secret chats, version 1. Pure functions: no storage, no network, no clock.
// README.md in this folder describes the same thing in words; change both together, and bump VERSION.
import { xchacha20poly1305 } from '@noble/ciphers/chacha.js';
import { x25519 } from '@noble/curves/ed25519.js';
import { expand, extract } from '@noble/hashes/hkdf.js';
import { hmac } from '@noble/hashes/hmac.js';
import { sha256, sha512 } from '@noble/hashes/sha2.js';
import { SecretError } from './errors';

const VERSION = 'pigeon-secret/v1';
export const KEY_BYTES = 32;
export const NONCE_BYTES = 24;
const TAG_BYTES = 16;
export const MAX_TEXT_CHARS = 1000;
/** Keys kept for letters that have not arrived. The oldest are dropped first. */
export const MAX_SKIPPED = 200;
/** How far one letter may move the chain. Bounds the work a forged counter can cause. */
export const MAX_JUMP = 2000;
/** The last moment a JavaScript Date can hold. Anything later makes date formatting throw. */
const MAX_DATE = 8.64e15;
/** The server stores counters as 32-bit integers. */
const MAX_COUNTER = 2_147_483_647;
/** A 1000-character text is at most 4000 bytes; with 10 bytes of framing it fits the last one. */
export const BUCKETS = [128, 256, 512, 1024, 2048, 4096] as const;

/** Must be a cryptographically secure source. */
export type RandomBytes = (length: number) => Uint8Array;
export type Role = 'requester' | 'accepter';
export type KeyPair = { secretKey: Uint8Array; publicKey: Uint8Array };
export type SendChain = { key: Uint8Array; next: number };
export type ReceiveChain = {
  key: Uint8Array;
  next: number;
  /** Message keys of letters that were jumped over, oldest first. */
  skipped: ReadonlyArray<readonly [counter: number, key: Uint8Array]>;
  /** Letters whose key had to be dropped: they can never be read. */
  dropped: number;
};
export type Chains = { send: SendChain; receive: ReceiveChain };
export type Sealed = { counter: number; nonce: Uint8Array; ciphertext: Uint8Array };
/** What binds a letter to its place. The counter is added from the letter itself. */
export type Context = { chatId: number; senderId: number };
export type Letter = { text: string; sentAt: number };

const utf8 = (text: string) => new TextEncoder().encode(text);

function u64(value: number): Uint8Array {
  if (!Number.isSafeInteger(value) || value < 0) throw new SecretError('secret.malformed');
  const out = new Uint8Array(8);
  new DataView(out.buffer).setUint32(0, Math.floor(value / 2 ** 32));
  new DataView(out.buffer).setUint32(4, value % 2 ** 32);
  return out;
}

/** Every field is preceded by its length, so two different lists can never give the same bytes. */
export function encodeFields(...fields: Array<string | number | Uint8Array>): Uint8Array {
  const parts = fields.map((f) => (typeof f === 'string' ? utf8(f) : typeof f === 'number' ? u64(f) : f));
  const out = new Uint8Array(parts.reduce((n, p) => n + 4 + p.length, 0));
  let at = 0;
  for (const part of parts) {
    new DataView(out.buffer).setUint32(at, part.length);
    out.set(part, at + 4);
    at += 4 + part.length;
  }
  return out;
}

export function equalBytes(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) diff |= a[i] ^ b[i];
  return diff === 0;
}

const isZero = (bytes: Uint8Array) => equalBytes(bytes, new Uint8Array(bytes.length));

/** A broken random source must stop everything instead of producing a guessable key. */
export function strongRandom(random: RandomBytes, length: number): Uint8Array {
  const bytes = random(length);
  if (!(bytes instanceof Uint8Array) || bytes.length !== length || isZero(bytes)) throw new Error('Random source failed');
  return Uint8Array.from(bytes);
}

export function generateKeyPair(random: RandomBytes): KeyPair {
  const secretKey = strongRandom(random, KEY_BYTES);
  return { secretKey, publicKey: x25519.getPublicKey(secretKey) };
}

/** X25519 that refuses malformed and low-order keys, which would give a secret everybody knows. */
export function sharedSecret(secretKey: Uint8Array, theirPublicKey: Uint8Array): Uint8Array {
  if (secretKey.length !== KEY_BYTES || theirPublicKey.length !== KEY_BYTES) throw new SecretError('secret.key_invalid');
  let shared: Uint8Array;
  try {
    shared = x25519.getSharedSecret(secretKey, theirPublicKey);
  } catch {
    throw new SecretError('secret.key_invalid');
  }
  if (isZero(shared)) throw new SecretError('secret.key_invalid');
  return shared;
}

/** Both sides call this once and then erase their private key: keeping it would undo forward secrecy. */
export function deriveChains(role: Role, mine: KeyPair, theirPublicKey: Uint8Array, chatId: number): Chains {
  // Our own key coming back. X25519 ignores the top bit of a public key, so the comparison must too.
  const theirs = Uint8Array.from(theirPublicKey);
  if (theirs.length === KEY_BYTES) theirs[31] &= 0x7f;
  if (equalBytes(mine.publicKey, theirs)) throw new SecretError('secret.key_invalid');
  const shared = sharedSecret(mine.secretKey, theirPublicKey);
  const [requester, accepter] = role === 'requester' ? [mine.publicKey, theirPublicKey] : [theirPublicKey, mine.publicKey];
  const root = extract(sha256, shared, sha256(encodeFields(`${VERSION} salt`, chatId, requester, accepter)));
  const chain = (from: Role) => expand(sha256, root, encodeFields(`${VERSION} chain`, from), KEY_BYTES);
  const chains: Chains = {
    send: { key: chain(role), next: 0 },
    receive: { key: chain(role === 'requester' ? 'accepter' : 'requester'), next: 0, skipped: [], dropped: 0 },
  };
  shared.fill(0);
  root.fill(0);
  return chains;
}

type Step = { messageKey: Uint8Array; nextKey: Uint8Array };
/** How many steps were ever made. Tests use it to bound the work a stranger's letter can cause. */
export const work = { chainSteps: 0 };

function step(chainKey: Uint8Array): Step {
  work.chainSteps += 1;
  return { messageKey: hmac(sha256, chainKey, Uint8Array.of(1)), nextKey: hmac(sha256, chainKey, Uint8Array.of(2)) };
}

/**
 * Keys ahead of a chain, worked out for a letter that then did not open, kept so that the next letter does not
 * pay for them again. Memory only. They follow from the chain key the device holds anyway, so they reveal
 * nothing new; whatever the chain has passed is erased.
 */
export class ForwardKeys {
  private next = 0;
  private key: Uint8Array | null = null;
  private steps: Step[] = [];

  /** The steps from the chain's position up to and including `counter`. */
  reach(chain: ReceiveChain, counter: number): readonly Step[] {
    if (!this.key || this.next !== chain.next || !equalBytes(this.key, chain.key)) {
      this.clear();
      this.next = chain.next;
      this.key = Uint8Array.from(chain.key);
    }
    while (this.steps.length <= counter - this.next) this.steps.push(step(this.steps.at(-1)?.nextKey ?? this.key));
    return this.steps.slice(0, counter - this.next + 1);
  }

  /** The chain moved past `counter`. */
  passed(counter: number): void {
    const gone = this.steps.splice(0, counter - this.next + 1);
    this.key?.fill(0);
    this.key = Uint8Array.from(gone[gone.length - 1].nextKey);
    this.next = counter + 1;
    erase(gone);
  }

  clear(): void {
    erase(this.steps);
    this.key?.fill(0);
    this.key = null;
    this.steps = [];
  }
}

function erase(steps: Step[]): void {
  for (const { messageKey, nextKey } of steps) {
    messageKey.fill(0);
    nextKey.fill(0);
  }
}

const associatedData = (context: Context, counter: number) =>
  encodeFields(`${VERSION} letter`, context.chatId, context.senderId, counter);

/** version (1) | sentAt (8) | text | 0x80 | zeros up to the bucket size. */
export function pad(letter: Letter): Uint8Array {
  const text = utf8(letter.text);
  const size = BUCKETS.find((bucket) => bucket >= text.length + 10);
  if (!size) throw new SecretError('secret.too_long');
  const out = new Uint8Array(size);
  out[0] = 1;
  out.set(u64(letter.sentAt), 1);
  out.set(text, 9);
  out[9 + text.length] = 0x80;
  return out;
}

export function unpad(padded: Uint8Array): Letter {
  let end = padded.length - 1;
  while (end > 8 && padded[end] === 0) end -= 1;
  if (padded[0] !== 1 || end < 9 || padded[end] !== 0x80) throw new SecretError('secret.malformed');
  const view = new DataView(padded.buffer, padded.byteOffset, padded.length);
  const sentAt = view.getUint32(1) * 2 ** 32 + view.getUint32(5);
  if (sentAt > MAX_DATE) throw new SecretError('secret.malformed');
  try {
    return { text: new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(padded.subarray(9, end)), sentAt };
  } catch {
    throw new SecretError('secret.malformed');
  }
}

/** The returned chain must be saved before the letter leaves the device. */
export function encryptLetter(chain: SendChain, context: Context, letter: Letter, random: RandomBytes): { chain: SendChain; sealed: Sealed } {
  if (chain.next > MAX_COUNTER) throw new SecretError('secret.exhausted');
  const padded = pad(letter);
  const nonce = strongRandom(random, NONCE_BYTES);
  const { messageKey, nextKey } = step(chain.key);
  const ciphertext = xchacha20poly1305(messageKey, nonce, associatedData(context, chain.next)).encrypt(padded);
  messageKey.fill(0);
  padded.fill(0);
  return { chain: { key: nextKey, next: chain.next + 1 }, sealed: { counter: chain.next, nonce, ciphertext } };
}

/** Never touches `chain`: when it throws, nothing has changed. Pass the same `ahead` for letters handled together. */
export function decryptLetter(chain: ReceiveChain, context: Context, sealed: Sealed, ahead = new ForwardKeys()): { chain: ReceiveChain; letter: Letter } {
  const { counter, nonce, ciphertext } = sealed;
  if (!Number.isInteger(counter) || counter < 0 || counter > MAX_COUNTER) throw new SecretError('secret.malformed');
  if (nonce.length !== NONCE_BYTES || !BUCKETS.some((size) => size + TAG_BYTES === ciphertext.length)) {
    throw new SecretError('secret.malformed');
  }
  const open = (key: Uint8Array): Letter => {
    let padded: Uint8Array;
    try {
      padded = xchacha20poly1305(key, nonce, associatedData(context, counter)).decrypt(ciphertext);
    } catch {
      throw new SecretError('secret.decrypt_failed');
    }
    return unpad(padded);
  };

  if (counter < chain.next) {
    const late = chain.skipped.find(([n]) => n === counter);
    if (!late) throw new SecretError('secret.replayed');
    const letter = open(late[1]);
    return { chain: { ...chain, skipped: chain.skipped.filter((entry) => entry !== late) }, letter };
  }
  if (counter - chain.next > MAX_JUMP) throw new SecretError('secret.too_far_ahead');

  const steps = ahead.reach(chain, counter);
  const { messageKey, nextKey } = steps[steps.length - 1];
  const letter = open(messageKey);
  // Copies, because `ahead` erases its own.
  const key = Uint8Array.from(nextKey);
  const skipped = [
    ...chain.skipped,
    ...steps.slice(0, -1).map((s, i) => [chain.next + i, Uint8Array.from(s.messageKey)] as const),
  ];
  ahead.passed(counter);
  const surplus = Math.max(0, skipped.length - MAX_SKIPPED);
  return {
    chain: { key, next: counter + 1, skipped: skipped.slice(surplus), dropped: chain.dropped + surplus },
    letter,
  };
}

/** 60 digits both people can read to each other. The same on both devices only if they hold the same two keys. */
export function safetyNumber(requesterKey: Uint8Array, accepterKey: Uint8Array): string {
  if (requesterKey.length !== KEY_BYTES || accepterKey.length !== KEY_BYTES) throw new SecretError('secret.key_invalid');
  const hash = sha512(encodeFields(`${VERSION} safety number`, requesterKey, accepterKey));
  let digits = '';
  for (let group = 0; group < 12; group += 1) {
    let value = 0;
    for (let i = 0; i < 5; i += 1) value = value * 256 + hash[group * 5 + i];
    digits += String(value % 100_000).padStart(5, '0');
  }
  return digits;
}

// --- Encryption of this device's own records -----------------------------------------------------------
// Everything written to the local database is sealed with a key that lives in the vault, so erasing that one
// key erases the chat, whatever the database leaves behind on disk. `name` stops records from being swapped.
export function sealRecord(key: Uint8Array, name: string, value: unknown, random: RandomBytes): Uint8Array {
  const nonce = strongRandom(random, NONCE_BYTES);
  const body = xchacha20poly1305(key, nonce, encodeFields(`${VERSION} record`, name)).encrypt(utf8(JSON.stringify(value)));
  const out = new Uint8Array(nonce.length + body.length);
  out.set(nonce);
  out.set(body, nonce.length);
  return out;
}

export function openRecord<T>(key: Uint8Array, name: string, sealed: Uint8Array): T {
  const plain = xchacha20poly1305(key, sealed.subarray(0, NONCE_BYTES), encodeFields(`${VERSION} record`, name))
    .decrypt(sealed.subarray(NONCE_BYTES));
  return JSON.parse(new TextDecoder().decode(plain)) as T;
}

// --- Base64, in the one spelling the server stores --------------------------------------------------------
export function toBase64(bytes: Uint8Array): string {
  let raw = '';
  for (let i = 0; i < bytes.length; i += 1) raw += String.fromCharCode(bytes[i]);
  return btoa(raw);
}

export function fromBase64(value: unknown): Uint8Array {
  try {
    if (typeof value !== 'string') throw new Error();
    const raw = atob(value);
    if (btoa(raw) !== value) throw new Error();
    return Uint8Array.from(raw, (c) => c.charCodeAt(0));
  } catch {
    throw new SecretError('secret.malformed');
  }
}
