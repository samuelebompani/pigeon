import React, { useCallback, useEffect, useState } from 'react';
import { View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import type { InvitePreview } from '@pigeon/shared';
import { PipPoster } from '../../../src/components/PipPoster';
import { groups } from '../../../src/data';
import { column } from '../../../src/home/column';
import { PersonCard } from '../../../src/home/PersonCard';
import { useAction } from '../../../src/home/useAction';
import { useErrorText, useI18n } from '../../../src/i18n';
import { openChat, toChatList } from '../../../src/navigation';
import { BottomInset, Button, ChatAvatar, EmptyState, Header, KeyboardScrollView, makeStyles, Screen, SkeletonRows, Txt } from '../../../src/ui';

/** Where invite links land: /invite/CODE for a group, /invite/@name for a person. */
export default function InviteScreen() {
  const { t } = useI18n();
  const router = useRouter();
  const code = String(useLocalSearchParams<{ code: string }>().code ?? '');
  const open = useCallback((chatId: number) => {
    router.dismissTo('/home' as never);
    openChat(router, chatId);
  }, [router]);
  return (
    <Screen>
      <Header title={t(code.startsWith('@') ? 'home.invite.person' : 'groups.invite.title')} />
      <KeyboardScrollView contentContainerStyle={[column, { padding: 16, gap: 16, maxWidth: 520 }]}>
        {code.startsWith('@') ? <PersonCard key={code} username={code.slice(1)} onOpen={open} /> : <GroupInvite key={code} code={code} onOpen={open} />}
        <BottomInset min={16} />
      </KeyboardScrollView>
    </Screen>
  );
}

function GroupInvite({ code, onOpen }: { code: string; onOpen: (chatId: number) => void }) {
  const { t } = useI18n();
  const errorText = useErrorText();
  const styles = useStyles();
  const router = useRouter();
  const { busy, run } = useAction();
  const [invite, setInvite] = useState<InvitePreview | null>(null);
  const [error, setError] = useState<unknown>(null);
  const load = useCallback(() => {
    setError(null);
    groups.invite(code).then((answer) => setInvite(answer.invite), setError);
  }, [code]);
  useEffect(load, [load]);
  if (error) {
    const useless = (error as { code?: string }).code === 'group.invite_invalid';
    return (
      <EmptyState
        art={<PipPoster pose="sad" size={140} />} title={errorText(error)} body={useless ? t('groups.invite.askNew') : undefined}
        action={useless ? { title: t('groups.invite.toChats'), onPress: () => toChatList(router) } : { title: t('common.retry'), onPress: load }}
      />
    );
  }
  if (!invite) return <SkeletonRows count={2} />;
  const chat = { kind: 'group' as const, partner: null, group: { title: invite.title, description: invite.description, avatarUrl: invite.avatarUrl, memberCount: invite.memberCount, myRole: 'member' as const, inviteCode: null } };
  const member = invite.alreadyMember && invite.chatId !== null;
  return (
    <View style={styles.card}>
      <ChatAvatar chat={chat} size={104} />
      <Txt variant="hero" center>{invite.title}</Txt>
      <Txt color="muted">{t('groups.members', { count: invite.memberCount })}</Txt>
      {invite.description ? <Txt center>{invite.description}</Txt> : null}
      <PipPoster pose="happy" size={120} />
      <Txt center color="muted">{t(member ? 'groups.invite.already' : 'groups.invite.ask')}</Txt>
      <Button
        title={t(member ? 'groups.openChat' : 'groups.invite.join')} size="lg" fullWidth icon={member ? 'chatbubbles' : 'enter'} loading={busy === 'join'}
        onPress={() => {
          if (member) onOpen(invite.chatId as number);
          else void run('join', async () => onOpen((await groups.join(code)).chatId), t('groups.invite.joined', { title: invite.title }));
        }}
      />
    </View>
  );
}

const useStyles = makeStyles(({ colors, radius }) => ({
  card: { alignItems: 'center', gap: 10, padding: 22, borderRadius: radius.xl, backgroundColor: colors.pinkSoft },
}));
