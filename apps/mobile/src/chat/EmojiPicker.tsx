import React, { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { FlatList, Text, TextInput, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { REACTION_EMOJIS } from '@pigeon/shared';
import { useI18n } from '../i18n';
import { storage } from '../storage';
import { fonts, HIT, useTheme } from '../theme';
import { EmptyState, Press, type IconName } from '../ui';

const RECENT_KEY = 'pigeon.recentEmoji';
const RECENT_MAX = 24;
let recent: string[] = [];
void storage.get(RECENT_KEY).then((saved) => {
  if (saved) recent = saved.split(' ').filter(Boolean);
}).catch(() => undefined);

export function rememberEmoji(emoji: string): void {
  recent = [emoji, ...recent.filter((e) => e !== emoji)].slice(0, RECENT_MAX);
  void storage.set(RECENT_KEY, recent.join(' '));
}
/** The six quick reactions: what this person uses, then the usual ones. */
export function quickReactions(): string[] {
  return [...new Set([...recent.slice(0, 2), ...REACTION_EMOJIS])].slice(0, 6);
}

type Entry = { emoji: string; words: string };
type Group = { id: string; entries: Entry[] };
let groups: Group[] | null = null;
/** Read on first use: the list is long and most openings of a chat never need it. */
function allGroups(): Group[] {
  groups ??= Object.entries(require('./emoji.json') as Record<string, string[]>).map(([id, list]) => ({
    id, entries: list.map((line) => {
      const cut = line.indexOf(' ');
      return { emoji: line.slice(0, cut), words: line.slice(cut) };
    }),
  }));
  return groups;
}

const ICONS: Record<string, IconName> = {
  recent: 'time-outline', smileys: 'happy-outline', people: 'hand-left-outline', nature: 'paw-outline', food: 'pizza-outline', travel: 'airplane-outline',
  activity: 'football-outline', objects: 'bulb-outline', symbols: 'heart-outline', flags: 'flag-outline',
};

const plain = (text: string) => text.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim();

type Line = { key: string; title?: string; emojis?: string[] };

/** Every emoji, searchable in Italian and English. */
export function EmojiPicker({ onPick, height = 300, autoFocus }: { onPick: (emoji: string) => void; height?: number; autoFocus?: boolean }) {
  const { colors } = useTheme();
  const { t, tx } = useI18n();
  const [width, setWidth] = useState(0);
  const [query, setQuery] = useState('');
  const wanted = plain(useDeferredValue(query));
  const [firstRecent] = useState(() => recent);
  const list = useRef<React.ComponentRef<typeof FlatList<Line>>>(null);
  const columns = Math.max(6, Math.floor(width / 46));

  const { lines, starts } = useMemo(() => {
    const out: Line[] = [];
    const at: Array<{ id: string; index: number }> = [];
    const add = (id: string, title: string | undefined, emojis: string[]) => {
      if (emojis.length === 0) return;
      at.push({ id, index: out.length });
      if (title) out.push({ key: `${id}-title`, title });
      for (let i = 0; i < emojis.length; i += columns) out.push({ key: `${id}-${i}`, emojis: emojis.slice(i, i + columns) });
    };
    if (wanted) {
      const parts = wanted.split(/\s+/);
      const found = allGroups().flatMap((g) => g.entries).filter((e) => parts.every((p) => e.words.includes(` ${p}`)));
      add('found', undefined, found.map((e) => e.emoji));
    } else {
      add('recent', t('chat.emoji.recent'), firstRecent);
      for (const g of allGroups()) add(g.id, tx(`chat.emoji.${g.id}`), g.entries.map((e) => e.emoji));
    }
    return { lines: out, starts: at };
  }, [columns, wanted, firstRecent, t, tx]);

  useEffect(() => {
    list.current?.scrollToOffset({ offset: 0, animated: false });
  }, [wanted]);

  const pick = (emoji: string) => {
    rememberEmoji(emoji);
    onPick(emoji);
  };
  return (
    <View style={{ height }} onLayout={(e) => setWidth(e.nativeEvent.layout.width)}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginHorizontal: 8, paddingHorizontal: 12, height: 42, borderRadius: 21, backgroundColor: colors.surface3 }}>
        <Ionicons name="search" size={17} color={colors.muted} />
        <TextInput
          value={query} onChangeText={setQuery} autoFocus={autoFocus} autoCorrect={false} autoCapitalize="none"
          placeholder={t('chat.emoji.search')} placeholderTextColor={colors.faint} accessibilityLabel={t('chat.emoji.search')}
          style={{ flex: 1, height: 42, fontFamily: fonts.regular, fontSize: 16, color: colors.textStrong, outlineStyle: 'none' } as object}
        />
      </View>
      {width > 0 ? (
        <FlatList
          ref={list}
          data={lines}
          key={columns}
          keyExtractor={(line) => line.key}
          style={{ flex: 1, marginTop: 4 }}
          contentContainerStyle={{ paddingHorizontal: 4, paddingBottom: 8 }}
          keyboardShouldPersistTaps="always"
          initialNumToRender={9}
          windowSize={5}
          getItemLayout={(_, i) => ({ length: LINE, offset: LINE * i, index: i })}
          ListEmptyComponent={wanted ? <EmptyState title={t('chat.emoji.none')} /> : undefined}
          renderItem={({ item }) => (item.title ? (
            <Text style={{ height: LINE, lineHeight: LINE + 8, paddingHorizontal: 8, fontFamily: fonts.semibold, fontSize: 12.5, color: colors.muted }}>{item.title}</Text>
          ) : (
            <View style={{ flexDirection: 'row' }}>
              {item.emojis?.map((emoji) => (
                <Press
                  key={emoji} onPress={() => pick(emoji)} effect="highlight" feedback="select" accessibilityLabel={emoji} testID={`emoji-${emoji}`}
                  style={{ width: (width - 8) / columns, height: LINE, alignItems: 'center', justifyContent: 'center', borderRadius: 12 }}
                >
                  <Text style={{ fontSize: 27, lineHeight: 34 }} allowFontScaling={false}>{emoji}</Text>
                </Press>
              ))}
            </View>
          ))}
        />
      ) : null}
      {wanted ? null : (
        <View style={{ flexDirection: 'row', borderTopWidth: 1, borderTopColor: colors.border }}>
          {starts.map(({ id, index }) => (
            <Press
              key={id}
              onPress={() => list.current?.scrollToOffset({ offset: index * LINE, animated: false })}
              effect="highlight" accessibilityLabel={tx(`chat.emoji.${id}`)}
              style={{ flex: 1, height: 40, alignItems: 'center', justifyContent: 'center' }}
            >
              <Ionicons name={ICONS[id] ?? 'happy-outline'} size={19} color={colors.muted} />
            </Press>
          ))}
        </View>
      )}
    </View>
  );
}
const LINE = HIT;
