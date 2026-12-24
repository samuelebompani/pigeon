import { Platform } from 'react-native';
import type { useRouter } from 'expo-router';

type Router = ReturnType<typeof useRouter>;

// Links that arrive before sign-in (an invite, a notification) wait here and open afterwards.
let pendingPath: string | null = null;

const KEEP = /^\/(invite|chat|nest|games|postcard|secret|group)\/[^/]+$/;

export function rememberPath(path: string): void {
  if (KEEP.test(path)) pendingPath = path;
}

/** The invite somebody is on the way to, as an address path. */
export const pendingInvite = (): string | null => (pendingPath?.startsWith('/invite/') ? pendingPath : null);
export const isInvited = (): boolean => pendingInvite() !== null;

export function takePendingPath(): string | null {
  const path = pendingPath;
  pendingPath = null;
  return path;
}

/** Opens a chat over the list, without stacking the same chat twice. */
export function openChat(router: Pick<Router, 'navigate' | 'replace'>, chatId: number): void {
  // In a browser, going from chat to chat in the side list would pile them all up behind "back".
  const fromChat = Platform.OS === 'web' && /^\/chat\/\d+$/.test(window.location.pathname);
  if (fromChat) router.replace(`/chat/${chatId}` as never);
  else router.navigate(`/chat/${chatId}` as never);
}

/** Back, or home when this screen was opened from a link and there is nothing behind it. */
export function goBack(router: Pick<Router, 'canGoBack' | 'back' | 'replace'>, fallback = '/home'): void {
  if (router.canGoBack()) router.back();
  else router.replace(fallback as never);
}

/** From the sealed letters to the normal chat with the same person, with the chat list behind it. */
export function backToChat(router: Pick<Router, 'canDismiss' | 'dismissAll' | 'navigate'>, chatId: number): void {
  if (router.canDismiss()) router.dismissAll();
  router.navigate(`/chat/${chatId}` as never);
}
