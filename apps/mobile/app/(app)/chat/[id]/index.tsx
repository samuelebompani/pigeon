import React from 'react';
import { useIsFocused, useLocalSearchParams, usePathname } from 'expo-router';
import { ChatScreen } from '../../../../src/chat/ChatRoom';
import { useWide } from '../../../../src/ui';

export default function ChatRoute() {
  const id = Number(useLocalSearchParams<{ id: string }>().id);
  const wide = useWide();
  const focused = useIsFocused();
  const path = usePathname();
  // Its own info, gallery, nest or group page is on top: keep the place in the conversation.
  const underneath = path.startsWith(`/chat/${id}/`) || path.startsWith(`/nest/${id}`) || path === `/group/${id}`;
  // Next to the chat list every click stacks one more chat: only the one on screen stays drawn. Its messages are
  // cached, so the browser's back button brings it back at once.
  if (wide && !focused && !underneath) return null;
  // Another chat is another screen: nothing half-written or half-open may carry over.
  return <ChatScreen key={id} chatId={id} />;
}
