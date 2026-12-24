import React from 'react';
import { useLocalSearchParams } from 'expo-router';
import { Gallery } from '../../../../src/chat/Gallery';

export default function MediaRoute() {
  const id = Number(useLocalSearchParams<{ id: string }>().id);
  return <Gallery key={id} chatId={id} />;
}
