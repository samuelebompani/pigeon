// Public surface of the data layer. Screens import from here.
export * from './hooks';
export { chats, groups, mediaUrl, messages, nest, secret, uploadAvatar } from './actions';
export { useSecretChats, useSecretMessages, type UseSecretChats } from './secret-host';
export { ApiRequestError } from './http';
export { chatTitle, displayName, isMuted } from './model';
export type {
  ChatInfo, ChatMessage, Draft, LocalFile, OutgoingMessage, PendingState, Presence,
} from './model';
export type { HomeState } from './store';
/** For the secret chats: `vault` holds keys, `localDb` holds data already encrypted with a key from the vault. */
export { vault } from './vault';
export { localDb } from './open-db';
export type { Vault } from './vault-types';
