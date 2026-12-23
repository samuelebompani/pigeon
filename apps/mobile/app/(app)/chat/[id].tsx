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
  type LayoutChangeEvent,
} from 'react-native';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import * as Clipboard from 'expo-clipboard';
import {
  DISAPPEARING_OPTIONS,
  MESSAGE_STICKERS,
  REACTION_EMOJIS,
  REPORT_REASONS,
  type ChatState,
  type ConversationSummary,
  type HomePayload,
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
import { PersonalityReveal } from '../../../src/components/PersonalityReveal';
import { FlyingPip, type PerchRect } from '../../../src/components/FlyingPip';
import { api, ApiRequestError } from '../../../src/api';
import { uploadVoice } from '../../../src/voice';
import { useAuth } from '../../../src/auth';
import { useErrorText, useI18n } from '../../../src/i18n';
import { setFocusChat, useRealtime } from '../../../src/realtime';
import { useToast } from '../../../src/toast';
import { colors, fonts, radius } from '../../../src/theme';
import { dayKey, formatDay, formatLastSeen } from '../../../src/format';

type ChatAction = 'accept' | 'decline' | 'cancel';

export default function ChatScreen() {
  const params = useLocalSearchParams<{ id: string; msg?: string }>();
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
  const [forwardTargets, setForwardTargets] = useState<ConversationSummary[] | null>(null);
  const [forwarding, setForwarding] = useState<Message | null>(null);
  const [forwardBusy, setForwardBusy] = useState<number | null>(null);
  const [stickersOpen, setStickersOpen] = useState(false);
  const [stickerSending, setStickerSending] = useState(false);
  const [flyToken, setFlyToken] = useState(0);
  const [dovecoteRect, setDovecoteRect] = useState<PerchRect | null>(null);
  const [kavLayout, setKavLayout] = useState<PerchRect | null>(null);
  const [listLayout, setListLayout] = useState<PerchRect | null>(null);
  const [optionsOpen, setOptionsOpen] = useState(false);
  const [revealOpen, setRevealOpen] = useState(false);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [reportOpen, setReportOpen] = useState(false);
  const [reportReason, setReportReason] = useState<ReportReason>('spam');
  const [reportDetails, setReportDetails] = useState('');

  const listRef = useRef<FlatList<Message>>(null);
  const hasMoreRef = useRef(false);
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
        // Once the "new messages" boundary has been read, hide the divider.
        setFirstUnreadId((prev) => (prev !== null && lastMessageId >= prev ? null : prev));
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
    (state: ChatState, preserveHistory = false) => {
      setChat(state);
      setMessagesBoth((prev) => {
        if (!preserveHistory) return state.messages;
        // Reloads (accept/block/pigeon updates) must not throw away older pages already loaded.
        const freshIds = new Set(state.messages.map((m) => m.id));
        const oldestFresh = state.messages[0]?.id ?? Number.MAX_SAFE_INTEGER;
        const older = prev.filter((m) => !freshIds.has(m.id) && m.id < oldestFresh);
        return [...older, ...state.messages];
      });
      setPinned(state.pinned);
      setPigeon(state.pigeon);
      setPartnerRead(state.partnerReadMessageId);
      setFirstUnreadId(state.firstUnreadId);
      hasMoreRef.current = state.hasMore;
      setHasMore(state.hasMore);
    },
    [setChat, setMessagesBoth, setPinned],
  );

  const load = useCallback(
    async (initial = false, preserveHistory = false) => {
      if (!Number.isFinite(chatId)) {
        setLoadError(t('error.chat.not_found'));
        setLoading(false);
        return;
      }
      try {
        const state = await api<ChatState>(`/api/chats/${chatId}`);
        applyState(state, preserveHistory);
        setLoadError(null);
        if (!preserveHistory) readSentRef.current = 0;
        const last = state.messages[state.messages.length - 1];
        if (last) void markReadRef.current(last.id);
      } catch (err) {
        if (err instanceof ApiRequestError && err.code === 'chat.not_found') {
          // The request was cancelled (or the chat deleted) while this screen was open.
          setChat(null);
          setLoadError(errorText(err));
          if (!initial) {
            showToast(errorText(err), { tone: 'error' });
            router.replace('/home' as never);
          }
          return;
        }
        if (initial) setLoadError(errorText(err));
        else showToast(errorText(err), { tone: 'error' });
      } finally {
        setLoading(false);
      }
    },
    [chatId, applyState, errorText, showToast, t, router, setChat],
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
        await load(false, true);
        return;
      }
      let cursor = last.id;
      let newestIncomingId: number | null = null;
      // Keep paging until everything missed during the disconnect has been fetched.
      for (let page = 0; page < 20; page++) {
        const { messages: missed, hasMore: more } = await api<{ messages: Message[]; hasMore: boolean }>(
          `/api/chats/${chatId}/messages?after=${cursor}`,
        );
        if (missed.length === 0) break;
        for (const message of missed) {
          appendMessage(message);
          if (message.userId !== myId) newestIncomingId = message.id;
        }
        cursor = missed[missed.length - 1].id;
        if (!more) break;
      }
      if (newestIncomingId !== null && focusedRef.current) void markReadRef.current(newestIncomingId);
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
        if (!isKnown && event.message.userId !== myId && event.message.sticker === 'fly') {
          setFlyToken((n) => n + 1);
        }
        break;
      }
      case 'message:updated':
        replaceMessage(event.message);
        if (selected?.id === event.message.id) {
          setSelected(event.message.deletedAt ? null : event.message);
        }
        if (event.message.deletedAt) {
          if (editing?.id === event.message.id) setEditing(null);
          if (replying?.id === event.message.id) setReplying(null);
        }
        if (pinnedRef.current?.id === event.message.id) {
          setPinned(event.message.deletedAt ? null : event.message);
        }
        break;
      case 'message:removed':
        setMessagesBoth((prev) => prev.filter((m) => m.id !== event.messageId));
        if (pinnedRef.current?.id === event.messageId) setPinned(null);
        if (selected?.id === event.messageId) setSelected(null);
        if (editing?.id === event.messageId) setEditing(null);
        if (replying?.id === event.messageId) setReplying(null);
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
        void load(false, true);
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
        if (err instanceof ApiRequestError) {
          if (err.code === 'chat.edit_window' || err.code === 'chat.message_deleted') setEditing(null);
          if (err.code === 'chat.reply_not_found') setReplying(null);
        }
        return false;
      }
    },
    [appendMessage, chatId, editing, errorText, replying, replaceMessage, showToast, stopTyping],
  );

  const sendVoice = useCallback(
    async (uri: string, durationMs: number): Promise<boolean> => {
      try {
        const media = await uploadVoice(uri, durationMs);
        const { message } = await api<{ message: Message }>(`/api/chats/${chatId}/messages`, {
          method: 'POST',
          body: { voiceId: media.id, replyToId: replying?.id ?? null },
        });
        appendMessage(message);
        setReplying(null);
        stopTyping();
        setTimeout(() => listRef.current?.scrollToOffset({ offset: 0, animated: true }), 60);
        return true;
      } catch (err) {
        showToast(errorText(err), { tone: 'error' });
        return false;
      }
    },
    [appendMessage, chatId, errorText, replying, showToast, stopTyping],
  );

  const sendSticker = useCallback(
    async (sticker: (typeof MESSAGE_STICKERS)[number]) => {
      setStickerSending(true);
      try {
        const { message } = await api<{ message: Message }>(`/api/chats/${chatId}/messages`, {
          method: 'POST',
          body: { sticker, replyToId: replying?.id ?? null },
        });
        appendMessage(message);
        setStickersOpen(false);
        setReplying(null);
        setEditing(null);
        stopTyping();
        if (sticker === 'fly') setFlyToken((n) => n + 1);
        setTimeout(() => listRef.current?.scrollToOffset({ offset: 0, animated: true }), 60);
      } catch (err) {
        showToast(errorText(err), { tone: 'error' });
      } finally {
        setStickerSending(false);
      }
    },
    [appendMessage, chatId, errorText, replying, showToast, stopTyping],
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
        if (editing?.id === message.id) setEditing(null);
        if (replying?.id === message.id) setReplying(null);
      } catch (err) {
        showToast(errorText(err), { tone: 'error' });
      }
    },
    [editing, errorText, replaceMessage, replying, showToast],
  );

  const openForward = useCallback(async (message: Message) => {
    setSelected(null);
    setForwarding(message);
    setForwardTargets(null);
    try {
      const home = await api<HomePayload>('/api/home');
      setForwardTargets(home.conversations.filter((conv) => conv.chatId !== chatId));
    } catch (err) {
      showToast(errorText(err), { tone: 'error' });
      setForwardTargets([]);
    }
  }, [chatId, errorText, showToast]);

  const forwardTo = useCallback(
    async (toChatId: number) => {
      if (!forwarding || forwardBusy !== null) return;
      setForwardBusy(toChatId);
      try {
        await api(`/api/messages/${forwarding.id}/forward`, {
          method: 'POST',
          body: { toChatId },
        });
        showToast(t('chat.forwardedDone'), { tone: 'success' });
        setForwarding(null);
      } catch (err) {
        showToast(errorText(err), { tone: 'error' });
      } finally {
        setForwardBusy(null);
      }
    },
    [forwardBusy, forwarding, errorText, showToast, t],
  );

  const copyMessage = useCallback(
    async (message: Message) => {
      setSelected(null);
      try {
        await Clipboard.setStringAsync(message.content);
        showToast(t('chat.copied'));
      } catch {
        // clipboard unavailable (e.g. insecure context): nothing to do
      }
    },
    [showToast, t],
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
        if (action === 'cancel') {
          // The pending chat row was deleted server-side: leave this screen instead of reloading a 404.
          if (router.canGoBack()) router.back();
          else router.replace('/home' as never);
          return;
        }
        await load(false, true);
      } catch (err) {
        showToast(errorText(err), { tone: 'error' });
      } finally {
        setBusyAction(null);
      }
    },
    [chatId, errorText, load, router, showToast, t],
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
      await load(false, true);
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
      hasMoreRef.current = more;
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
    async (messageId: number) => {
      let list = [...messagesRef.current];
      let index = list.findIndex((m) => m.id === messageId);
      // Pinned messages can be older than the 50-message window: page back until it shows up.
      for (let guard = 0; index < 0 && hasMoreRef.current && guard < 40; guard++) {
        const oldest = list[0];
        if (!oldest) break;
        try {
          const { messages: older, hasMore: more } = await api<{ messages: Message[]; hasMore: boolean }>(
            `/api/chats/${chatId}/messages?before=${oldest.id}`,
          );
          hasMoreRef.current = more;
          setHasMore(more);
          if (older.length === 0) break;
          const known = new Set(list.map((m) => m.id));
          list = [...older.filter((m) => !known.has(m.id)), ...list];
          setMessagesBoth((prev) => {
            const knownIds = new Set(prev.map((m) => m.id));
            return [...older.filter((m) => !knownIds.has(m.id)), ...prev];
          });
          index = list.findIndex((m) => m.id === messageId);
        } catch {
          break;
        }
      }
      if (index < 0) {
        showToast(t('chat.messageNotFound'), { tone: 'error' });
        return;
      }
      // In the inverted list the item index is counted from the newest message.
      const invertedIndex = list.length - 1 - index;
      setTimeout(() => {
        try {
          listRef.current?.scrollToIndex({ index: invertedIndex, viewPosition: 0.4, animated: true });
        } catch {
          listRef.current?.scrollToOffset({ offset: 0, animated: true });
        }
      }, 80);
    },
    [chatId, setMessagesBoth, showToast, t],
  );

  // Deep link from global search: scroll to the matching message once loaded.
  const pendingJumpRef = useRef<number | null>(params.msg ? Number(params.msg) : null);
  useEffect(() => {
    if (loading || !chat || pendingJumpRef.current === null) return;
    const messageId = pendingJumpRef.current;
    pendingJumpRef.current = null;
    if (!Number.isInteger(messageId) || messageId <= 0) return;
    void jumpToMessage(messageId);
  }, [chat, jumpToMessage, loading]);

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
          <Button
            title={t('common.retry')}
            onPress={() => {
              setLoadError(null);
              setLoading(true);
              void load(true);
            }}
          />
          <Button title={t('common.back')} variant="secondary" onPress={() => router.replace('/home' as never)} />
        </View>
      </Screen>
    );
  }

  const statusLabel =
    chat.status === 'blocked'
      ? t('chat.statusBlocked')
      : chat.rawStatus === 'accepted'
        ? partner.lastSeenAt
          ? t('chat.lastSeen', { when: formatLastSeen(partner.lastSeenAt, locale) })
          : t('chat.statusAccepted')
        : chat.rawStatus === 'pending'
          ? t('chat.statusPending')
          : t('chat.statusDeclined');

  const selectedReaction = selected?.reactions.find((r) => r.mine)?.emoji ?? null;

  const flightArea = kavLayout && listLayout
    ? {
        x: kavLayout.x + listLayout.x,
        y: kavLayout.y + listLayout.y,
        width: listLayout.width,
        height: listLayout.height,
      }
    : null;

  const onKavLayout = (event: LayoutChangeEvent) => {
    const { x, y, width, height } = event.nativeEvent.layout;
    setKavLayout({ x, y, width, height });
  };
  const onListLayout = (event: LayoutChangeEvent) => {
    const { x, y, width, height } = event.nativeEvent.layout;
    setListLayout({ x, y, width, height });
  };

  return (
    <Screen edges={['top', 'left', 'right']}>
      <View style={styles.chatRoot}>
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
          onActed={async (action) => {
            await load(false, true);
            if (action === 'accept') setRevealOpen(true);
          }}
          onFly={() => setFlyToken((n) => n + 1)}
          onDovecoteRect={setDovecoteRect}
        />
      ) : null}

      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'web' ? undefined : 'padding'}
        keyboardVerticalOffset={0}
        onLayout={onKavLayout}
      >
        <View style={styles.flex} onLayout={onListLayout}>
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
        </View>

        {/* Footer: composer or contextual bar */}
        <View style={{ paddingBottom: Math.max(insets.bottom, Platform.OS === 'web' ? 10 : 8), backgroundColor: colors.surface }}>
          {chat.canSend ? (
            <Composer
              key={editing ? `edit-${editing.id}` : 'compose'}
              initialText={editing?.content ?? ''}
              placeholder={t('chat.placeholder', { username: partner.username })}
              sendAccessibilityLabel={t('chat.send')}
              onSend={sendText}
              onTyping={notifyTyping}
              onSendVoice={sendVoice}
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
                                ? pigeon?.name ?? t('avatar.pigeon')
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
      <FlyingPip
        active={chat.rawStatus === 'accepted' && chat.status !== 'blocked' && pigeon?.status === 'active'}
        style={pigeonStyle}
        trigger={flyToken}
        dovecote={dovecoteRect}
        area={flightArea}
        personality={pigeon?.personality}
        hunger={pigeon?.hunger}
        stage={pigeon?.stage}
      />
      </View>

      {/* Long-press message actions */}
      <Sheet visible={selected !== null} onClose={() => setSelected(null)}>
        {selected ? (
          <View style={{ gap: 12 }}>
            {!selected.deletedAt ? (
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
            ) : null}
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
            {!selected.deletedAt ? (
              <SheetAction
                icon="arrow-redo-outline"
                label={t('chat.forward')}
                onPress={() => void openForward(selected)}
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
            {selected.content && !selected.deletedAt ? (
              <SheetAction icon="copy-outline" label={t('chat.copy')} onPress={() => copyMessage(selected)} />
            ) : null}
            {!selected.deletedAt ? (
              <SheetAction
                icon={pinned?.id === selected.id ? 'pin-outline' : 'pin'}
                label={pinned?.id === selected.id ? t('chat.unpinAction') : t('chat.pin')}
                onPress={() => togglePin(selected)}
              />
            ) : null}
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

      {/* New pigeon introduction */}
      <PersonalityReveal visible={revealOpen} pigeon={pigeon} onClose={() => setRevealOpen(false)} />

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

      {/* Forward to another conversation */}
      <Sheet
        visible={forwarding !== null}
        onClose={() => setForwarding(null)}
        title={t('chat.forwardTitle')}
      >
        <View style={{ gap: 4 }}>
          {forwardTargets === null ? (
            <Text style={styles.mutedText}>{t('common.loading')}</Text>
          ) : forwardTargets.length === 0 ? (
            <Text style={styles.mutedText}>{t('chat.forwardEmpty')}</Text>
          ) : (
            forwardTargets.map((conv) => (
              <Pressable
                key={conv.chatId}
                onPress={() => void forwardTo(conv.chatId)}
                disabled={forwardBusy !== null}
                accessibilityRole="button"
                style={styles.forwardRow}
              >
                <Avatar emoji={conv.partner.avatarEmoji} color={conv.partner.avatarColor} size={38} />
                <Text style={styles.forwardName} numberOfLines={1}>
                  {conv.partner.username}
                </Text>
                {forwardBusy === conv.chatId ? (
                  <ActivityIndicator size="small" color={colors.primary} />
                ) : (
                  <Ionicons name="arrow-redo-outline" size={18} color={colors.muted} />
                )}
              </Pressable>
            ))
          )}
        </View>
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
  chatRoot: { flex: 1, backgroundColor: colors.surface2 },
  centered: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 12, padding: 24 },
  mutedText: { fontFamily: fonts.regular, fontSize: 14, color: colors.muted, textAlign: 'center' },
  mutedSmall: { fontFamily: fonts.regular, fontSize: 12.5, color: colors.muted, lineHeight: 18 },
  errorTitle: { fontFamily: fonts.semibold, fontSize: 16, color: colors.textStrong, textAlign: 'center' },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 8,
    paddingVertical: 9,
    gap: 4,
    backgroundColor: colors.surface,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  headerBtn: {
    width: 40,
    height: 40,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 20,
    backgroundColor: colors.surface,
  },
  headerCenter: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 10, minWidth: 0 },
  headerName: { fontFamily: fonts.displayBold, fontSize: 17.5, color: colors.textStrong, letterSpacing: -0.3 },
  headerSub: { fontFamily: fonts.regular, fontSize: 12, color: colors.muted },
  headerSubTyping: { color: colors.neckDeep, fontFamily: fonts.medium },
  pinnedBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 14,
    paddingVertical: 8,
    backgroundColor: colors.violetSoft,
  },
  pinnedMain: { flex: 1, minWidth: 0 },
  pinnedLabel: { fontFamily: fonts.mono, fontSize: 10, color: colors.violet, textTransform: 'uppercase', letterSpacing: 0.5 },
  pinnedText: { fontFamily: fonts.medium, fontSize: 13, color: colors.textStrong },
  listContent: { paddingVertical: 10, flexGrow: 1 },
  dayRow: { alignItems: 'center', marginVertical: 10 },
  dayText: {
    fontFamily: fonts.mono,
    fontSize: 10,
    color: colors.muted,
    backgroundColor: colors.surface,
    paddingHorizontal: 12,
    paddingVertical: 4,
    borderRadius: 999,
    overflow: 'hidden',
    textTransform: 'uppercase',
    letterSpacing: 0.6,
  },
  unreadRow: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 18, marginVertical: 10 },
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
  forwardRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 10,
    paddingHorizontal: 4,
    borderRadius: radius.md,
  },
  forwardName: { flex: 1, fontFamily: fonts.semibold, fontSize: 15, color: colors.textStrong },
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
