import React, { useState } from 'react';
import { useRouter } from 'expo-router';
import { DISAPPEARING_OPTIONS } from '@pigeon/shared';
import { chats, chatTitle, isMuted, useSecretChats, type ChatInfo } from '../data';
import { muteUntil } from '../home/logic';
import { useErrorText, useI18n } from '../i18n';
import { hasLetters } from '../secret-ui/view';
import { Menu, useDialog, useToast, type MenuItem } from '../ui';
import type { Anchor } from './room';

type Which = 'main' | 'mute' | 'timer';

/** Settings of one chat, for the menu in the header and for the info screen. */
export function useChatMenu(info: ChatInfo, { onReport, onSearch }: { onReport: () => void; onSearch: () => void }) {
  const { chatId } = info;
  const { t, tx } = useI18n();
  const router = useRouter();
  const errorText = useErrorText();
  const { showToast } = useToast();
  const { confirm } = useDialog();
  const sealed = hasLetters(useSecretChats().chats, info.partner?.id);
  const [at, setAt] = useState<Anchor>(null);
  const [which, setWhich] = useState<Which | null>(null);
  const name = chatTitle(info);
  const muted = isMuted(info.settings);
  const accepted = info.rawStatus === 'accepted' && info.status !== 'blocked';
  // Groups: only admins may change it, and the server checks.
  const canTime = accepted && (info.kind === 'direct' || info.group.myRole !== 'member');
  const run = (call: Promise<unknown>, done?: string) => {
    call.then(() => done && showToast(done, { tone: 'success' }), (err: unknown) => showToast(errorText(err), { tone: 'error' }));
  };
  // The menu closes itself on a choice; the next one opens after that.
  const then = (next: Which) => setTimeout(() => setWhich(next), 260);
  const mute = () => (muted ? run(chats.mute(chatId, null), t('chat.unmuted')) : void then('mute'));
  const timer = () => void then('timer');
  const toggleBlock = async () => {
    if (info.blockedByMe) {
      run(chats.unblock(chatId), t('chat.unblockedDone', { username: name }));
      return;
    }
    const body = [t('chat.blockedByMeBody'), sealed ? t('secret.blockWarning') : ''].filter(Boolean).join('\n\n');
    if (await confirm({ title: t('chat.blockTitle', { name }), body, confirmLabel: t('chat.blockShort'), danger: true })) {
      run(chats.block(chatId), t('chat.blockedDone', { username: name }));
    }
  };
  const main: Array<MenuItem | false> = [
    { label: t(info.kind === 'group' ? 'groups.info' : 'chat.contactInfo'), icon: 'information-circle-outline', onPress: () => router.push(`/chat/${chatId}/info` as never) },
    accepted && { label: t('chat.search'), icon: 'search', onPress: onSearch },
    accepted && { label: t('chat.media'), icon: 'images-outline', onPress: () => router.push(`/chat/${chatId}/media` as never) },
    { label: t(muted ? 'home.menu.unmute' : 'home.menu.mute'), icon: muted ? 'notifications-outline' : 'notifications-off-outline', onPress: mute },
    canTime && { label: t('chat.disappearingTitle'), icon: 'timer-outline', detail: tx(`disappearing.${info.disappearingSeconds}`), onPress: timer },
    info.kind === 'direct' && info.rawStatus !== 'declined' && { label: t('chat.report', { username: name }), icon: 'flag-outline', onPress: onReport },
    info.kind === 'direct' && !info.blockedByThem && {
      label: t(info.blockedByMe ? 'chat.unblock' : 'chat.block', { username: name }), icon: 'ban-outline', danger: !info.blockedByMe, onPress: () => void toggleBlock(),
    },
  ];
  const lists: Record<Which, { title?: string; items: Array<MenuItem | false> }> = {
    main: { items: main },
    mute: {
      title: t('home.mute.title'),
      items: (['hour', 'eight', 'week', 'always'] as const).map((choice) => ({
        label: t(`home.mute.${choice}`), onPress: () => run(chats.mute(chatId, muteUntil(choice)), t('home.mute.done')),
      })),
    },
    timer: {
      title: t('chat.disappearingTitle'),
      items: DISAPPEARING_OPTIONS.map((seconds) => ({
        label: tx(`disappearing.${seconds}`), selected: seconds === info.disappearingSeconds,
        onPress: () => run(chats.setDisappearing(chatId, seconds), t('chat.disappearingChanged', { label: tx(`disappearing.${seconds}`) })),
      })),
    },
  };
  const node = (Object.keys(lists) as Which[]).map((id) => (
    <Menu key={id} visible={which === id} onClose={() => setWhich((w) => (w === id ? null : w))} anchor={at} title={lists[id].title} items={lists[id].items} />
  ));
  const show = (id: Which) => (anchor: Anchor) => {
    setAt(anchor);
    setWhich(id);
  };
  return { node, open: show('main'), openMute: show('mute'), openTimer: show('timer'), unmute: () => run(chats.mute(chatId, null), t('chat.unmuted')), toggleBlock, muted, canTime, accepted };
}
