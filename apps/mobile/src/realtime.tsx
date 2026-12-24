import { useEffect, useRef } from 'react';
import type { ClientEvent } from '@pigeon/shared';
import { dispatchEvent, realtime, subscribeEvents } from './data/client';
import type { RealtimeEvent } from './data/realtime-client';

export type AppEvent = RealtimeEvent;

export const subscribeRealtime = subscribeEvents;
export const emitLocalEvent = dispatchEvent;
export const sendRealtime = (event: ClientEvent): void => void realtime.send(event);

/** Which chat is on screen: the server skips push for it and the app skips its banner. */
export const setFocusChat = (chatId: number | null): void => realtime.setFocus(chatId);
export const getFocusChatId = (): number | null => realtime.getFocus();
/** Chat open in the foreground (null when the app is hidden/backgrounded). */
export const getActiveFocusChatId = (): number | null => realtime.getActiveFocus();

/** Subscribe a component to realtime events without re-subscribing on every render. */
export function useRealtime(handler: (event: AppEvent) => void): void {
  const ref = useRef(handler);
  ref.current = handler;
  useEffect(() => subscribeEvents((event) => ref.current(event)), []);
}
