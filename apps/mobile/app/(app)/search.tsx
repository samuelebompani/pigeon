import React, { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import type { MessageSearchItem } from '@pigeon/shared';
import { Screen } from '../../src/components/Screen';
import { Avatar } from '../../src/components/Avatar';
import { api } from '../../src/api';
import { useErrorText, useI18n } from '../../src/i18n';
import { formatListTime } from '../../src/format';
import { colors, fonts, radius } from '../../src/theme';

/** Search across every conversation: message text, newest matches first. */
export default function GlobalSearchScreen() {
  const router = useRouter();
  const { t, locale } = useI18n();
  const errorText = useErrorText();
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<MessageSearchItem[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const seq = useRef(0);

  useEffect(() => {
    const q = query.trim();
    const id = ++seq.current;
    if (q === '') {
      setResults(null);
      setLoading(false);
      setError(null);
      return;
    }
    setLoading(true);
    const timer = setTimeout(async () => {
      try {
        const data = await api<{ results: MessageSearchItem[] }>(
          `/api/search/messages?q=${encodeURIComponent(q)}`,
        );
        if (seq.current !== id) return;
        setResults(data.results);
        setError(null);
      } catch (err) {
        if (seq.current !== id) return;
        setError(errorText(err));
        setResults([]);
      } finally {
        if (seq.current === id) setLoading(false);
      }
    }, 300);
    return () => clearTimeout(timer);
  }, [query, errorText]);

  const snippet = (item: MessageSearchItem): string => {
    if (item.message.sticker) return `🕊️ ${t(`sticker.${item.message.sticker}`)}`;
    return item.message.content;
  };

  return (
    <Screen>
      <View style={styles.header}>
        <Pressable onPress={() => router.back()} accessibilityRole="button" hitSlop={10} style={styles.backBtn}>
          <Ionicons name="chevron-back" size={22} color={colors.textStrong} />
        </Pressable>
        <Text style={styles.title}>{t('search.title')}</Text>
      </View>

      <View style={styles.inputWrap}>
        <Ionicons name="search" size={17} color={colors.muted} />
        <TextInput
          value={query}
          onChangeText={setQuery}
          placeholder={t('search.placeholder')}
          placeholderTextColor={colors.faint}
          autoCapitalize="none"
          autoCorrect={false}
          autoFocus
          returnKeyType="search"
          style={styles.input}
          accessibilityLabel={t('search.placeholder')}
        />
        {query.length > 0 ? (
          <Pressable onPress={() => setQuery('')} accessibilityRole="button" accessibilityLabel={t('common.close')} hitSlop={8}>
            <Ionicons name="close-circle" size={18} color={colors.faint} />
          </Pressable>
        ) : null}
      </View>

      {loading ? (
        <View style={styles.center}>
          <ActivityIndicator color={colors.primary} />
        </View>
      ) : error ? (
        <Text style={styles.muted}>{error}</Text>
      ) : results === null ? (
        <Text style={styles.muted}>{t('search.hint')}</Text>
      ) : results.length === 0 ? (
        <Text style={styles.muted}>{t('search.empty')}</Text>
      ) : (
        <FlatList
          data={results}
          keyExtractor={(item) => String(item.message.id)}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={styles.list}
          renderItem={({ item }) => (
            <Pressable
              onPress={() => router.push(`/chat/${item.chatId}?msg=${item.message.id}` as never)}
              accessibilityRole="button"
              style={({ pressed }) => [styles.row, pressed ? styles.rowPressed : null]}
            >
              <Avatar emoji={item.partner.avatarEmoji} color={item.partner.avatarColor} size={40} />
              <View style={{ flex: 1, minWidth: 0 }}>
                <View style={styles.rowTop}>
                  <Text style={styles.username} numberOfLines={1}>
                    {item.partner.username}
                  </Text>
                  <Text style={styles.time}>{formatListTime(item.message.createdAt, locale)}</Text>
                </View>
                <Text style={styles.snippet} numberOfLines={2}>
                  {snippet(item)}
                </Text>
              </View>
            </Pressable>
          )}
        />
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 12, paddingTop: 8 },
  backBtn: { padding: 4 },
  title: { fontFamily: fonts.display, fontSize: 22, color: colors.textStrong, letterSpacing: -0.3 },
  inputWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginHorizontal: 16,
    marginTop: 10,
    marginBottom: 6,
    paddingHorizontal: 14,
    height: 44,
    borderRadius: radius.full,
    backgroundColor: colors.surface2,
    borderWidth: 1.5,
    borderColor: colors.border,
  },
  input: { flex: 1, fontFamily: fonts.regular, fontSize: 15, color: colors.textStrong },
  center: { paddingVertical: 24, alignItems: 'center' },
  muted: { fontFamily: fonts.regular, fontSize: 13.5, color: colors.muted, paddingHorizontal: 20, paddingVertical: 16, lineHeight: 20 },
  list: { paddingHorizontal: 12, paddingBottom: 24, gap: 2 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 8, paddingVertical: 9, borderRadius: radius.md },
  rowPressed: { backgroundColor: colors.surface2 },
  rowTop: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', gap: 8 },
  username: { fontFamily: fonts.semibold, fontSize: 14.5, color: colors.textStrong, flexShrink: 1 },
  time: { fontFamily: fonts.mono, fontSize: 10.5, color: colors.faint },
  snippet: { fontFamily: fonts.regular, fontSize: 13, color: colors.muted, lineHeight: 18, marginTop: 1 },
});
