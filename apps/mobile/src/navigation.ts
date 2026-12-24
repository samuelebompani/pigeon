import { Platform } from 'react-native';
import type { useRouter } from 'expo-router';

type Router = ReturnType<typeof useRouter>;

// Links that arrive before sign-in (an invite, a notification) wait here and open afterwards.
let pendingPath: string | null = null;

const KEEP = /^\/(invite|chat|nest|games|postcard|secret|group)\/[^/]+$/;
/** Pages worth finding again after signing in, but not after signing out from one of them. */
const KEEP_FROM_LINK = /^\/(chat\/\d+\/(info|media)|settings\/\w+|profile|search|bookmarks|admin|secret)$/;

export function rememberPath(path: string, fromLink = false): void {
  if (KEEP.test(path) || (fromLink && KEEP_FROM_LINK.test(path))) pendingPath = path;
}

/** The invite somebody is on the way to, as an address path. */
export const pendingInvite = (): string | null => (pendingPath?.startsWith('/invite/') ? pendingPath : null);
export const isInvited = (): boolean => pendingInvite() !== null;

export function takePendingPath(): string | null {
  const path = pendingPath;
  pendingPath = null;
  return path;
}

// Where the person is now, for the calls below that come from outside the screens (a notification).
let currentPath = '/';
let currentState: unknown;
/** The page the browser was opened on, while still there: nothing of the app is behind it. */
let landedOn: string | null = null;
export function setCurrentPath(path: string, state?: unknown): void {
  if (currentPath === '/' && landedOn === null) landedOn = path;
  else if (path !== landedOn) landedOn = '';
  currentPath = path;
  currentState = state;
}
export const getCurrentPath = (): string => currentPath;
/** Signing in, saving the recovery codes, or not started yet: a chat opened now would skip that. It waits instead. */
export const isStarting = (): boolean => /^\/(login|register|recover|recovery-kit)?$/.test(currentPath);

type StackState = { index?: number; routes?: Array<{ name: string; params?: { id?: unknown }; state?: StackState }> };
/** The chat nearest to the top among the pages that are open. */
function chatUnderneath(state = currentState as StackState | undefined): number | null {
  for (const route of [...(state?.routes ?? [])].reverse()) {
    if (route.name === 'chat/[id]/index') return Number(route.params?.id);
    const inside = chatUnderneath(route.state ?? {});
    if (inside !== null) return inside;
  }
  return null;
}

// A form with unsaved changes: it is asked before anything outside of it opens another page.
let guard: (() => Promise<boolean>) | null = null;
export function setLeaveGuard(ask: () => Promise<boolean>): () => void {
  guard = ask;
  return () => { if (guard === ask) guard = null; };
}
export function unlessUnsaved(go: () => void): void {
  if (guard) void guard().then((leave) => { if (leave) go(); });
  else go();
}

/** Opens a chat over the list: whatever was open before is closed, so Back always goes to the list. */
export function openChat(router: Pick<Router, 'navigate' | 'replace' | 'dismissTo'>, chatId: number): void {
  // In a browser, going from chat to chat in the side list would pile them all up behind "back".
  const fromChat = Platform.OS === 'web' && /^\/chat\/\d+$/.test(window.location.pathname);
  if (fromChat) router.replace(`/chat/${chatId}` as never);
  else if (isStarting()) rememberPath(`/chat/${chatId}`);
  else if (currentPath !== `/chat/${chatId}`) {
    unlessUnsaved(() => {
      router.dismissTo('/home' as never);
      router.navigate(`/chat/${chatId}` as never);
    });
  }
}

/** From a page of a chat (nest, games, info...) to the chat: the one underneath as it was left, or a new one in its place. */
export function returnToChat(router: Pick<Router, 'dismissTo' | 'navigate'>, chatId: number, messageId?: number): void {
  const target = `/chat/${chatId}${messageId ? `?msg=${messageId}` : ''}`;
  // The router looks for a page of the same kind, not for the same chat: another chat would be turned into this one.
  if (Platform.OS === 'web' || chatUnderneath() === chatId) router.dismissTo(target as never);
  else {
    router.dismissTo('/home' as never);
    router.navigate(target as never);
  }
}

/** The chat is gone or was left: back to the list there already is. A `replace` would put a second one over the first. */
export function toChatList(router: Pick<Router, 'dismissTo'>): void {
  router.dismissTo('/home' as never);
}

/** Where a page belongs. */
export function parentOf(path: string): string {
  const chat = /^\/(?:chat\/(\d+)\/\w+|(?:nest|games|postcard|group)\/(\d+))$/.exec(path);
  if (chat) return `/chat/${chat[1] ?? chat[2]}`;
  if (/^\/(settings\/|admin$)/.test(path)) return '/profile';
  return /^\/secret\/./.test(path) ? '/secret' : '/home';
}

/** Back. From a page opened by its address, with nothing behind it, to the page it belongs to. */
export function goBack(router: Pick<Router, 'canGoBack' | 'back' | 'replace'>, fallback = parentOf(currentPath)): void {
  // The chat list is always underneath, so the router thinks that there is somewhere to go back to.
  if (Platform.OS === 'web' && landedOn === currentPath) router.replace(fallback as never);
  else if (router.canGoBack()) router.back();
  else router.replace(fallback as never);
}

/** From the sealed letters to the normal chat with the same person, with the chat list behind it. */
export function backToChat(router: Pick<Router, 'dismissTo' | 'navigate'>, chatId: number): void {
  router.dismissTo('/home' as never);
  router.navigate(`/chat/${chatId}` as never);
}
