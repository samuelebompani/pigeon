import React, { useCallback, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  RefreshControl,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import {
  type ConversationSummary,
  type HomePayload,
  type PigeonStyle,
  type RequestSummary,
  type SearchResult,
} from '@pigeon/shared';
import { Screen } from '../../../src/components/Screen';
import { Avatar } from '../../../src/components/Avatar';
import { Pip } from '../../../src/components/Pip';
import { Button } from '../../../src/components/Button';
import { Field } from '../../../src/components/Field';
import { KeyboardScrollView } from '../../../src/components/KeyboardScrollView';
import { inviteMessage, shareInvite } from '../../../src/share';
import { HungerBar } from '../../../src/components/HungerBar';
import { api } from '../../../src/api';
import { useAuth } from '../../../src/auth';
import { useErrorText, useI18n } from '../../../src/i18n';
import { useRealtime } from '../../../src/realtime';
import { useToast } from '../../../src/toast';
import { colors, fonts, radius, shadow } from '../../../src/theme';
import { formatListTime } from '../../../src/format';

export default function HomeScreen() {
  const { session } = useAuth();
  const { t, locale } = useI18n();
  const errorText = useErrorText();
  const { showToast } = useToast();
  const router = useRouter();

  const [home, setHome] = useState<HomePayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [query, setQuery] = useState('');
  const [searching, setSearching] = useState(false);
  const [result, setResult] = useState<SearchResult | null | undefined>(undefined);
  const [introFor, setIntroFor] = useState<string | null>(null);
  const [introText, setIntroText] = useState('');
  const [introBusy, setIntroBusy] = useState(false);
  const [busyChat, setBusyChat] = useState<number | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  const reloadTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const searchSeq = useRef(0);

  const load = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const data = await api<HomePayload>('/api/home');
      setHome(data);
      setLoadError(null);
    } catch (err) {
      setLoadError(errorText(err));
      if (!silent) showToast(errorText(err), { tone: 'error' });
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [errorText, showToast]);

  const scheduleLoad = useCallback(() => {
    if (reloadTimer.current) clearTimeout(reloadTimer.current);
    reloadTimer.current = setTimeout(() => {
      void load(true);
    }, 250);
  }, [load]);

  useFocusEffect(
    useCallback(() => {
      void load(true);
      return () => {
        if (reloadTimer.current) clearTimeout(reloadTimer.current);
      };
    }, [load]),
  );

  useRealtime((event) => {
    switch (event.type) {
      case 'message:new':
      case 'message:updated':
      case 'message:removed':
      case 'chat:updated':
      case 'chat:read':
      case 'pigeon:updated':
      case 'chat:disappearing':
      case 'ws:connected':
        scheduleLoad();
        break;
      default:
        break;
    }
  });

  const runSearch = async () => {
    const q = query.trim();
    const seq = ++searchSeq.current;
    setIntroFor(null);
    setIntroText('');
    if (!q) {
      setResult(undefined);
      setSearching(false);
      return;
    }
    setSearching(true);
    setResult(undefined);
    try {
      const { result: found } = await api<{ result: SearchResult | null }>(`/api/users/${encodeURIComponent(q)}`);
      if (seq === searchSeq.current) setResult(found);
    } catch (err) {
      if (seq === searchSeq.current) showToast(errorText(err), { tone: 'error' });
    } finally {
      if (seq === searchSeq.current) setSearching(false);
    }
  };

  const sendIntro = async () => {
    if (!result || !introFor) return;
    const content = introText.trim();
    if (!content) return;
    setIntroBusy(true);
    try {
      const { chatId } = await api<{ chatId: number }>('/api/chats/request', {
        method: 'POST',
        body: { username: result.user.username, content },
      });
      setIntroText('');
      setIntroFor(null);
      setResult(undefined);
      setQuery('');
      router.push(`/chat/${chatId}` as never);
    } catch (err) {
      showToast(errorText(err), { tone: 'error' });
    } finally {
      setIntroBusy(false);
    }
  };

  const requestAction = async (req: RequestSummary, action: 'accept' | 'decline' | 'cancel') => {
    setBusyChat(req.chatId);
    try {
      await api(`/api/chats/${req.chatId}/${action}`, { method: 'POST' });
      showToast(
        action === 'accept'
          ? t('chat.requestAccepted')
          : action === 'decline'
            ? t('chat.requestDeclined')
            : t('chat.requestCancelled'),
        { tone: 'success' },
      );
      await load(true);
    } catch (err) {
      showToast(errorText(err), { tone: 'error' });
    } finally {
      setBusyChat(null);
    }
  };

  const user = session?.user;
  const spotlightStyle: Partial<PigeonStyle> | undefined =
    home?.conversations.find((c) => c.pigeon?.status === 'active')?.pigeon?.style;

  return (
    <Screen>
      <KeyboardScrollView
        contentContainerStyle={styles.scroll}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => {
              setRefreshing(true);
              void load(false);
            }}
            tintColor={colors.primary}
          />
        }
        keyboardShouldPersistTaps="handled"
      >
        {/* Header */}
        <View style={styles.header}>
          <View style={styles.headerLeft}>
            <Pip animation="idle" size={48} style={spotlightStyle} />
            <View style={{ flex: 1 }}>
              <Text style={styles.eyebrow}>{t('home.eyebrow')}</Text>
              <Text style={styles.greeting} numberOfLines={1}>
                {t('home.greeting', { username: user?.username ?? '' })}
              </Text>
            </View>
          </View>
          {user ? (
            <View style={styles.headerActions}>
              <Pressable
                onPress={async () => {
                  try {
                    const outcome = await shareInvite(inviteMessage(t, user.username), t('profile.shareTitle'));
                    if (outcome === 'copied') showToast(t('profile.inviteCopied'), { tone: 'success' });
                  } catch (err) {
                    showToast(errorText(err), { tone: 'error' });
                  }
                }}
                accessibilityRole="button"
                accessibilityLabel={t('profile.shareButton')}
                hitSlop={8}
                style={styles.headerShare}
              >
                <Ionicons name="share-social-outline" size={19} color={colors.primaryDeep} />
              </Pressable>
              <Pressable onPress={() => router.push('/profile' as never)} accessibilityRole="button" hitSlop={8}>
                <Avatar emoji={user.avatarEmoji} color={user.avatarColor} size={42} />
              </Pressable>
            </View>
          ) : null}
        </View>

        {/* Spotlight */}
        <View style={styles.spotlight}>
          <View style={styles.spotlightText}>
            <Text style={styles.spotlightEyebrow}>{t('home.spotlightEyebrow')}</Text>
            <Text style={styles.spotlightTitle}>{t('home.spotlightTitle')}</Text>
            <Text style={styles.spotlightBody}>{t('home.spotlightBody')}</Text>
          </View>
          <View style={styles.spotlightPip}>
            <Pip animation="idle" size={118} style={spotlightStyle} />
          </View>
        </View>

        {/* Search */}
        <View style={styles.card}>
          <View style={styles.cardTitleRow}>
            <Ionicons name="search" size={16} color={colors.primary} />
            <Text style={styles.cardTitle}>{t('home.searchTitle')}</Text>
          </View>
          <View style={styles.searchRow}>
            <View style={{ flex: 1 }}>
              <Field
                value={query}
                onChangeText={(text) => {
                  setQuery(text);
                  if (introFor) {
                    setIntroFor(null);
                    setIntroText('');
                  }
                  if (result !== undefined && text.trim() !== result?.user.username) {
                    searchSeq.current += 1;
                    setSearching(false);
                    setResult(undefined);
                  }
                }}
                placeholder={t('home.searchPlaceholder')}
                autoCapitalize="none"
                autoCorrect={false}
                returnKeyType="search"
                onSubmitEditing={runSearch}
              />
            </View>
            <Button title={t('home.searchSubmit')} onPress={runSearch} loading={searching} />
          </View>

          {result === null ? (
            <Text style={styles.mutedText}>{t('home.searchEmpty')}</Text>
          ) : result ? (
            <View style={styles.resultCard}>
              <View style={styles.row}>
                <Avatar emoji={result.user.avatarEmoji} color={result.user.avatarColor} size={42} />
                <View style={{ flex: 1 }}>
                  <Text style={styles.username}>{result.user.username}</Text>
                  <Text style={styles.mutedSmall}>{searchResultHint(result, t)}</Text>
                </View>
              </View>
              {result.blocked ? null : !result.chat ? (
                introFor === result.user.username ? (
                  <View style={styles.introBox}>
                    <Text style={styles.label}>{t('home.introTitle')}</Text>
                    <Field
                      value={introText}
                      onChangeText={setIntroText}
                      placeholder={t('home.introPlaceholder', { username: result.user.username })}
                      multiline
                      maxLength={1000}
                    />
                    <View style={styles.buttonRow}>
                      <Button
                        title={t('common.cancel')}
                        variant="ghost"
                        size="sm"
                        onPress={() => {
                          setIntroFor(null);
                          setIntroText('');
                        }}
                      />
                      <Button
                        title={t('home.introSend')}
                        size="sm"
                        loading={introBusy}
                        disabled={!introText.trim()}
                        onPress={sendIntro}
                      />
                    </View>
                  </View>
                ) : (
                  <Button
                    title={t('home.result.write', { username: result.user.username })}
                    onPress={() => {
                      setIntroText('');
                      setIntroFor(result.user.username);
                    }}
                    size="sm"
                  />
                )
              ) : result.chat.status === 'accepted' ||
                (result.chat.status === 'pending' && !result.chat.requestedByMe) ? (
                <Button
                  title={
                    result.chat.status === 'accepted'
                      ? t('home.result.open')
                      : t('home.result.incoming')
                  }
                  onPress={() => router.push(`/chat/${result.chat!.id}` as never)}
                  size="sm"
                />
              ) : result.chat.status === 'pending' ? (
                <Button
                  title={t('home.result.requested')}
                  variant="secondary"
                  size="sm"
                  onPress={() => router.push(`/chat/${result.chat!.id}` as never)}
                />
              ) : null}
            </View>
          ) : null}
        </View>

        {/* Loading */}
        {!home && loading ? (
          <View style={styles.loadingBox}>
            <ActivityIndicator color={colors.primary} />
          </View>
        ) : null}

        {/* Initial load failed: show the error with a retry button */}
        {!home && !loading && loadError ? (
          <View style={styles.emptyCard}>
            <Text style={styles.emptyTitle}>{t('common.error')}</Text>
            <Text style={styles.mutedText}>{loadError}</Text>
            <Button title={t('common.retry')} size="sm" onPress={() => void load(false)} />
          </View>
        ) : null}

        {/* Incoming requests */}
        {home && home.incoming.length > 0 ? (
          <View style={styles.section}>
            <Text style={styles.sectionTitle}>{t('home.incomingTitle')}</Text>
            {home.incoming.map((req) => (
              <View key={req.chatId} style={styles.requestCard}>
                <View style={styles.row}>
                  <Avatar emoji={req.partner.avatarEmoji} color={req.partner.avatarColor} size={42} />
                  <View style={{ flex: 1 }}>
                    <Text style={styles.username}>{req.partner.username}</Text>
                    <Text style={styles.mutedSmall}>{t('home.incomingSub')}</Text>
                  </View>
                </View>
                <Text style={styles.preview} numberOfLines={3}>
                  {req.preview ?? t('home.noPreview')}
                </Text>
                <View style={styles.buttonRow}>
                  <Button
                    title={t('home.accept')}
                    variant="success"
                    size="sm"
                    loading={busyChat === req.chatId}
                    onPress={() => requestAction(req, 'accept')}
                  />
                  <Button
                    title={t('home.decline')}
                    variant="danger"
                    size="sm"
                    disabled={busyChat === req.chatId}
                    onPress={() => requestAction(req, 'decline')}
                  />
                </View>
              </View>
            ))}
          </View>
        ) : null}

        {/* Outgoing requests */}
        {home && home.outgoing.length > 0 ? (
          <View style={styles.section}>
            <Text style={styles.sectionTitle}>{t('home.outgoingTitle')}</Text>
            {home.outgoing.map((req) => (
              <View key={req.chatId} style={styles.requestCard}>
                <View style={styles.row}>
                  <Avatar emoji={req.partner.avatarEmoji} color={req.partner.avatarColor} size={42} />
                  <View style={{ flex: 1 }}>
                    <Text style={styles.username}>{req.partner.username}</Text>
                    <Text style={styles.mutedSmall}>{t('home.outgoingSub')}</Text>
                  </View>
                </View>
                <Text style={styles.preview} numberOfLines={3}>
                  {req.preview ?? t('home.noPreview')}
                </Text>
                <View style={styles.buttonRow}>
                  <Button
                    title={t('home.cancelRequest')}
                    variant="secondary"
                    size="sm"
                    loading={busyChat === req.chatId}
                    onPress={() => requestAction(req, 'cancel')}
                  />
                </View>
              </View>
            ))}
          </View>
        ) : null}

        {/* Dovecote */}
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>{t('home.dovecote')}</Text>
          {home && home.conversations.length === 0 ? (
            <View style={styles.emptyCard}>
              <Pip animation="sleep" size={100} style={spotlightStyle} />
              <Text style={styles.emptyTitle}>{t('home.emptyTitle')}</Text>
              <Text style={styles.mutedText}>{t('home.emptyBody')}</Text>
            </View>
          ) : null}
          {home?.conversations.map((conv) => (
            <ConversationRow
              key={conv.chatId}
              conv={conv}
              myId={user?.id ?? 0}
              locale={locale}
              onPress={() => router.push(`/chat/${conv.chatId}` as never)}
            />
          ))}
        </View>
      </KeyboardScrollView>
    </Screen>
  );
}

function searchResultHint(result: SearchResult, t: (key: string) => string): string {
  if (result.blocked) return t('home.result.blocked');
  if (!result.chat) return t('home.result.none');
  if (result.chat.status === 'accepted') return t('home.result.accepted');
  if (result.chat.status === 'declined') return t('home.result.closed');
  return result.chat.requestedByMe ? t('home.result.pending') : t('home.result.incoming');
}

function ConversationRow({
  conv,
  myId,
  locale,
  onPress,
}: {
  conv: ConversationSummary;
  myId: number;
  locale: 'it' | 'en';
  onPress: () => void;
}) {
  const { t } = useI18n();
  const last = conv.lastMessage;
  let preview = '';
  if (!last) {
    preview = '';
  } else if (last.deletedAt) {
    preview = t('home.lastDeleted');
  } else if (last.sticker) {
    preview = t('home.lastSticker');
  } else if (last.userId === null) {
    preview = `🕊️ ${last.content}`;
  } else if (last.userId === myId) {
    preview = t('home.lastYou', { text: last.content });
  } else {
    preview = last.content;
  }

  const pigeon = conv.pigeon;
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      style={({ pressed }) => [styles.convRow, pressed ? { backgroundColor: colors.surface2 } : null]}
    >
      <Avatar emoji={conv.partner.avatarEmoji} color={conv.partner.avatarColor} size={48} />
      <View style={{ flex: 1, minWidth: 0 }}>
        <View style={styles.convTop}>
          <Text style={styles.username} numberOfLines={1}>
            {conv.partner.username}
          </Text>
          <Text style={styles.time}>{formatListTime(conv.lastActivity, locale)}</Text>
        </View>
        <Text style={[styles.preview, conv.unread > 0 ? styles.previewUnread : null]} numberOfLines={1}>
          {preview || t('chat.noMessages')}
        </Text>
        {pigeon ? (
          <View style={styles.pigeonLine}>
            {pigeon.status === 'active' ? (
              <>
                <Text style={styles.pigeonChipText} numberOfLines={1}>
                  🕊️ {pigeon.name} · {t('home.hunger', { percent: pigeon.hunger })}
                </Text>
                <View style={{ width: 64 }}>
                  <HungerBar hunger={pigeon.hunger} showLabel={false} />
                </View>
              </>
            ) : (
              <Text style={styles.pigeonChipPending} numberOfLines={1}>
                🥚 {pigeon.name ? `${pigeon.name} · ` : ''}{t('home.statusPending')}
              </Text>
            )}
          </View>
        ) : null}
      </View>
      {conv.unread > 0 ? (
        <View style={styles.unreadBadge}>
          <Text style={styles.unreadText}>{conv.unread > 99 ? '99+' : conv.unread}</Text>
        </View>
      ) : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  scroll: { padding: 16, paddingBottom: 40, gap: 14 },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  headerLeft: { flexDirection: 'row', alignItems: 'center', gap: 6, flex: 1, minWidth: 0 },
  headerActions: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  headerShare: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.primarySoft,
    borderWidth: 1,
    borderColor: '#d3e0ea',
  },
  eyebrow: { fontFamily: fonts.mono, fontSize: 11, color: colors.muted, textTransform: 'uppercase', letterSpacing: 0.6 },
  greeting: { fontFamily: fonts.display, fontSize: 22, color: colors.textStrong, letterSpacing: -0.3 },
  spotlight: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.primarySoft,
    borderRadius: radius.xl,
    borderWidth: 1,
    borderColor: '#d3e0ea',
    paddingLeft: 18,
    paddingVertical: 12,
    overflow: 'hidden',
  },
  spotlightText: { flex: 1, gap: 4 },
  spotlightEyebrow: { fontFamily: fonts.mono, fontSize: 11, color: colors.primaryDeep, textTransform: 'uppercase', letterSpacing: 0.5 },
  spotlightTitle: { fontFamily: fonts.display, fontSize: 18, color: colors.textStrong },
  spotlightBody: { fontFamily: fonts.regular, fontSize: 13, color: colors.muted, lineHeight: 19 },
  spotlightPip: { width: 124, alignItems: 'center', marginLeft: -6 },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 14,
    gap: 10,
    ...shadow.sm,
  },
  cardTitleRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  cardTitle: { fontFamily: fonts.semibold, fontSize: 15, color: colors.textStrong },
  searchRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  mutedText: { fontFamily: fonts.regular, fontSize: 13, color: colors.muted, lineHeight: 19 },
  mutedSmall: { fontFamily: fonts.regular, fontSize: 12, color: colors.muted, lineHeight: 17 },
  resultCard: {
    backgroundColor: colors.surface2,
    borderRadius: radius.md,
    padding: 12,
    gap: 10,
    borderWidth: 1,
    borderColor: colors.border,
  },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  username: { fontFamily: fonts.semibold, fontSize: 15, color: colors.textStrong },
  introBox: { gap: 8 },
  label: { fontFamily: fonts.semibold, fontSize: 13, color: colors.textStrong },
  buttonRow: { flexDirection: 'row', gap: 8, flexWrap: 'wrap' },
  loadingBox: { paddingVertical: 30, alignItems: 'center' },
  section: { gap: 8 },
  sectionTitle: {
    fontFamily: fonts.mono,
    fontSize: 12,
    color: colors.muted,
    textTransform: 'uppercase',
    letterSpacing: 0.7,
    marginTop: 4,
  },
  requestCard: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 12,
    gap: 8,
  },
  preview: { fontFamily: fonts.regular, fontSize: 14, color: colors.text, lineHeight: 20 },
  previewUnread: { fontFamily: fonts.semibold, color: colors.textStrong },
  emptyCard: {
    alignItems: 'center',
    backgroundColor: colors.surface2,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    borderStyle: 'dashed',
    padding: 20,
    gap: 6,
  },
  emptyTitle: { fontFamily: fonts.display, fontSize: 17, color: colors.textStrong },
  convRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 11,
    paddingHorizontal: 10,
    borderRadius: radius.lg,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  convTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  time: { fontFamily: fonts.mono, fontSize: 11, color: colors.faint },
  pigeonLine: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 4 },
  pigeonChipText: { fontFamily: fonts.medium, fontSize: 12, color: colors.neckDeep, flexShrink: 1 },
  pigeonChipPending: { fontFamily: fonts.regular, fontSize: 12, color: colors.muted },
  unreadBadge: {
    minWidth: 24,
    height: 24,
    paddingHorizontal: 6,
    borderRadius: 999,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  unreadText: { fontFamily: fonts.semibold, fontSize: 12, color: colors.white },
});
