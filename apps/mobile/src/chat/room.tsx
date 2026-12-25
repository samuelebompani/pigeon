import { createContext, useContext } from 'react';
import type { PigeonLifeStage, PigeonStyle } from '@pigeon/shared';
import type { ChatMessage } from '../data';
import type { ThemeColors } from '../theme';
import type { MentionTarget } from './text';

export type Anchor = { x: number; y: number } | null;

/** What a bubble can ask for. The object never changes, so rows do not render again because of it. */
export type RoomActions = {
  openMenu: (message: ChatMessage, anchor: Anchor) => void;
  pickReaction: (message: ChatMessage) => void;
  react: (message: ChatMessage, emoji: string) => void;
  reply: (message: ChatMessage) => void;
  jumpTo: (messageId: number) => void;
  openMedia: (message: ChatMessage) => void;
  retry: (message: ChatMessage) => void;
  discard: (message: ChatMessage) => void;
  /** False when the vote did not arrive. */
  vote: (message: ChatMessage, options: number[]) => Promise<boolean>;
  openVoters: (message: ChatMessage) => void;
  openReactors: (message: ChatMessage) => void;
  /** The pigeon picks an answer. */
  peck: (message: ChatMessage) => Promise<void>;
  openNest: () => void;
};

export type Room = {
  chatId: number;
  myId: number;
  isGroup: boolean;
  /** Reactions, votes and replies are possible. */
  canAct: boolean;
  members: MentionTarget[];
  pigeonName: string;
  pigeonStyle: Partial<PigeonStyle> | null;
  pigeonStage: PigeonLifeStage | null;
  /** Widest a bubble may be, in this window. */
  maxWidth: number;
  actions: RoomActions;
};

export const RoomContext = createContext<Room | null>(null);

export function useRoom(): Room {
  const room = useContext(RoomContext);
  if (!room) throw new Error('A bubble needs a RoomContext');
  return room;
}

const NAME_COLORS = ['primary', 'pinkDeep', 'violet', 'beakDeep', 'neckDeep', 'woodStrong', 'green'] as const satisfies ReadonlyArray<keyof ThemeColors>;
/** The same person always has the same colour. */
export const nameColor = (userId: number): keyof ThemeColors => NAME_COLORS[userId % NAME_COLORS.length];
