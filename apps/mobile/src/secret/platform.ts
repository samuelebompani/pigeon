// What the secret chats need from the outside world. Real versions are in adapters.ts and create.ts.
import type { SecretChatInfo, SecretEnvelope } from '@pigeon/shared';
import type { RandomBytes } from './protocol';

/** Small secrets, in the best protection the device has. Every method must reject when it did not work. */
export interface KeyVault {
  get(name: string): Promise<string | null>;
  set(name: string, value: string): Promise<void>;
  remove(name: string): Promise<void>;
}

/** Sealed records. `set` and `remove` must reject unless the change is really there when read back. */
export interface RecordStore {
  get(key: string): Promise<string | null>;
  set(key: string, value: string): Promise<void>;
  remove(key: string): Promise<void>;
  entries(prefix: string): Promise<Array<[string, string]>>;
}

/** Runs tasks with the same name one at a time, across browser tabs when there can be several. */
export interface Locks {
  run<T>(name: string, task: () => Promise<T>): Promise<T>;
}

/** Tells other tabs that a chat changed. Carries only its number. */
export interface TabChannel {
  post(chatId: number): void;
  listen(handler: (chatId: number) => void): () => void;
}

export type SecretPlatform = {
  random: RandomBytes;
  now: () => number;
  vault: KeyVault;
  records: RecordStore;
  locks: Locks;
  tabs?: TabChannel;
  /** Returns a function that cancels it. */
  later?: (ms: number, run: () => void) => () => void;
};

/** Same shape as `secret` in data/actions.ts. */
export type SecretTransport = {
  list(): Promise<{ chats: SecretChatInfo[] }>;
  request(username: string, publicKey: string): Promise<{ chat: SecretChatInfo }>;
  accept(chatId: number, publicKey: string): Promise<{ chat: SecretChatInfo }>;
  close(chatId: number): Promise<unknown>;
  envelopes(chatId: number, after?: number): Promise<{ envelopes: SecretEnvelope[]; hasMore?: boolean }>;
  send(chatId: number, envelope: Pick<SecretEnvelope, 'counter' | 'nonce' | 'ciphertext'>): Promise<unknown>;
  ack(chatId: number, upToId: number): Promise<unknown>;
};
