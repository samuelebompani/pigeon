import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, FlatList, Platform, ScrollView, View } from 'react-native';
import { Stack, useIsFocused, useLocalSearchParams, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useHome, useSecretChats, useSecretMessages } from '../../../src/data';
import { dayKey } from '../../../src/format';
import { useErrorText, useI18n } from '../../../src/i18n';
import { useAppVisible } from '../../../src/lifecycle';
import { backToChat, goBack } from '../../../src/navigation';
import type { SecretChatView } from '../../../src/secret/manager';
import type { SecretMessage } from '../../../src/secret/session';
import { SecretComposer } from '../../../src/secret-ui/Composer';
import { Letter } from '../../../src/secret-ui/Letters';
import { Airmail, Envelope, Facts, ProblemBanner, TrustBadge, usePaper, type EnvelopeMood } from '../../../src/secret-ui/Parts';
import { SafetySheet } from '../../../src/secret-ui/SafetySheet';
import { isRefused, renamedNames, safeIso, trustOf } from '../../../src/secret-ui/view';
import { Button, Header, IconButton, KEYBOARD_DISMISS, KeyboardArea, makeStyles, Press, Screen, Txt, useDialog, useTheme, UserAvatar, onHardwareBack, useBackCloses } from '../../../src/ui';

export default function SecretChat() {
  const chatId = Number(useLocalSearchParams<{ id: string }>().id);
  const router = useRouter();
  const { t } = useI18n();
  const errorText = useErrorText();
  const { confirm } = useDialog();
  const paper = usePaper();
  const { colors } = useTheme();
  const { manager, chats, status } = useSecretChats();
  const chat = chats.find((c) => c.chatId === chatId) ?? null;
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [safety, setSafety] = useState(false);
  const [settled, setSettled] = useState(false);

  // The list comes from the disk and then from the server: only after a while "not here" is an answer.
  useEffect(() => {
    if (chat) return undefined;
    const timer = setTimeout(() => setSettled(true), 4000);
    return () => clearTimeout(timer);
  }, [chat]);

  const run = async (name: string, work: () => Promise<unknown>): Promise<boolean> => {
    if (busy) return false;
    setBusy(name);
    setError(null);
    try {
      await work();
      return true;
    } catch (err) {
      setError(errorText(err));
      return false;
    } finally {
      setBusy(null);
    }
  };
  const partner = chat?.partner ?? null;
  const name = partner ? partner.displayName || partner.username : '';
  const { conversations } = useHome();
  const normalChat = partner ? conversations.find((c) => c.partner?.id === partner.id)?.chatId ?? null : null;
  const leave = useCallback(() => {
    if (normalChat === null) goBack(router, '/secret');
    else backToChat(router, normalChat);
  }, [router, normalChat]);
  const focused = useIsFocused();
  // Android's own back button does the same as the arrow.
  useEffect(() => {
    if (!focused || Platform.OS !== 'android') return undefined;
    return onHardwareBack(leave);
  }, [focused, leave]);
  useBackCloses(focused, leave); // the browser's Back too
  const startNew = () => partner && router.replace(`/secret/new?username=${encodeURIComponent(partner.username)}` as never);
  const close = async (then: () => void) => {
    if (!manager || !(await confirm({ title: t('secret.closeTitle'), body: t('secret.closeBody', { name }), confirmLabel: t('secret.closeConfirm'), danger: true }))) return;
    if (await run('close', () => manager.close(chatId))) then();
  };
  const refuse = () => manager && void run('decline', () => manager.close(chatId)).then((ok) => { if (ok) leave(); });

  let body: React.ReactNode;
  if (!chat || !manager) {
    body = status === 'unavailable' || settled
      ? <State mood="broken" title={t(status === 'unavailable' ? 'secret.unsupported' : 'secret.gone')} body={status === 'unavailable' ? t('secret.unsupportedBody') : ''}><Button title={t('common.back')} onPress={leave} /></State>
      : <View style={{ flex: 1, justifyContent: 'center' }}><ActivityIndicator color={colors.violetDeep} /></View>;
  } else if (chat.status === 'open') {
    body = <Thread chat={chat} onSafety={() => setSafety(true)} onRestart={() => void close(startNew)} />;
  } else if (chat.status === 'incoming') {
    body = (
      <State mood="sealed" title={t('secret.incomingTitle', { name })} body={t('secret.incomingBody')} error={error}>
        <Facts />
        <View style={{ flexDirection: 'row', gap: 10, justifyContent: 'center', flexWrap: 'wrap' }}>
          <Button title={t('secret.decline')} variant="secondary" size="lg" loading={busy === 'decline'} disabled={busy !== null} onPress={refuse} />
          <Button title={t('secret.accept')} icon="mail-open" size="lg" loading={busy === 'accept'} disabled={busy !== null} onPress={() => void run('accept', () => manager.accept(chatId))} />
        </View>
      </State>
    );
  } else if (isRefused(chat)) {
    body = (
      <State mood="broken" title={t('secret.refusedTitle')} body={t('secret.refusedBody', { name })} error={error}>
        <Button title={t('secret.closeAndNew')} variant="danger" loading={busy === 'close'} onPress={() => void close(startNew)} />
      </State>
    );
  } else if (chat.status === 'outgoing') {
    body = (
      <State mood="waiting" title={t('secret.outgoingTitle', { name })} body={t('secret.outgoingBody')} error={error}>
        <Button title={t('secret.withdraw')} variant="secondary" loading={busy === 'decline'} onPress={refuse} />
        <Facts />
      </State>
    );
  } else if (chat.status === 'unavailable') {
    // The letters are safe: offering a new chat here would destroy them for nothing.
    body = <State mood="broken" title={t('secret.unavailableTitle')} body={t('secret.unavailableBody')} />;
  } else if (chat.status === 'closed') {
    body = <State mood="broken" title={t('secret.closedTitle')} body={t('secret.closedBody')}><Button title={t('secret.startNew')} onPress={startNew} /></State>;
  } else {
    const lost = chat.status === 'lost';
    body = (
      <State mood={lost ? 'broken' : 'sealed'} title={t(lost ? 'secret.lostTitle' : 'secret.elsewhereTitle')} body={t(lost ? 'secret.lostBody' : 'secret.elsewhereBody')} error={error}>
        <Button title={t('secret.closeAndNew')} variant={lost ? 'primary' : 'secondary'} loading={busy === 'close'} onPress={() => void close(startNew)} />
      </State>
    );
  }

  const open = chat?.status === 'open';
  return (
    <Screen>
      {/* The iPhone swipe would go to the page before, the arrow goes to the normal chat: one way only. */}
      <Stack.Screen options={{ gestureEnabled: normalChat === null }} />
      <Header
        title={name || t('secret.title')} subtitle={open && chat ? <TrustBadge chat={chat} /> : t('secret.title')} onBack={leave}
        left={partner ? <UserAvatar user={partner} size={38} /> : undefined} onPressTitle={open ? () => setSafety(true) : undefined} titleLabel={`${name}. ${t('secret.number')}`}
        right={open ? <IconButton icon="trash-outline" label={t('secret.close')} onPress={() => void close(leave)} /> : null}
      />
      <Airmail />
      <ProblemBanner />
      {open && error ? <Txt variant="small" color="red" center style={{ padding: 8 }} accessibilityRole="alert">{error}</Txt> : null}
      <View style={paper.root}>{body}</View>
      {chat && open ? <SafetySheet visible={safety} onClose={() => setSafety(false)} chat={chat} /> : null}
    </Screen>
  );
}

function State({ mood, title, body, error, children }: { mood: EnvelopeMood; title: string; body: string; error?: string | null; children?: React.ReactNode }) {
  const { bottom } = useSafeAreaInsets();
  return (
    <ScrollView contentContainerStyle={{ flexGrow: 1, justifyContent: 'center', padding: 18, paddingBottom: bottom + 18, gap: 16 }}>
      <View style={{ alignItems: 'center', gap: 8 }}>
        <Envelope mood={mood} />
        <Txt variant="title" center>{title}</Txt>
        {body ? <Txt color="muted" center style={{ maxWidth: 400 }}>{body}</Txt> : null}
        {error ? <Txt variant="label" color="red" center accessibilityRole="alert">{error}</Txt> : null}
      </View>
      {children}
    </ScrollView>
  );
}

type Item = { letter: SecretMessage; day: boolean };

function Thread({ chat, onSafety, onRestart }: { chat: SecretChatView; onSafety: () => void; onRestart: () => void }) {
  const { t } = useI18n();
  const styles = useStyles();
  const { colors } = useTheme();
  const { top } = useSafeAreaInsets();
  const { chatId } = chat;
  const { manager } = useSecretChats();
  const { messages, loading, error } = useSecretMessages(chatId);
  const errorText = useErrorText();
  const focused = useIsFocused();
  const visible = useAppVisible();
  const [retryError, setRetryError] = useState<string | null>(null);
  const name = chat.partner.displayName || chat.partner.username;
  const trust = trustOf(chat);

  useEffect(() => {
    if (focused && visible && chat.unread > 0) void manager?.markRead(chatId).catch(() => undefined);
  }, [focused, visible, chat.unread, manager, chatId]);

  // By arrival here, because the other person decides what time a letter says. Newest first: the list is upside down.
  const items = useMemo<Item[]>(() => {
    const sorted = [...messages].sort((a, b) => a.arrivedAt - b.arrivedAt || a.id - b.id);
    const key = (m: SecretMessage) => dayKey(safeIso(m.arrivedAt));
    return sorted.map((letter, i) => ({ letter, day: i === 0 || key(sorted[i - 1]) !== key(letter) })).reverse();
  }, [messages]);
  const retry = useCallback((id: number) => {
    setRetryError(null);
    manager?.retry(chatId, id).catch((err: unknown) => setRetryError(errorText(err)));
  }, [manager, chatId, errorText]);
  const send = (text: string) => manager?.send(chatId, text) ?? Promise.reject(new Error('signed out'));

  const notes = [
    chat.missing > 0 ? t('secret.missing', { count: chat.missing }) : null,
    chat.unreadable > 0 ? t('secret.unreadable', { count: chat.unreadable }) : null,
    retryError, error ? errorText(error) : null,
  ].filter((note): note is string => note !== null);

  return (
    <KeyboardArea offset={top + 68}>
      {trust === 'unverified' ? (
        <Press onPress={onSafety} accessibilityLabel={`${t('secret.unverified')}. ${t('secret.compare')}`} style={styles.strip} testID="secret-unverified">
          <Ionicons name="shield-outline" size={22} color={colors.violetDeep} />
          <Txt variant="small" color="text" style={{ flex: 1 }}>{t('secret.unverifiedBody')}</Txt>
          <Txt variant="label" color="violetDeep">{t('secret.compare')}</Txt>
        </Press>
      ) : null}
      {trust === 'renamed' ? (
        <Press onPress={onSafety} accessibilityLabel={t('secret.renamed', renamedNames(chat))} style={[styles.strip, { backgroundColor: colors.beakSoft }]} testID="secret-renamed">
          <Ionicons name="alert-circle" size={22} color={colors.beakDeep} />
          <Txt variant="label" style={{ flex: 1 }}>{t('secret.renamed', renamedNames(chat))}</Txt>
        </Press>
      ) : null}
      {trust === 'changed' ? (
        <View style={[styles.strip, { backgroundColor: colors.redSoft, flexWrap: 'wrap' }]} accessibilityRole="alert">
          <Ionicons name="warning" size={22} color={colors.red} />
          <Txt variant="label" style={{ flex: 1, minWidth: 200 }}>{t('secret.keysChanged', { name })}</Txt>
          <Button title={t('secret.closeAndNew')} size="sm" variant="danger" onPress={onRestart} />
        </View>
      ) : null}
      <FlatList
        inverted={items.length > 0}
        data={items}
        keyExtractor={(item) => String(item.letter.id)}
        renderItem={({ item }) => <Letter letter={item.letter} day={item.day} name={name} onRetry={retry} />}
        contentContainerStyle={{ paddingVertical: 12, flexGrow: items.length ? 0 : 1 }}
        keyboardDismissMode={KEYBOARD_DISMISS}
        keyboardShouldPersistTaps="handled"
        ListEmptyComponent={loading ? undefined : (
          <View style={{ padding: 16, gap: 14, alignItems: 'center' }}>
            <Envelope mood="open" size={140} />
            <Txt variant="heading" center>{t('secret.first')}</Txt>
            <View style={{ alignSelf: 'stretch' }}><Facts compact /></View>
          </View>
        )}
        ListHeaderComponent={notes.length > 0 ? (
          <View style={{ paddingHorizontal: 16, paddingVertical: 8, gap: 6 }}>
            {notes.map((note) => <View key={note} style={styles.note}><Txt variant="small" color="textStrong" center>{note}</Txt></View>)}
          </View>
        ) : undefined}
      />
      <SecretComposer onSend={send} disabled={chat.keysChanged} />
    </KeyboardArea>
  );
}

const useStyles = makeStyles(({ colors, radius }) => ({
  strip: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 52, paddingHorizontal: 14, paddingVertical: 8, backgroundColor: colors.surface, borderBottomWidth: 1, borderBottomColor: colors.border },
  note: { backgroundColor: colors.beakSoft, borderRadius: radius.md, paddingHorizontal: 12, paddingVertical: 8 },
}));
