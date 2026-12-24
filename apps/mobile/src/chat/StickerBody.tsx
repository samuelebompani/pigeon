import React, { useState } from 'react';
import { MESSAGE_STICKERS } from '@pigeon/shared';
import { Pip, type PipAnimation } from '../components/Pip';
import type { ChatMessage } from '../data';
import { useI18n } from '../i18n';
import { Press } from '../ui';
import { useRoom } from './room';

/** Just arrived: worth a dance without being asked. */
const FRESH_MS = 8000;

/** Pip in a pose. It moves once when it arrives and every time you tap it, and is a still picture otherwise. */
export function StickerBody({ message }: { message: ChatMessage }) {
  const { tx } = useI18n();
  const { pigeonStyle, pigeonStage, actions } = useRoom();
  const [playing, setPlaying] = useState(() => Date.now() - Date.parse(message.createdAt) < FRESH_MS);
  const name = message.sticker ?? 'idle';
  const known = (MESSAGE_STICKERS as readonly string[]).includes(name) || name === 'flies-around';
  return (
    <Press
      onPress={() => setPlaying(true)}
      onLongPress={() => actions.openMenu(message, null)}
      delayLongPress={280}
      accessibilityRole="imagebutton"
      accessibilityLabel={tx(`sticker.${name}`)}
      testID="sticker"
    >
      <Pip
        animation={(known ? name : 'idle') as PipAnimation}
        size={148} style={pigeonStyle} stage={pigeonStage}
        still={!playing} loop={false} priority={1} onDone={() => setPlaying(false)}
      />
    </Press>
  );
}
