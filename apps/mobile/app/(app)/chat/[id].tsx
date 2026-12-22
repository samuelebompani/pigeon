import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import {
  DISAPPEARING_OPTIONS,
  MESSAGE_STICKERS,
  REACTION_EMOJIS,
  REPORT_REASONS,
  type ChatState,
  type Message,
  type PigeonState,
  type PigeonStyle,
  type ReportReason,
} from '@pigeon/shared';
import { Screen } from '../../../src/components/Screen';
import { Avatar } from '../../../src/components/Avatar';
import { Button } from '../../../src/components/Button';
import { Field } from '../../../src/components/Field';
import { Sheet } from '../../../src/components/Sheet';
import { MessageBubble } from '../../../src/components/MessageBubble';
import { Composer } from '../../../src/components/Composer';
import { StickerPicker } from '../../../src/components/StickerPicker';
import { PigeonBar } from '../../../src/components/PigeonBar';
import { api, ApiRequestError } from '../../../src/api';
import { useAuth } from '../../../src/auth';
import { useErrorText, useI18n } from '../../../src/i18n';
import { setFocusChat, useRealtime } from '../../../src/realtime';
import { useToast } from '../../../src/toast';
import { colors, fonts, radius } from '../../../src/theme';
import { dayKey, formatDay } from '../../../src/format';

type ChatAction = 'accept' | 'decline' | 'cancel';

export default function ChatScreen() {
  const params = useLocalSearchParams<{ id: string }>();
  const chatId = Number(params.id);
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { session } = useAuth();
  const myId = session?.user.id ?? 0;
  const { t, locale } = useI18n();
  const errorText = useErrorText();
  const { showToast } = useToast();

  const [chat, setChatState] = useState<ChatState | null>(null);
  const chatRef = useRef<ChatState | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const messagesRef = useRef<Message[]>([]);
  const [pinned, setPinnedState] = useState<Message | null>(null);
  const pinnedRef = useRef<Message | null>(null);
  const [pigeon, setPigeon] = useState<PigeonState | null>(null);
  const [partnerRead, setPartnerRead] = useState(0);
  const [typing, setTyping] = useState(false);
  const [firstUnreadId, setFirstUnreadId] = useState<number | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [replying, setReplying] = useState<Message | null>(null);
  const [editing, setEditing] = useState<Message | null>(null);
  const [selected, setSelected] = useState<Message | null>(null);
  const [stickersOpen, setStickersOpen] = useState(false);
  const [stickerSending, setStickerSending] = useState(false);
  const [optionsOpen, setOptionsOpen] = useState(false);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [reportOpen, setReportOpen] = useState(false);
  const [reportReason, setReportReason] = useState<ReportReason>('spam');
  const [reportDetails, setReportDetails] = useState('');

  const listRef = useRef<FlatList<Message>>(null);
  const focusedRef = useRef(false);
  const readSentRef = useRef(0);
  const typingSentRef = useRef(0);
  const typingStopTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const typingHideTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const setPinned = useCallback((value: Message | null) => {
    pinnedRef.current = value;
    setPinnedState(value);
  }, []);

  const setChat = useCallback((value: ChatState | null) => {
    chatRef.current = value;
    setChatState(value);
  }, []);

  const setMessagesBoth = useCallback((updater: (prev: Message[]) => Message[]) => {
    setMessages((prev) => {
      const next = updater(prev);
      messagesRef.current = next;
      return next;
    });
  }, []);

  const markRead = useCallback(
    async (lastMessageId: number) => {
      const current = chatRef.current;
      if (!current || current.rawStatus !== 'accepted') return;
      if (!focusedRef.current) return;
      if (lastMessageId <= readSentRef.current) return;
      readSentRef.current = lastMessageId;
      try {
        await api(`/api/chats/${chatId}/read`, { method: 'POST', body: { lastMessageId } });
      } catch {
        // allow a retry on the next message
        if (readSentRef.current === lastMessageId) readSentRef.current = 0;
      }
    },
    [chatId],
  );
  const markReadRef = useRef(markRead);
  markReadRef.current = markRead;

  const applyState = useCallback(
    (state: ChatState) => {
      setChat(state);
      setMessagesBoth(() => state.messages);
      setPinned(state.pinned);
      setPigeon(state.pigeon);
      setPartnerRead(state.partnerReadMessageId);
      setFirstUnreadId(state.firstUnreadId);
      setHasMore(state.hasMore);
    },
    [setChat, setMessagesBoth, setPinned],
  );

  const load = useCallback(
    async (initial = false) => {
      if (!Number.isFinite(chatId)) {
        setLoadError(t('error.chat.not_found'));
        setLoading(false);
        return;
      }
      try {
        const state = await api<ChatState>(`/api/chats/${chatId}`);
        applyState(state);
        setLoadError(null);
        readSentRef.current = 0;
        const last = state.messages[state.messages.length - 1];
        if (last) void markReadRef.current(last.id);
      } catch (err) {
        if (initial) setLoadError(errorText(err));
        else showToast(errorText(err), { tone: 'error' });
      } finally {
        setLoading(false);
      }
    },
    [chatId, applyState, errorText, showToast, t],
  );

  const replaceMessage = useCallback(
    (message: Message) => {
      setMessagesBoth((prev) => prev.map((m) => (m.id === message.id ? message : m)));
    },
    [setMessagesBoth],
  );

  const appendMessage = useCallback(
    (message: Message) => {
      setMessagesBoth((prev) => {
        const existing = prev.findIndex((m) => m.id === message.id);
        if (existing >= 0) {
          const copy = [...prev];
          copy[existing] = message;
          return copy;
        }
        return [...prev, message].sort((a, b) => a.id - b.id);
      });
    },
    [setMessagesBoth],
  );

  const catchUp = useCallback(async () => {
    const last = messagesRef.current[messagesRef.current.length - 1];
    try {
      if (!last) {
        await load(false);
        return;
      }
      const { messages: missed } = await api<{ messages: Message[] }>(
        `/api/chats/${chatId}/messages?after=${last.id}`,
      );
      for (const message of missed) appendMessage(message);
      if (missed.length > 0) {
        const newest = missed[missed.length - 1];
        if (newest.userId !== myId && focusedRef.current) void markReadRef.current(newest.id);
      }
    } catch {
      // the next reconnect will try again
    }
  }, [appendMessage, chatId, load, myId]);

  useFocusEffect(
    useCallback(() => {
      focusedRef.current = true;
      setFocusChat(chatId);
      void load(true);
      return () => {
        focusedRef.current = false;
        setFocusChat(null);
        if (typingStopTimer.current) clearTimeout(typingStopTimer.current);
        void api(`/api/chats/${chatId}/typing`, { method: 'POST', body: { typing: false } }).catch(() => undefined);
        typingSentRef.current = 0;
      };
    }, [chatId, load]),
  );

  useEffect(
    () => () => {
      if (typingStopTimer.current) clearTimeout(typingStopTimer.current);
      if (typingHideTimer.current) clearTimeout(typingHideTimer.current);
    },
    [],
  );

  // --- Realtime events for this chat ---
  useRealtime((event) => {
    if (event.type === 'ws:connected') {
      if (messagesRef.current.length > 0) void catchUp();
      return;
    }
    if (event.type === 'hello' || event.type === 'pong' || event.type === 'ws:disconnected') return;
    if (!('chatId' in event) || event.chatId !== chatId) return;

    switch (event.type) {
      case 'message:new': {
        const isKnown = messagesRef.current.some((m) => m.id === event.message.id);
        appendMessage(event.message);
        if (event.message.userId !== myId) {
          setTyping(false);
          if (focusedRef.current) void markReadRef.current(event.message.id);
        }
        if (!isKnown && event.message.userId === myId) {
          setTimeout(() => listRef.current?.scrollToOffset({ offset: 0, animated: true }), 60);
        }
        break;
      }
      case 'message:updated':
        replaceMessage(event.message);
        if (pinnedRef.current?.id === event.message.id) {
          setPinned(event.message.deletedAt ? null : event.message);
        }
        break;
      case 'message:removed':
        setMessagesBoth((prev) => prev.filter((m) => m.id !== event.messageId));
        if (pinnedRef.current?.id === event.messageId) setPinned(null);
        break;
      case 'typing':
        if (event.userId !== myId) {
          setTyping(event.typing);
          if (typingHideTimer.current) clearTimeout(typingHideTimer.current);
          if (event.typing) {
            typingHideTimer.current = setTimeout(() => setTyping(false), 6000);
          }
        }
        break;
      case 'chat:read':
        if (event.userId !== myId) {
          setPartnerRead((prev) => Math.max(prev, event.lastReadMessageId));
        }
        break;
      case 'chat:pinned':
        setPinned(event.pinned);
        break;
      case 'chat:disappearing':
        setChat(chatRef.current ? { ...chatRef.current, disappearingSeconds: event.seconds } : chatRef.current);
        break;
      case 'pigeon:updated':
        setPigeon(event.pigeon);
        break;
      case 'chat:updated':
        void load(false);
        break;
      default:
        break;
    }
  });

  // --- Actions ---
  const sendTyping = useCallback(
    async (typingValue: boolean) => {
      try {
        await api(`/api/chats/${chatId}/typing`, { method: 'POST', body: { typing: typingValue } });
      } catch {
        // typing is best-effort
      }
    },
    [chatId],
  );

  const notifyTyping = useCallback(() => {
    const current = chatRef.current;
    if (!current || current.rawStatus !== 'accepted') return;
    const now = Date.now();
    if (now - typingSentRef.current > 2500) {
      typingSentRef.current = now;
      void sendTyping(true);
    }
    if (typingStopTimer.current) clearTimeout(typingStopTimer.current);
    typingStopTimer.current = setTimeout(() => {
      typingSentRef.current = 0;
      void sendTyping(false);
    }, 3200);
  }, [sendTyping]);

  const stopTyping = useCallback(() => {
    if (typingStopTimer.current) clearTimeout(typingStopTimer.current);
    if (typingSentRef.current !== 0) {
      typingSentRef.current = 0;
      void sendTyping(false);
    }
  }, [sendTyping]);

  const sendText = useCallback(
    async (text: string): Promise<boolean> => {
      try {
        if (editing) {
          const { message } = await api<{ message: Message }>(`/api/messages/${editing.id}`, {
            method: 'PATCH',
            body: { content: text },
          });
          replaceMessage(message);
          setEditing(null);
          stopTyping();
          return true;
        }
        const { message } = await api<{ message: Message }>(`/api/chats/${chatId}/messages`, {
          method: 'POST',
          body: { content: text, replyToId: replying?.id ?? null },
        });
        appendMessage(message);
        setReplying(null);
        stopTyping();
        setTimeout(() => listRef.current?.scrollToOffset({ offset: 0, animated: true }), 60);
        return true;
      } catch (err) {
        showToast(errorText(err), { tone: 'error' });
        if (err instanceof ApiRequestError && (err.code === 'chat.edit_window' || err.code === 'chat.message_deleted')) {
          setEditing(null);
        }
        return false;
      }
    },
    [appendMessage, chatId, editing, errorText, replying, replaceMessage, showToast, stopTyping],
  );

  const sendSticker = useCallback(
    async (sticker: (typeof MESSAGE_STICKERS)[number]) => {
      setStickerSending(true);
      try {
        const { message } = await api<{ message: Message }>(`/api/chats/${chatId}/messages`, {
          method: 'POST',
          body: { sticker },
        });
        appendMessage(message);
        setStickersOpen(false);
        setReplying(null);
        setTimeout(() => listRef.current?.scrollToOffset({ offset: 0, animated: true }), 60);
      } catch (err) {
        showToast(errorText(err), { tone: 'error' });
      } finally {
        setStickerSending(false);
      }
    },
    [appendMessage, chatId, errorText, showToast],
  );

  const reactToMessage = useCallback(
    async (message: Message, emoji: string) => {
      setSelected(null);
      try {
        const { message: updated } = await api<{ message: Message }>(`/api/messages/${message.id}/reactions`, {
          method: 'POST',
          body: { emoji },
        });
        replaceMessage(updated);
      } catch (err) {
        showToast(errorText(err), { tone: 'error' });
      }
    },
    [errorText, replaceMessage, showToast],
  );

  const togglePin = useCallback(
    async (message: Message) => {
      setSelected(null);
      try {
        if (pinnedRef.current?.id === message.id) {
          await api(`/api/chats/${chatId}/pin`, { method: 'DELETE' });
          setPinned(null);
        } else {
          const { pinned: next } = await api<{ pinned: Message | null }>(`/api/chats/${chatId}/pin`, {
            method: 'POST',
            body: { messageId: message.id },
          });
          setPinned(next);
        }
      } catch (err) {
        showToast(errorText(err), { tone: 'error' });
      }
    },
    [chatId, errorText, setPinned, showToast],
  );

  const toggleBookmark = useCallback(
    async (message: Message) => {
      setSelected(null);
      try {
        const { bookmarked, message: updated } = await api<{ bookmarked: boolean; message: Message | null }>(
          `/api/messages/${message.id}/bookmark`,
          { method: 'POST' },
        );
        if (updated) replaceMessage(updated);
        showToast(bookmarked ? t('chat.bookmarked') : t('chat.unbookmarked'));
      } catch (err) {
        showToast(errorText(err), { tone: 'error' });
      }
    },
    [errorText, replaceMessage, showToast, t],
  );

  const deleteMessage = useCallback(
    async (message: Message) => {
      setSelected(null);
      try {
        const { message: updated } = await api<{ message: Message }>(`/api/messages/${message.id}`, {
          method: 'DELETE',
        });
        replaceMessage(updated);
      } catch (err) {
        showToast(errorText(err), { tone: 'error' });
      }
    },
    [errorText, replaceMessage, showToast],
  );

  const chatAction = useCallback(
    async (action: ChatAction) => {
      setBusyAction(action);
      try {
        await api(`/api/chats/${chatId}/${action}`, { method: 'POST' });
        showToast(
          action === 'accept'
            ? t('chat.requestAccepted')
            : action === 'decline'
              ? t('chat.requestDeclined')
              : t('chat.requestCancelled'),
          { tone: 'success' },
        );
        await load(false);
      } catch (err) {
        showToast(errorText(err), { tone: 'error' });
      } finally {
        setBusyAction(null);
      }
    },
    [chatId, errorText, load, showToast, t],
  );

  const toggleBlock = useCallback(async () => {
    const current = chatRef.current;
    if (!current) return;
    setBusyAction('block');
    try {
      if (current.blockedByMe) {
        await api(`/api/chats/${chatId}/block`, { method: 'DELETE' });
        showToast(t('chat.unblockedDone', { username: current.partner.username }), { tone: 'success' });
      } else {
        await api(`/api/chats/${chatId}/block`, { method: 'POST' });
        showToast(t('chat.blockedDone', { username: current.partner.username }), { tone: 'success' });
      }
      await load(false);
    } catch (err) {
      showToast(errorText(err), { tone: 'error' });
    } finally {
      setBusyAction(null);
      setOptionsOpen(false);
    }
  }, [chatId, errorText, load, showToast, t]);

  const submitReport = useCallback(async () => {
    setBusyAction('report');
    try {
      await api(`/api/chats/${chatId}/report`, {
        method: 'POST',
        body: { reason: reportReason, details: reportDetails.trim() },
      });
      showToast(t('chat.reported'), { tone: 'success' });
      setReportOpen(false);
      setReportDetails('');
      setOptionsOpen(false);
    } catch (err) {
      showToast(errorText(err), { tone: 'error' });
    } finally {
      setBusyAction(null);
    }
  }, [chatId, errorText, reportDetails, reportReason, showToast, t]);

  const setDisappearing = useCallback(
    async (seconds: number) => {
      try {
        await api(`/api/chats/${chatId}/disappearing`, { method: 'POST', body: { seconds } });
        const current = chatRef.current;
        if (current) setChat({ ...current, disappearingSeconds: seconds });
        showToast(t('chat.disappearingChanged', { label: t(`disappearing.${seconds}`) }), { tone: 'success' });
      } catch (err) {
        showToast(errorText(err), { tone: 'error' });
      }
    },
    [chatId, errorText, setChat, showToast, t],
  );

  const loadOlder = useCallback(async () => {
    if (loadingOlder || !hasMore) return;
    const oldest = messagesRef.current[0];
    if (!oldest) return;
    setLoadingOlder(true);
    try {
      const { messages: older, hasMore: more } = await api<{ messages: Message[]; hasMore: boolean }>(
        `/api/chats/${chatId}/messages?before=${oldest.id}`,
      );
      setHasMore(more);
      if (older.length > 0) {
        setMessagesBoth((prev) => {
          const known = new Set(prev.map((m) => m.id));
          return [...older.filter((m) => !known.has(m.id)), ...prev];
        });
      }
    } catch (err) {
      showToast(errorText(err), { tone: 'error' });
    } finally {
      setLoadingOlder(false);
    }
  }, [chatId, errorText, hasMore, loadingOlder, setMessagesBoth, showToast]);

  // --- Derived ---
  const reversed = useMemo(() => [...messages].reverse(), [messages]);
  const partner = chat?.partner;
  const pigeonStyle: Partial<PigeonStyle> | null = pigeon?.style ?? null;

  const jumpToMessage = useCallback(
    (messageId: number) => {
      const index = reversed.findIndex((m) => m.id === messageId);
      if (index < 0) return;
      try {
        listRef.current?.scrollToIndex({ index, viewPosition: 0.4, animated: true });
      } catch {
        listRef.current?.scrollToOffset({ offset: 0, animated: true });
      }
    },
    [reversed],
  );

  const renderItem = useCallback(
    ({ item, index }: { item: Message; index: number }) => {
      if (!chat || !partner) return null;
      // In the reversed array, index + 1 is the chronologically previous message.
      const previous = reversed[index + 1];
      const showDay = !previous || dayKey(previous.createdAt) !== dayKey(item.createdAt);
      const showUnread = firstUnreadId !== null && item.id === firstUnreadId;
      const isAccepted = chat.rawStatus === 'accepted';
      return (
        <View>
          {showDay ? (
            <View style={styles.dayRow}>
              <Text style={styles.dayText}>{formatDay(item.createdAt, locale)}</Text>
            </View>
          ) : null}
          {showUnread ? (
            <View style={styles.unreadRow}>
              <View style={styles.unreadLine} />
              <Text style={styles.unreadLabel}>{t('chat.newMessages')}</Text>
              <View style={styles.unreadLine} />
            </View>
          ) : null}
          <MessageBubble
            message={item}
            myId={myId}
            partner={partner}
            pigeonName={pigeon?.name ?? null}
            pigeonStyle={pigeonStyle}
            partnerReadMessageId={partnerRead}
            showTicks={isAccepted && !item.sticker && item.userId === myId}
            onLongPress={setSelected}
            onReact={reactToMessage}
          />
        </View>
      );
    },
    [chat, firstUnreadId, locale, myId, partner, partnerRead, pigeon?.name, pigeonStyle, reactToMessage, reversed, t],
  );

  // --- Render ---
  if (loading && !chat) {
    return (
      <Screen>
        <View style={styles.centered}>
          <ActivityIndicator color={colors.primary} />
          <Text style={styles.mutedText}>{t('chat.loading')}</Text>
        </View>
      </Screen>
    );
  }

  if (!chat || !partner) {
    return (
      <Screen>
        <View style={styles.centered}>
          <Text style={styles.errorTitle}>{loadError ?? t('common.error')}</Text>
          <Button title={t('common.back')} onPress={() => router.replace('/home' as never)} />
        </View>
      </Screen>
    );
  }

  const statusLabel =
    chat.status === 'blocked'
      ? t('chat.statusBlocked')
      : chat.rawStatus === 'accepted'
        ? t('chat.statusAccepted')
        : chat.rawStatus === 'pending'
          ? t('chat.statusPending')
          : t('chat.statusDeclined');

  const selectedReaction = selected?.reactions.find((r) => r.mine)?.emoji ?? null;

  return (
    <Screen edges={['top', 'left', 'right']}>
      {/* Header */}
      <View style={styles.header}>
        <Pressable
          onPress={() => (router.canGoBack() ? router.back() : router.replace('/home' as never))}
          hitSlop={10}
          accessibilityRole="button"
          accessibilityLabel={t('common.back')}
          style={styles.headerBtn}
        >
          <Ionicons name="chevron-back" size={24} color={colors.textStrong} />
        </Pressable>
        <Pressable
          style={styles.headerCenter}
          onPress={() => setOptionsOpen(true)}
          accessibilityRole="button"
        >
          <Avatar emoji={partner.avatarEmoji} color={partner.avatarColor} size={38} />
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={styles.headerName} numberOfLines={1}>
              {partner.username}
            </Text>
            <Text
              style={[styles.headerSub, typing ? styles.headerSubTyping : null]}
              numberOfLines={1}
            >
              {typing ? t('chat.typing', { username: partner.username }) : statusLabel}
            </Text>
          </View>
        </Pressable>
        <Pressable
          onPress={() => setOptionsOpen(true)}
          hitSlop={10}
          accessibilityRole="button"
          accessibilityLabel={t('chat.conversationOptions')}
          style={styles.headerBtn}
        >
          <Ionicons name="ellipsis-horizontal" size={22} color={colors.textStrong} />
        </Pressable>
      </View>

      {/* Pinned banner */}
      {pinned ? (
        <View style={styles.pinnedBar}>
          <Pressable style={styles.pinnedMain} onPress={() => jumpToMessage(pinned.id)} accessibilityRole="button">
            <Text style={styles.pinnedLabel}>📌 {t('chat.pinned')}</Text>
            <Text style={styles.pinnedText} numberOfLines={1}>
              {pinned.sticker ? t(`sticker.${pinned.sticker}`) : pinned.content}
            </Text>
          </Pressable>
          <Pressable onPress={() => togglePin(pinned)} hitSlop={10} accessibilityRole="button" accessibilityLabel={t('chat.unpin')}>
            <Ionicons name="close" size={18} color={colors.violet} />
          </Pressable>
        </View>
      ) : null}

      {/* Dovecote strip */}
      {chat.rawStatus === 'accepted' && chat.status !== 'blocked' ? (
        <PigeonBar
          chatId={chatId}
          pigeon={pigeon}
          partner={partner}
          onOpenNest={() => router.push(`/nest/${chatId}` as never)}
        />
      ) : null}

      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        keyboardVerticalOffset={0}
      >
        <FlatList
          ref={listRef}
          data={reversed}
          inverted
          keyExtractor={(item) => String(item.id)}
          renderItem={renderItem}
          contentContainerStyle={styles.listContent}
          keyboardShouldPersistTaps="handled"
          onEndReached={() => void loadOlder()}
          onEndReachedThreshold={0.25}
          ListFooterComponent={
            loadingOlder ? (
              <View style={styles.olderLoading}>
                <ActivityIndicator size="small" color={colors.primary} />
              </View>
            ) : undefined
          }
          ListEmptyComponent={
            <View style={styles.emptyChat}>
              <Text style={styles.mutedText}>{t('chat.noMessages')}</Text>
            </View>
          }
          onScrollToIndexFailed={() => listRef.current?.scrollToOffset({ offset: 0, animated: true })}
        />

        {/* Footer: composer or contextual bar */}
        <View style={{ paddingBottom: Platform.OS === 'web' ? 10 : Math.max(insets.bottom, 8), backgroundColor: colors.surface }}>
          {chat.canSend ? (
            <Composer
              key={editing ? `edit-${editing.id}` : 'compose'}
              initialText={editing?.content ?? ''}
              placeholder={t('chat.placeholder', { username: partner.username })}
              sendAccessibilityLabel={t('chat.send')}
              onSend={sendText}
              onTyping={notifyTyping}
              onOpenStickers={() => setStickersOpen(true)}
              banner={
                editing
                  ? {
                      label: t('chat.editing'),
                      text: editing.content,
                      onCancel: () => setEditing(null),
                    }
                  : replying
                    ? {
                        label: t('chat.replyTo', {
                          name:
                            replying.userId === myId
                              ? t('common.you')
                              : replying.userId === null
                                ? pigeon?.name ?? 'Pip'
                                : partner.username,
                        }),
                        text: replying.sticker ? t(`sticker.${replying.sticker}`) : replying.content,
                        onCancel: () => setReplying(null),
                      }
                    : null
              }
            />
          ) : (
            <FooterGate
              chat={chat}
              busyAction={busyAction}
              onChatAction={chatAction}
              onUnblock={toggleBlock}
              t={t}
            />
          )}
        </View>
      </KeyboardAvoidingView>

      {/* Long-press message actions */}
      <Sheet visible={selected !== null} onClose={() => setSelected(null)}>
        {selected ? (
          <View style={{ gap: 12 }}>
            <View style={styles.emojiRow}>
              {REACTION_EMOJIS.map((emoji) => {
                const active = selectedReaction === emoji;
                return (
                  <Pressable
                    key={emoji}
                    onPress={() => reactToMessage(selected, emoji)}
                    accessibilityRole="button"
                    accessibilityLabel={`${t('chat.reactions')}: ${emoji}`}
                    style={[styles.emojiBtn, active ? styles.emojiBtnActive : null]}
                  >
                    <Text style={{ fontSize: 24 }}>{emoji}</Text>
                  </Pressable>
                );
              })}
            </View>
            {!selected.deletedAt ? (
              <SheetAction
                icon="arrow-undo-outline"
                label={t('chat.reply')}
                onPress={() => {
                  setEditing(null);
                  setReplying(selected);
                  setSelected(null);
                }}
              />
            ) : null}
            {selected.canEdit ? (
              <SheetAction
                icon="create-outline"
                label={t('chat.edit')}
                onPress={() => {
                  setReplying(null);
                  setEditing(selected);
                  setSelected(null);
                }}
              />
            ) : null}
            <SheetAction
              icon={pinned?.id === selected.id ? 'pin-outline' : 'pin'}
              label={pinned?.id === selected.id ? t('chat.unpinAction') : t('chat.pin')}
              onPress={() => togglePin(selected)}
            />
            {!selected.deletedAt ? (
              <SheetAction
                icon={selected.bookmarked ? 'bookmark' : 'bookmark-outline'}
                label={selected.bookmarked ? t('chat.unbookmark') : t('chat.bookmark')}
                onPress={() => toggleBookmark(selected)}
              />
            ) : null}
            {selected.canDelete ? (
              <SheetAction
                icon="trash-outline"
                label={t('common.delete')}
                tone="danger"
                onPress={() => deleteMessage(selected)}
              />
            ) : null}
          </View>
        ) : null}
      </Sheet>

      {/* Sticker picker */}
      <Sheet visible={stickersOpen} onClose={() => setStickersOpen(false)} title={t('chat.stickers')}>
        <StickerPicker style={pigeonStyle} onSend={sendSticker} sending={stickerSending} />
      </Sheet>

      {/* Conversation options */}
      <Sheet
        visible={optionsOpen}
        onClose={() => {
          setOptionsOpen(false);
          setReportOpen(false);
        }}
        title={t('chat.conversationOptions')}
      >
        {reportOpen ? (
          <View style={{ gap: 10 }}>
            <Text style={styles.sheetHeading}>{t('chat.reportTitle', { username: partner.username })}</Text>
            {REPORT_REASONS.map((reason) => {
              const active = reportReason === reason;
              return (
                <Pressable
                  key={reason}
                  onPress={() => setReportReason(reason)}
                  style={[styles.optionRow, active ? styles.optionRowActive : null]}
                  accessibilityRole="button"
                >
                  <Text style={styles.optionText}>{t(`report.reason.${reason}`)}</Text>
                  {active ? <Ionicons name="radio-button-on" size={18} color={colors.primary} /> : <Ionicons name="radio-button-off" size={18} color={colors.faint} />}
                </Pressable>
              );
            })}
            <Field
              label={t('chat.reportDetails')}
              value={reportDetails}
              onChangeText={setReportDetails}
              placeholder={t('chat.reportDetailsPlaceholder')}
              multiline
              maxLength={1000}
            />
            <View style={styles.buttonRow}>
              <Button title={t('common.cancel')} variant="ghost" size="sm" onPress={() => setReportOpen(false)} />
              <Button title={t('chat.reportSubmit')} variant="danger" size="sm" loading={busyAction === 'report'} onPress={submitReport} />
            </View>
          </View>
        ) : (
          <View style={{ gap: 12 }}>
            {chat.rawStatus === 'accepted' ? (
              <View style={{ gap: 6 }}>
                <Text style={styles.sheetHeading}>{t('chat.disappearingTitle')}</Text>
                <Text style={styles.mutedSmall}>{t('chat.disappearingHelp')}</Text>
                <View style={styles.wrapRow}>
                  {DISAPPEARING_OPTIONS.map((seconds) => {
                    const active = chat.disappearingSeconds === seconds;
                    return (
                      <Pressable
                        key={seconds}
                        onPress={() => setDisappearing(seconds)}
                        style={[styles.pill, active ? styles.pillActive : null]}
                        accessibilityRole="button"
                      >
                        <Text style={[styles.pillText, active ? styles.pillTextActive : null]}>
                          {t(`disappearing.${seconds}`)}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              </View>
            ) : null}

            {chat.rawStatus === 'accepted' || chat.rawStatus === 'pending' ? (
              <Button
                title={
                  chat.blockedByMe
                    ? t('chat.unblock', { username: partner.username })
                    : t('chat.block', { username: partner.username })
                }
                variant={chat.blockedByMe ? 'secondary' : 'danger'}
                loading={busyAction === 'block'}
                onPress={toggleBlock}
                fullWidth
              />
            ) : null}

            <Button
              title={t('chat.report', { username: partner.username })}
              variant="ghost"
              onPress={() => setReportOpen(true)}
              fullWidth
            />
          </View>
        )}
      </Sheet>
    </Screen>
  );
}

function SheetAction({
  icon,
  label,
  onPress,
  tone,
}: {
  icon: React.ComponentProps<typeof Ionicons>['name'];
  label: string;
  onPress: () => void;
  tone?: 'danger';
}) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      style={({ pressed }) => [styles.sheetAction, pressed ? { backgroundColor: colors.surface2 } : null]}
    >
      <Ionicons name={icon} size={20} color={tone === 'danger' ? colors.red : colors.primaryDeep} />
      <Text style={[styles.sheetActionText, tone === 'danger' ? { color: colors.red } : null]}>{label}</Text>
    </Pressable>
  );
}

function FooterGate({
  chat,
  busyAction,
  onChatAction,
  onUnblock,
  t,
}: {
  chat: ChatState;
  busyAction: string | null;
  onChatAction: (action: ChatAction) => void;
  onUnblock: () => void;
  t: (key: string, vars?: Record<string, string | number>) => string;
}) {
  const reason = chat.sendBlockReason;
  let title = t('chat.placeholderDisabled');
  let body: string | null = null;
  const buttons: React.ReactNode[] = [];

  if (reason === 'chat.accept_to_reply') {
    title = t('chat.requestBanner', { username: chat.partner.username });
    body = t('chat.placeholderPendingIncoming');
    buttons.push(
      <Button
        key="accept"
        title={t('home.accept')}
        variant="success"
        size="sm"
        loading={busyAction === 'accept'}
        onPress={() => onChatAction('accept')}
      />,
      <Button
        key="decline"
        title={t('home.decline')}
        variant="danger"
        size="sm"
        disabled={busyAction !== null}
        onPress={() => onChatAction('decline')}
      />,
    );
  } else if (reason === 'chat.request_already_sent') {
    title = t('chat.pendingSent', { username: chat.partner.username });
    buttons.push(
      <Button
        key="cancel"
        title={t('home.cancelRequest')}
        variant="secondary"
        size="sm"
        loading={busyAction === 'cancel'}
        onPress={() => onChatAction('cancel')}
      />,
    );
  } else if (reason === 'chat.blocked') {
    if (chat.blockedByMe) {
      title = t('chat.blockedByMe', { username: chat.partner.username });
      body = t('chat.blockedByMeBody');
      buttons.push(
        <Button
          key="unblock"
          title={t('chat.unblock', { username: chat.partner.username })}
          variant="secondary"
          size="sm"
          loading={busyAction === 'block'}
          onPress={onUnblock}
        />,
      );
    } else {
      title = t('chat.blockedByOther');
      body = t('chat.blockedByOtherBody');
    }
  } else if (reason === 'chat.request_declined') {
    title = t('chat.placeholderDeclined');
  }

  return (
    <View style={styles.gate}>
      <View style={{ flex: 1 }}>
        <Text style={styles.gateTitle}>{title}</Text>
        {body ? <Text style={styles.gateBody}>{body}</Text> : null}
      </View>
      {buttons.length > 0 ? <View style={styles.gateButtons}>{buttons}</View> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  centered: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 12, padding: 24 },
  mutedText: { fontFamily: fonts.regular, fontSize: 14, color: colors.muted, textAlign: 'center' },
  mutedSmall: { fontFamily: fonts.regular, fontSize: 12.5, color: colors.muted, lineHeight: 18 },
  errorTitle: { fontFamily: fonts.semibold, fontSize: 16, color: colors.textStrong, textAlign: 'center' },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 6,
    paddingVertical: 8,
    gap: 4,
    backgroundColor: colors.surface,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  headerBtn: { width: 38, height: 38, alignItems: 'center', justifyContent: 'center', borderRadius: 19 },
  headerCenter: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 10, minWidth: 0 },
  headerName: { fontFamily: fonts.display, fontSize: 17, color: colors.textStrong },
  headerSub: { fontFamily: fonts.regular, fontSize: 12, color: colors.muted },
  headerSubTyping: { color: colors.neckDeep, fontFamily: fonts.medium },
  pinnedBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 7,
    backgroundColor: colors.violetSoft,
    borderBottomWidth: 1,
    borderBottomColor: '#ded2ee',
  },
  pinnedMain: { flex: 1, minWidth: 0 },
  pinnedLabel: { fontFamily: fonts.mono, fontSize: 10, color: colors.violet, textTransform: 'uppercase', letterSpacing: 0.5 },
  pinnedText: { fontFamily: fonts.medium, fontSize: 13, color: colors.textStrong },
  listContent: { paddingVertical: 8, flexGrow: 1 },
  dayRow: { alignItems: 'center', marginVertical: 8 },
  dayText: {
    fontFamily: fonts.mono,
    fontSize: 10.5,
    color: colors.muted,
    backgroundColor: colors.surface2,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: 10,
    paddingVertical: 3,
    borderRadius: 999,
    overflow: 'hidden',
  },
  unreadRow: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 16, marginVertical: 8 },
  unreadLine: { flex: 1, height: 1, backgroundColor: colors.beak },
  unreadLabel: { fontFamily: fonts.mono, fontSize: 10.5, color: colors.beakDeep },
  olderLoading: { paddingVertical: 12 },
  emptyChat: { paddingVertical: 30, paddingHorizontal: 24, alignItems: 'center' },
  emojiRow: { flexDirection: 'row', justifyContent: 'space-between', gap: 4, paddingVertical: 4 },
  emojiBtn: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.surface2,
    borderWidth: 1,
    borderColor: colors.border,
  },
  emojiBtnActive: { backgroundColor: colors.primarySoft, borderColor: colors.primary },
  sheetAction: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 12,
    paddingHorizontal: 8,
    borderRadius: radius.md,
  },
  sheetActionText: { fontFamily: fonts.medium, fontSize: 15, color: colors.textStrong },
  sheetHeading: { fontFamily: fonts.semibold, fontSize: 14, color: colors.textStrong },
  optionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  optionRowActive: { backgroundColor: colors.primarySoft, borderColor: colors.primary },
  optionText: { fontFamily: fonts.medium, fontSize: 14, color: colors.textStrong },
  wrapRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  pill: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  pillActive: { backgroundColor: colors.primary, borderColor: colors.primary },
  pillText: { fontFamily: fonts.medium, fontSize: 13, color: colors.text },
  pillTextActive: { color: colors.white },
  buttonRow: { flexDirection: 'row', gap: 8, justifyContent: 'flex-end' },
  gate: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderTopWidth: 1,
    borderTopColor: colors.border,
    backgroundColor: colors.surface,
    flexWrap: 'wrap',
  },
  gateTitle: { fontFamily: fonts.semibold, fontSize: 14, color: colors.textStrong },
  gateBody: { fontFamily: fonts.regular, fontSize: 12.5, color: colors.muted, marginTop: 2, lineHeight: 18 },
  gateButtons: { flexDirection: 'row', gap: 6, alignItems: 'center' },
});
