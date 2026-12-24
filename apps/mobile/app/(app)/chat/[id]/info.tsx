import React from 'react';
import { useLocalSearchParams } from 'expo-router';
import { ChatDetails } from '../../../../src/chat/ChatDetails';

export default function InfoRoute() {
  const id = Number(useLocalSearchParams<{ id: string }>().id);
  return <ChatDetails key={id} chatId={id} />;
}
