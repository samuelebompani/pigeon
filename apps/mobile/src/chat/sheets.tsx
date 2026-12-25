// What opens on top of a chat: message menu, forward, who has read it, voters, report.
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ScrollView, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { REPORT_DETAILS_MAX, REPORT_REASONS, type ChatMember, type Poll, type ReportReason } from '@pigeon/shared';
import { DeliveryGlyph } from '../art/icons';
import { chats, chatTitle, displayName, groups, messages as letters, useDelivery, useHome, useSettings, type ChatInfo, type ChatMessage } from '../data';
import { formatDay, formatTime } from '../format';
import { useErrorText, useI18n } from '../i18n';
import { useTheme } from '../theme';
import {
  Button, ChatAvatar, EmptyState, Field, IconButton, ListRow, Menu, Press, SearchField, Sheet, SkeletonRows, Txt, UserAvatar, useToast, type MenuItem,
} from '../ui';
import { EmojiPicker, quickReactions } from './EmojiPicker';
import { newClientId } from '../data/model';
import type { Anchor } from './room';

/** Reactions on top, then everything you can do with a message. */
export function MessageMenu({ message, anchor, items, canReact, onClose, onReact, onMore }: {
  message: ChatMessage | null; anchor: Anchor; items: Array<MenuItem | null | false>; canReact: boolean;
  onClose: () => void; onReact: (emoji: string) => void; onMore: () => void;
}) {
  const { colors } = useTheme();
  const { t } = useI18n();
  // Keeps its content while it closes.
  const [shown, setShown] = useState({ message, items, canReact });
  useEffect(() => {
    if (message) setShown({ message, items, canReact });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [message, canReact]);
  const view = message ? { message, items, canReact } : shown;
  const mine = view.message?.reactions.find((r) => r.mine)?.emoji;
  const quick = useMemo(() => {
    const list = quickReactions();
    return mine && !list.includes(mine) ? [mine, ...list.slice(0, 5)] : list;
    // Read again each time the menu opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mine, message]);
  return (
    <Menu
      visible={message !== null} onClose={onClose} anchor={anchor} items={view.items}
      header={view.canReact ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 2, paddingBottom: 6 }} testID="reaction-bar">
          {quick.map((emoji) => (
            <Press
              key={emoji} onPress={() => { onClose(); onReact(emoji); }} feedback="select" effect="scale" accessibilityLabel={t('chat.reactWith', { emoji })}
              accessibilityState={{ selected: emoji === mine }}
              style={{ width: 42, height: 44, borderRadius: 21, alignItems: 'center', justifyContent: 'center', backgroundColor: emoji === mine ? colors.pink : 'transparent' }}
            >
              <Text style={{ fontSize: 26, lineHeight: 33 }} allowFontScaling={false}>{emoji}</Text>
            </Press>
          ))}
          <IconButton icon="add" label={t('chat.moreReactions')} tone="soft" size={38} onPress={() => { onClose(); onMore(); }} />
        </View>
      ) : null}
    />
  );
}

export function ReactionSheet({ visible, onClose, onPick }: { visible: boolean; onClose: () => void; onPick: (emoji: string) => void }) {
  const { t } = useI18n();
  return (
    <Sheet visible={visible} onClose={onClose} title={t('chat.moreReactions')} scroll={false} maxWidth={440}>
      <EmojiPicker height={380} onPick={(emoji) => { onClose(); onPick(emoji); }} />
    </Sheet>
  );
}

/** Forward to several chats at once. */
export function ForwardSheet({ message, onClose }: { message: ChatMessage | null; onClose: () => void }) {
  const { t } = useI18n();
  const { colors } = useTheme();
  const errorText = useErrorText();
  const { showToast } = useToast();
  const { conversations } = useHome();
  const [chosen, setChosen] = useState<number[]>([]);
  const [query, setQuery] = useState('');
  const [busy, setBusy] = useState(false);
  /** One name for each copy, kept when trying again, so nobody gets it twice. */
  const copies = useRef(new Map<number, string>());
  useEffect(() => {
    setChosen([]);
    setQuery('');
    copies.current.clear();
  }, [message]);
  const list = conversations.filter((c) => c.chatId !== message?.chatId && chatTitle(c).toLowerCase().includes(query.trim().toLowerCase()));
  const send = async () => {
    if (!message) return;
    setBusy(true);
    const left: number[] = [];
    let problem: unknown = null;
    for (const chatId of chosen) {
      try {
        const clientId = copies.current.get(chatId) ?? newClientId(Date.now());
        copies.current.set(chatId, clientId);
        await letters.forward(message, chatId, clientId);
        copies.current.delete(chatId);
      } catch (err) {
        left.push(chatId);
        problem = err;
      }
    }
    setBusy(false);
    // Only the ones that failed stay selected, so trying again does not send twice.
    setChosen(left);
    if (problem) showToast(errorText(problem), { tone: 'error' });
    else {
      showToast(t('chat.forwardedTo', { count: chosen.length }), { tone: 'success' });
      onClose();
    }
  };
  return (
    <Sheet
      visible={message !== null} onClose={onClose} title={t('chat.forwardTitle')} scroll={false}
      footer={<Button title={chosen.length ? t('chat.forwardN', { count: chosen.length }) : t('chat.forward')} icon="arrow-redo" disabled={!chosen.length} loading={busy} onPress={() => void send()} fullWidth size="lg" />}
    >
      {conversations.length > 7 ? <SearchField value={query} onChangeText={setQuery} placeholder={t('chat.forwardSearch')} /> : null}
      <ScrollView style={{ maxHeight: 380, marginTop: 6 }} keyboardShouldPersistTaps="handled">
        {list.map((c) => {
          const on = chosen.includes(c.chatId);
          return (
            <ListRow
              key={c.chatId} title={chatTitle(c)} left={<ChatAvatar chat={c} size={42} />} selected={on}
              onPress={() => setChosen(on ? chosen.filter((id) => id !== c.chatId) : [...chosen, c.chatId])}
              right={<Ionicons name={on ? 'checkmark-circle' : 'ellipse-outline'} size={24} color={on ? colors.primary : colors.borderStrong} />}
            />
          );
        })}
        {list.length === 0 ? <EmptyState title={t('chat.forwardEmpty')} /> : null}
      </ScrollView>
    </Sheet>
  );
}

/** One of my messages in a chat of two: how far it got. The server keeps no times for this. */
function DirectReceipt({ message, info }: { message: ChatMessage; info: Extract<ChatInfo, { kind: 'direct' }> }) {
  const { t } = useI18n();
  const { colors } = useTheme();
  const state = useDelivery(message.chatId, message);
  const read = state === 'read';
  const delivered = read || state === 'delivered';
  const line = (glyph: 'delivered' | 'read', done: boolean, text: string) => (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 36 }}>
      <DeliveryGlyph state={done ? glyph : 'sent'} size={18} color={colors.muted} readColor={colors.pinkStrong} failedColor={colors.red} />
      <Txt color={done ? 'textStrong' : 'muted'}>{text}</Txt>
    </View>
  );
  return (
    <View testID={`receipt-${state}`}>
      {line('delivered', delivered, t(delivered ? 'chat.delivery.delivered' : 'chat.notYet'))}
      {read || info.partner.readReceipts ? line('read', read, t(read ? 'chat.delivery.read' : 'chat.notReadYet'))
        : <Txt variant="small">{t('chat.receiptsOff', { name: displayName(info.partner) })}</Txt>}
    </View>
  );
}

/** When a message left and who has seen it. */
export function MessageInfoSheet({ message, info, onClose }: { message: ChatMessage | null; info: ChatInfo; onClose: () => void }) {
  const { t, locale } = useI18n();
  const errorText = useErrorText();
  const [members, setMembers] = useState<ChatMember[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const isGroup = info.kind === 'group';
  useEffect(() => {
    if (!message || !isGroup) return undefined;
    let current = true;
    setMembers(null);
    setError(null);
    groups.members(message.chatId).then(({ members: list }) => current && setMembers(list), (err: unknown) => current && setError(errorText(err)));
    return () => {
      current = false;
    };
  }, [message, isGroup, errorText]);
  const others = (members ?? []).filter((m) => m.user.id !== message?.userId);
  const read = others.filter((m) => message && m.readMessageId >= message.id);
  const delivered = others.filter((m) => message && m.readMessageId < message.id && m.deliveredMessageId >= message.id);
  const waiting = others.filter((m) => message && m.readMessageId < message.id && m.deliveredMessageId < message.id);
  const group = (title: string, list: ChatMember[]) => (list.length === 0 ? null : (
    <View key={title}>
      <Txt variant="label" color="muted" style={{ paddingHorizontal: 12, paddingTop: 6 }}>{title}</Txt>
      {list.map((m) => <ListRow key={m.user.id} title={displayName(m.user)} left={<UserAvatar user={m.user} size={36} />} style={{ minHeight: 48 }} />)}
    </View>
  ));
  return (
    <Sheet visible={message !== null} onClose={onClose} title={t('chat.info')}>
      {message ? <Txt variant="small">{t('chat.sentAt', { day: formatDay(message.createdAt, locale), time: formatTime(message.createdAt) })}</Txt> : null}
      {message?.editedAt ? <Txt variant="small">{t('chat.editedAt', { day: formatDay(message.editedAt, locale), time: formatTime(message.editedAt) })}</Txt> : null}
      {message && info.kind === 'direct' && message.userId !== null && message.userId !== info.partner.id ? <DirectReceipt message={message} info={info} /> : null}
      {error ? <Txt color="red">{error}</Txt> : isGroup && !members ? <SkeletonRows count={3} /> : null}
      {isGroup && members ? (
        <>
          {group(t('chat.readBy'), read)}
          {group(t('chat.deliveredTo'), delivered)}
          {group(t('chat.notYet'), waiting)}
          <Txt variant="small">{t('chat.receiptsNote')}</Txt>
        </>
      ) : null}
    </Sheet>
  );
}

export function VotersSheet({ message, info, onClose }: { message: ChatMessage | null; info: ChatInfo; onClose: () => void }) {
  const { t } = useI18n();
  const poll: Poll | null = message?.poll ?? null;
  const people = new Map(info.members.map((m) => [m.user.id, m.user]));
  return (
    <Sheet visible={message !== null && poll !== null} onClose={onClose} title={t('chat.poll.voters')}>
      {poll?.options.map((option, i) => (
        <View key={i}>
          <Txt variant="heading">{option.text}</Txt>
          <Txt variant="small">{t('chat.poll.votes', { count: option.votes })}</Txt>
          {option.voterIds.map((id) => {
            const user = people.get(id);
            return <ListRow key={id} title={user ? displayName(user) : t('chat.someone')} left={user ? <UserAvatar user={user} size={34} /> : undefined} style={{ minHeight: 46 }} />;
          })}
        </View>
      ))}
    </Sheet>
  );
}

/** Who left which reaction. */
export function ReactorsSheet({ message, info, myId, onClose }: { message: ChatMessage | null; info: ChatInfo; myId: number; onClose: () => void }) {
  const { t } = useI18n();
  // Only groups come with their members.
  const { me } = useSettings();
  const people = new Map([...(me ? [me] : []), ...(info.partner ? [info.partner] : []), ...info.members.map((m) => m.user)].map((user) => [user.id, user]));
  const rows = (message?.reactions ?? []).flatMap((r) => (r.userIds ?? []).map((id) => ({ id, emoji: r.emoji })));
  return (
    <Sheet visible={message !== null && rows.length > 0} onClose={onClose} title={t('chat.reactions')}>
      {rows.map(({ id, emoji }) => {
        const user = people.get(id);
        return (
          <ListRow
            key={id} title={id === myId ? t('common.you') : user ? displayName(user) : t('chat.someone')} style={{ minHeight: 50 }}
            left={user ? <UserAvatar user={user} size={36} /> : undefined} right={<Text style={{ fontSize: 22 }}>{emoji}</Text>}
          />
        );
      })}
    </Sheet>
  );
}

export type ReportTarget = { userId?: number; messageId?: number; name: string };

export function ReportSheet({ chatId, target, onClose }: { chatId: number; target: ReportTarget | null; onClose: () => void }) {
  const { t } = useI18n();
  const { colors } = useTheme();
  const errorText = useErrorText();
  const { showToast } = useToast();
  const [reason, setReason] = useState<ReportReason>('spam');
  const [details, setDetails] = useState('');
  const [busy, setBusy] = useState(false);
  const send = async () => {
    if (!target) return;
    setBusy(true);
    try {
      await chats.report(chatId, {
        reason, details: details.trim() || undefined,
        ...(target.messageId ? { messageId: target.messageId } : target.userId ? { userId: target.userId } : {}),
      });
      showToast(t('chat.reported'), { tone: 'success' });
      setDetails('');
      onClose();
    } catch (err) {
      showToast(errorText(err), { tone: 'error' });
    } finally {
      setBusy(false);
    }
  };
  return (
    <Sheet
      visible={target !== null} onClose={onClose} title={t('chat.reportTitle', { username: target?.name ?? '' })}
      footer={<Button title={t('chat.reportSubmit')} variant="danger" size="lg" loading={busy} onPress={() => void send()} fullWidth />}
    >
      <View accessibilityRole="radiogroup">
        {REPORT_REASONS.map((r) => (
          <Press
            key={r} onPress={() => setReason(r)} accessibilityRole="radio" accessibilityState={{ checked: r === reason }} aria-checked={r === reason}
            accessibilityLabel={t(`report.reason.${r}`)} style={{ flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 46 }}
          >
            <Ionicons name={r === reason ? 'radio-button-on' : 'radio-button-off'} size={21} color={r === reason ? colors.primary : colors.faint} />
            <Txt>{t(`report.reason.${r}`)}</Txt>
          </Press>
        ))}
      </View>
      <Field label={t('chat.reportDetails')} placeholder={t('chat.reportDetailsPlaceholder')} value={details} onChangeText={setDetails} maxLength={REPORT_DETAILS_MAX} multiline />
    </Sheet>
  );
}

