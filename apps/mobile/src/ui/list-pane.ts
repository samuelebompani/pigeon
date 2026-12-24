import type { ComponentType } from 'react';

/**
 * The chat list shown left of the open chat on wide windows. The home screen registers its list here:
 *
 *   setListPane(ChatList); // at module level in src/features/home/ChatList.tsx
 *
 * Until then wide windows keep a single column.
 */
export type ListPaneProps = { selectedChatId: number | null };

let pane: ComponentType<ListPaneProps> | null = null;
export function setListPane(component: ComponentType<ListPaneProps>): void {
  pane = component;
}
export const getListPane = (): ComponentType<ListPaneProps> | null => pane;
