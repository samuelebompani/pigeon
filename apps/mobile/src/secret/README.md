# Secret chats ("lettere sigillate")

End-to-end encryption for opt-in 1:1 text chats. **Nobody independent has audited it**, and the app must say so.

| File | Job |
| --- | --- |
| `protocol.ts` | The cryptography. Pure functions on @noble/curves, @noble/ciphers and @noble/hashes |
| `session.ts` | Saved state per chat, and the only code that moves a key chain |
| `manager.ts` | `SecretChats`: network, retries, catch-up, and what the screens read |
| `create.ts` | The real instance for this app. Screens import from here |
| `platform.ts`, `adapters.ts`, `random*.ts` | What is needed from the device, and the thin real versions |
| `utf8.ts` | Strict UTF-8 without TextEncoder and TextDecoder, which phones may not have |
| `wipe.ts` | Finishes a logout that was cut short, at the next start |
| `testing.ts`, `*.test.ts` | Tests |

## Using it
```ts
const chats = createSecretChats(userId);   // one per signed-in person
await chats.start();                       // resolves offline; rejects with secret.storage if nothing can be saved
chats.subscribe(listener); chats.getChats(); chats.getChat(id); chats.getMessages(id);  // useSyncExternalStore
await chats.request(username); await chats.accept(id); await chats.close(id);  // close also declines
await chats.openChat(id); chats.leaveChat(id); await chats.markRead(id);
await chats.send(id, text); await chats.retry(id, messageId);
await chats.setVerified(id, true); formatSafetyNumber(view.safetyNumber);
chats.getProblem();                        // not null while this device cannot save: show it
await chats.destroyAll();                  // logout
```
Failures are `SecretError` with `code` (a translation key, listed in `errors.ts`, or the server's) and `retryable`.
`send` resolves when the letter is saved; delivery shows as `state` going from `sending` to `sent`. `sent` means the
server took it: there is no delivered or read state. `sentAt` is for display, `arrivedAt` (this device's clock) for sorting.

`view.verifiedAs` is what the partner was called when the numbers were compared. When `view.renamedSinceVerified` is true,
say "verified as X, now called Y": the name comes from the server and is not covered by the safety number.

## The protocol, version 1
`E(...)` joins fields, each preceded by its length as 4 bytes, big endian. Numbers are 8 bytes, big endian; labels are UTF-8.
A = who requested, B = who accepted.

1. **Keys.** Each side makes an X25519 key pair for this chat only. Public keys travel through the server in
   request and accept. Malformed keys, low-order keys (all-zero secret) and our own key sent back are refused.
2. **Chains.** `salt = SHA256(E("pigeon-secret/v1 salt", chatId, pubA, pubB))`,
   `root = HKDF-Extract-SHA256(salt, X25519(own secret, their public))`,
   `chain[X] = HKDF-Expand-SHA256(root, E("pigeon-secret/v1 chain", X), 32)` with X = `requester` or `accepter`, the one who writes.
   Then the private key is erased. B never stores it at all.
3. **Each letter.** `messageKey = HMAC-SHA256(chain, 0x01)`, then `chain = HMAC-SHA256(chain, 0x02)`. Counters start at 0.
4. **Content.** `0x01 | sentAt in ms (8 bytes) | UTF-8 text | 0x80 | zeros` up to 128, 256, 512, 1024, 2048 or 4096 bytes.
   At most 1000 characters.
5. **Encryption.** XChaCha20-Poly1305 with a random 24-byte nonce and
   `AAD = E("pigeon-secret/v1 letter", chatId, senderId, counter)`. Base64 with padding on the wire.
6. **Receiving.** A counter already used is refused. When letters are jumped over, their keys are kept, 200 at most, and the
   oldest are dropped first. One letter may jump 2000 at most. A letter that does not open changes nothing in the chain;
   the keys worked out for it stay in memory until that catch-up ends, so more junk does not cost the same work again.
   A date later than JavaScript can hold (8.64e15 ms) is refused. The server refuses counters more than 500 above the last.
7. **Safety number.** `SHA512(E("pigeon-secret/v1 safety number", pubA, pubB))`: 12 groups of 5 bytes, each modulo 100000,
   written with 5 digits.

## On the device
- One random key per chat lives in the vault (Keychain, Keystore, or a browser-held key). State and texts are in the local
  database, sealed with that key (XChaCha20-Poly1305, record name as AAD). Once the key is really gone the rest is unreadable; on
  phones that is the system's job, in browsers see the limits below.
- A write counts only if the database says it will survive a restart, and it reads back. When the database is only in memory
  or the disk is full, nothing is sent or acknowledged, letters wait on the server, and `getProblem()` says so.
- **Sending:** the new chain and the finished envelope are saved together, then posted. A retry posts the same bytes.
- **Receiving:** ten letters at a time: texts are saved, then the chain and position, then the server is told it may destroy its copy.
  A realtime envelope is only a signal to fetch in order, so acknowledging can never destroy a letter that was missed.
- A request or accept saves its key before the call, so a lost answer or a crash is picked up later with the same key.
- Every change runs under a lock and starts from what is on disk. Tabs share it through Web Locks. Browsers without them
  only have a revision check: a clash usually gives `secret.busy`, but two tabs can still collide in a very small window.
- The keys of the other side are taken once. If the server later shows different ones, `keysChanged` is set, the verified
  mark goes, and sending stops. The way out is a new chat.
- A letter that cannot be opened is counted in `unreadable` and acknowledged: it would fail every time.
- Logging out removes every key first, then the records; a mark in the app's storage lets the next start finish it.
- Closing, on either side, and logging out destroy keys and texts here. An offline close is sent to the server later.

## What it gives
- The server and the network cannot read letters, change them, repeat them, or move them to another chat,
  **provided the safety numbers were compared**.
- Forward secrecy of the traffic: letters already read cannot be decrypted from captured traffic with the chain keys the
  device holds now. This does not cover the saved history, nor old copies of the keys that a disk may still hold.
- The length is only visible as one of six sizes.

## What it does not give
- **No protection from a dishonest server without comparing safety numbers.** It passes the public keys along, so it could swap
  both and read everything. Only comparing the 60 digits in person, or on a call, rules that out.
- **No healing.** Somebody who copies the keys from a device can read everything sent afterwards in that chat, both ways.
  Only a new chat ends that.
- **The texts are on the device.** Whoever unlocks the phone can read them. Forward secrecy covers the traffic, not the history.
  Flash storage and databases can keep old copies for a while; JavaScript cannot promise that a key has left memory.
- **Browsers are much weaker than phones.** Code running in the page (a bad extension, a hacked server sending a changed
  app) can use the keys. The key that protects the others is "non-extractable", but that only binds scripts: Chrome writes
  its bytes in the clear in the profile folder (checked with Chrome 159). **Whoever copies the browser profile can read the
  chats**, and closed chats may be recoverable from it until the browser compacts its files. The browser may also delete
  the storage, which ends the chat.
- **Metadata is visible to the server:** who writes to whom, when, how often, roughly how long, and from which session.
- The server can delay, reorder or drop letters. The list shows them in order of arrival, each with
  the sender's time. A gap shows in `missing` once a later letter arrives; dropping the latest ones cannot be told from
  silence, nor a closing made up by the server from a real one.
- Letters wait 30 days at most. Skipped keys stay until used, dropped or the chat ends.
- `sentAt` is the sender's clock and can be wrong. A time later than the arrival is shown as the arrival.
- **Verified is about keys, not names.** The server, or the person, can change the name shown at any time.
- Closed chats are erased here when this device hears about it: a phone that stays offline keeps its copy until then.
- No proof for third parties of who wrote what: both sides hold the same keys.
- The noble libraries have had audits, not necessarily of the versions used here. This protocol and this code have had none.

## Tests
From `apps/mobile`:
```sh
node --import tsx --test src/secret/*.test.ts    # integration is skipped without a database
TEST_DATABASE_URL=postgres://... node --import tsx --test src/secret/*.test.ts
```
The integration test recreates the schema `secret_client` and uses the server's real routes.
