import React, { useMemo } from 'react';
import { Linking, Platform, Text, type TextStyle } from 'react-native';
import { fonts, useTheme } from '../theme';
import { useRoom } from './room';
import { countEmojiOnly, parseText, type Inline, type MentionTarget } from './text';

/** Text of a message with links, mentions and light formatting. `tail` leaves room for the time on the last line. */
export const TextBody = React.memo(function TextBody({ text, mentions, mine, tail = 0, numberOfLines }: {
  text: string; mentions: number[]; mine: boolean; tail?: number; numberOfLines?: number;
}) {
  const { colors, scheme } = useTheme();
  const { members, myId } = useRoom();
  const nodes = useMemo(() => {
    const targets = members.filter((m) => mentions.includes(m.id));
    return parseText(text, targets as MentionTarget[]);
  }, [text, mentions, members]);
  const color = mine ? colors.onBubbleMine : colors.onBubbleTheirs;
  const accent = mine ? colors.onBubbleMine : colors.primary;
  const tint = mine ? 'rgba(255,255,255,0.18)' : scheme === 'dark' ? 'rgba(255,255,255,0.09)' : colors.surface3;

  const draw = (list: Inline[], prefix: string): React.ReactNode[] => list.map((node, i) => {
    const key = `${prefix}${i}`;
    switch (node.kind) {
      case 'text': return node.text;
      case 'bold': return <Text key={key} style={{ fontFamily: fonts.bold }}>{draw(node.children, `${key}.`)}</Text>;
      case 'italic': return <Text key={key} style={{ fontStyle: 'italic' }}>{draw(node.children, `${key}.`)}</Text>;
      case 'strike': return <Text key={key} style={{ textDecorationLine: 'line-through' }}>{draw(node.children, `${key}.`)}</Text>;
      case 'code': return (
        <Text key={key} style={{ fontFamily: fonts.mono, fontSize: 13.5, backgroundColor: tint }}>{node.block ? node.text : ` ${node.text} `}</Text>
      );
      case 'link': return (
        <Text
          key={key}
          accessibilityRole="link"
          onPress={() => void Linking.openURL(node.url).catch(() => undefined)}
          style={[{ color: accent, textDecorationLine: 'underline' }, breakAnywhere]}
        >
          {node.text}
        </Text>
      );
      case 'mention': return (
        <Text
          key={key}
          style={{
            fontFamily: fonts.semibold, color: accent,
            backgroundColor: node.userId === myId ? (mine ? tint : colors.pinkSoft) : undefined,
          }}
        >
          {node.text}
        </Text>
      );
    }
  });

  return (
    <Text
      maxFontSizeMultiplier={1.8}
      numberOfLines={numberOfLines}
      style={[{ fontFamily: fonts.regular, fontSize: 15.5, lineHeight: 21.5, color }, wrap]}
    >
      {draw(nodes, '')}
      {/* An invisible stretch as wide as the time, so the two never touch. */}
      {tail > 0 ? <Text aria-hidden style={[{ fontSize: 11, opacity: 0 }, unselectable]}>{`\u2002${'\u00A0'.repeat(tail + 4)}`}</Text> : null}
    </Text>
  );
});

const web = Platform.OS === 'web';
const wrap = (web ? { overflowWrap: 'anywhere' } : null) as TextStyle | null;
const breakAnywhere = (web ? { cursor: 'pointer', wordBreak: 'break-word' } : null) as TextStyle | null;
const unselectable = (web ? { userSelect: 'none' } : null) as TextStyle | null;

/** One to three emoji alone are shown big, without a bubble. */
export function bigEmojiSize(text: string): number | null {
  const count = countEmojiOnly(text);
  return count === 0 || count > 3 ? null : [0, 56, 46, 40][count];
}
