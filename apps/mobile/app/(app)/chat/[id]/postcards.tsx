import React from 'react';
import { useLocalSearchParams } from 'expo-router';
import { PostcardAlbum } from '../../../../src/postcard/PostcardAlbum';

export default function PostcardsRoute() {
  const id = Number(useLocalSearchParams<{ id: string }>().id);
  return <PostcardAlbum key={id} chatId={id} />;
}
