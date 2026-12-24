// The one place that ties secret chats to this app. Screens import from here.
import { Platform } from 'react-native';
import { secret as api } from '../data/actions';
import { subscribeEvents } from '../data/client';
import { localDb } from '../data/open-db';
import { vault } from '../data/vault';
import { processLocks, strictRecords, strictVault, tabChannel, webLocks } from './adapters';
import { SecretChats } from './manager';
import { randomBytes } from './random';

export { SecretError } from './errors';
export { formatSafetyNumber, type SecretChatStatus, type SecretChatView } from './manager';
export type { SecretMessage } from './session';

/** Make one per signed-in person, call start(), and destroyAll() on logout before the session is dropped. */
export function createSecretChats(userId: number): SecretChats {
  const web = Platform.OS === 'web';
  const chats = new SecretChats({
    random: randomBytes,
    now: Date.now,
    vault: strictVault(vault),
    records: strictRecords(localDb),
    locks: web ? webLocks(typeof navigator === 'undefined' ? undefined : navigator.locks) : processLocks(),
    tabs: web ? tabChannel(`pigeon-secret-${userId}`) : undefined,
  }, api, userId);
  const unsubscribe = subscribeEvents(chats.handleEvent);
  const stop = chats.stop.bind(chats);
  chats.stop = () => {
    unsubscribe();
    stop();
  };
  return chats;
}
