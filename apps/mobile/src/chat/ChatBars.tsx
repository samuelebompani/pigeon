// Bars around the conversation: header, search, pinned message, and what replaces the composer when you cannot write.
import React, { useEffect, useRef, useState } from 'react';
import { TextInput, View, type TextInputInstance } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import type { MessageV2 } from '@pigeon/shared';
import { chats, chatTitle, displayName, useOnline, usePresence, useTyping, type ChatInfo } from '../data';
import { formatLastSeen } from '../format';
import { useErrorText, useI18n } from '../i18n';
import { messagePreview } from '../message-preview';
import { fonts, makeStyles, useTheme } from '../theme';
import { BottomInset, Button, ChatAvatar, Header, IconButton, Press, Txt, useDialog, useToast } from '../ui';
import { plainText } from './text';

function Subtitle({ info }: { info: ChatInfo }) {
  const { t, locale } = useI18n();
  const typing = useTyping(info.chatId);
  const presence = usePresence(info.partner?.id);
  const online = useOnline();
  let text: string;
  let live = false;
  if (info.status === 'blocked') text = t('chat.statusBlocked');
  else if (info.rawStatus === 'pending') text = t('chat.statusPending');
  else if (info.rawStatus === 'declined') text = t('chat.statusDeclined');
  else if (!online) text = t('common.connecting');
  else if (typing.length > 0) {
    live = true;
    text = info.kind === 'direct' ? t('chat.typingShort') : typing.length === 1 ? t('chat.typing', { username: displayName(typing[0]) }) : t('chat.typingMany', { count: typing.length });
  } else if (info.kind === 'group') text = t('groups.members', { count: info.group.memberCount });
  else if (presence.online) {
    live = true;
    text = t('common.online');
  } else text = presence.lastSeenAt ? t('chat.lastSeen', { when: formatLastSeen(presence.lastSeenAt, locale) }) : `@${info.partner.username}`;
  return <Txt variant="small" color={live ? 'primary' : 'muted'} numberOfLines={1} testID="subtitle">{text}</Txt>;
}

export function ChatHeader({ info, onInfo, onSearch, onMenu }: {
  info: ChatInfo; onInfo: () => void; onSearch: () => void; onMenu: (at: { x: number; y: number }) => void;
}) {
  const { t } = useI18n();
  const { colors } = useTheme();
  const title = chatTitle(info);
  return (
    <Header
      title={title} titleLabel={t('chat.openInfo', { name: title })} onPressTitle={onInfo} left={<ChatAvatar chat={info} size={42} />} subtitle={<Subtitle info={info} />}
      right={(
        <>
          {info.rawStatus === 'accepted' ? <IconButton icon="search" label={t('chat.search')} onPress={onSearch} /> : null}
          <Press
            onPress={(e) => onMenu({ x: e.nativeEvent.pageX, y: e.nativeEvent.pageY })} effect="highlight" accessibilityLabel={t('chat.conversationOptions')}
            style={{ width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' }} testID="chat-menu"
          >
            <Ionicons name="ellipsis-vertical" size={21} color={colors.textStrong} />
          </Press>
        </>
      )}
    />
  );
}

/** Looks through the whole chat, not only what is loaded. Up goes back in time. */
export function SearchBar({ chatId, onJump, onClose }: { chatId: number; onJump: (messageId: number) => void; onClose: () => void }) {
  const { t } = useI18n();
  const { colors } = useTheme();
  const styles = useStyles();
  const errorText = useErrorText();
  const { showToast } = useToast();
  const [query, setQuery] = useState('');
  const [found, setFound] = useState<{ ids: number[]; at: number } | null>(null);
  const input = useRef<TextInputInstance>(null);
  const jump = useRef(onJump);
  jump.current = onJump;
  useEffect(() => {
    const q = query.trim();
    if (q.length < 2) {
      setFound(null);
      return undefined;
    }
    const abort = new AbortController();
    const timer = setTimeout(() => {
      chats.search(chatId, q, abort.signal).then(({ results }) => {
        if (abort.signal.aborted) return;
        const ids = results.map((m) => m.id).sort((a, b) => b - a);
        setFound({ ids, at: 0 });
        if (ids.length) jump.current(ids[0]);
      }, (err: unknown) => {
        if (!abort.signal.aborted) showToast(errorText(err), { tone: 'error' });
      });
    }, 280);
    return () => {
      clearTimeout(timer);
      abort.abort();
    };
  }, [chatId, query, errorText, showToast]);
  const step = (by: number) => {
    if (!found?.ids.length) return;
    const at = (found.at + by + found.ids.length) % found.ids.length;
    setFound({ ...found, at });
    onJump(found.ids[at]);
  };
  const none = found?.ids.length === 0;
  return (
    <View style={styles.search}>
      <IconButton icon="chevron-back" label={t('common.close')} iconSize={24} onPress={onClose} />
      <TextInput
        ref={input} value={query} onChangeText={setQuery} autoFocus placeholder={t('chat.searchPlaceholder')} placeholderTextColor={colors.faint}
        accessibilityLabel={t('chat.search')} returnKeyType="search" onSubmitEditing={() => step(1)} submitBehavior="submit" style={styles.searchInput} testID="search-input"
        onKeyPress={(e) => {
          if (e.nativeEvent.key === 'Escape') onClose();
        }}
      />
      {found ? <Txt variant="small" color={none ? 'red' : 'muted'} testID="search-count">{none ? t('chat.search.none') : `${found.at + 1}/${found.ids.length}`}</Txt> : null}
      <IconButton icon="chevron-up" label={t('chat.search.older')} disabled={!found?.ids.length} onPress={() => step(1)} />
      <IconButton icon="chevron-down" label={t('chat.search.newer')} disabled={!found?.ids.length} onPress={() => step(-1)} />
    </View>
  );
}

export function PinnedBar({ message, onPress, onUnpin }: { message: MessageV2; onPress: () => void; onUnpin: () => void }) {
  const { t } = useI18n();
  const { colors } = useTheme();
  const styles = useStyles();
  return (
    <View style={styles.pinned} testID="pinned">
      <Press onPress={onPress} accessibilityLabel={t('chat.jumpToMessage')} style={{ flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 46 }}>
        <Ionicons name="pin" size={17} color={colors.pinkDeep} />
        <View style={{ flex: 1, minWidth: 0 }}>
          <Txt variant="caption" color="pinkDeep">{t('chat.pinned')}</Txt>
          <Txt variant="small" numberOfLines={1} color="text">{plainText(messagePreview(message, t))}</Txt>
        </View>
      </Press>
      <IconButton icon="close" label={t('chat.unpin')} iconSize={18} onPress={onUnpin} />
    </View>
  );
}

/** Instead of the composer: a request to answer, a block, a declined chat. */
export function Gate({ info, onLeave }: { info: ChatInfo; onLeave: () => void }) {
  const { t } = useI18n();
  const styles = useStyles();
  const errorText = useErrorText();
  const { showToast } = useToast();
  const { confirm } = useDialog();
  const [busy, setBusy] = useState<string | null>(null);
  const name = chatTitle(info);
  const run = async (id: string, call: () => Promise<unknown>, done: string) => {
    setBusy(id);
    try {
      await call();
      showToast(done, { tone: 'success' });
      return true;
    } catch (err) {
      showToast(errorText(err), { tone: 'error' });
      return false;
    } finally {
      setBusy(null);
    }
  };
  const decline = async () => {
    if (await confirm({ title: t('chat.declineTitle'), body: t('chat.declineBody', { name }), confirmLabel: t('home.decline'), danger: true })) {
      await run('decline', () => chats.decline(info.chatId), t('chat.requestDeclined'));
    }
  };
  let title = t('chat.blockedByOther');
  let body: string | null = t('chat.blockedByOtherBody');
  let buttons: React.ReactNode = null;
  if (info.blockedByMe) {
    title = t('chat.blockedByMe', { username: name });
    body = t('chat.blockedByMeBody');
    buttons = <Button title={t('chat.unblock', { username: name })} variant="secondary" loading={busy === 'unblock'} onPress={() => void run('unblock', () => chats.unblock(info.chatId), t('chat.unblockedDone', { username: name }))} />;
  } else if (info.canAccept) {
    title = t('chat.requestBanner', { username: name });
    body = null;
    buttons = (
      <>
        <Button title={t('home.decline')} variant="secondary" disabled={busy !== null} loading={busy === 'decline'} onPress={() => void decline()} style={{ flex: 1 }} />
        <Button title={t('home.accept')} variant="pink" disabled={busy !== null} loading={busy === 'accept'} onPress={() => void run('accept', () => chats.accept(info.chatId), t('chat.requestAccepted'))} style={{ flex: 1 }} />
      </>
    );
  } else if (info.canCancel) {
    title = t('chat.placeholderPendingOutgoing');
    body = t('chat.pendingSent', { username: name });
    buttons = (
      <Button
        title={t('chat.cancelRequest')} variant="ghost" loading={busy === 'cancel'}
        onPress={() => void confirm({ title: t('chat.cancelRequestTitle'), confirmLabel: t('chat.cancelRequest'), danger: true }).then(async (yes) => {
          if (yes && await run('cancel', () => chats.cancelRequest(info.chatId), t('chat.requestCancelled'))) onLeave();
        })}
      />
    );
  } else if (info.rawStatus === 'declined') {
    title = t('chat.placeholderDeclined');
    body = null;
  }
  return (
    <View style={styles.gate} testID="gate">
      <Txt variant="heading" center>{title}</Txt>
      {body ? <Txt variant="small" center>{body}</Txt> : null}
      {buttons ? <View style={{ flexDirection: 'row', gap: 10, alignSelf: 'stretch', justifyContent: 'center', marginTop: 4 }}>{buttons}</View> : null}
      <BottomInset />
    </View>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  search: { flexDirection: 'row', alignItems: 'center', gap: 2, minHeight: 60, paddingHorizontal: 8, borderBottomWidth: 1, borderBottomColor: colors.border },
  searchInput: { flex: 1, minWidth: 0, height: 44, fontFamily: fonts.regular, fontSize: 16, color: colors.textStrong, outlineStyle: 'none' } as object,
  pinned: { flexDirection: 'row', alignItems: 'center', paddingLeft: 16, paddingRight: 6, backgroundColor: colors.surface, borderBottomWidth: 1, borderBottomColor: colors.border },
  gate: { padding: 16, gap: 6, alignItems: 'center', backgroundColor: colors.surface, borderTopWidth: 1, borderTopColor: colors.border },
}));
