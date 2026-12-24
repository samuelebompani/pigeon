import React, { useEffect, useMemo, useState } from 'react';
import { View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { GROUP_DESCRIPTION_MAX, GROUP_MAX_MEMBERS, GROUP_TITLE_MAX, type ChatMember, type UserV2 } from '@pigeon/shared';
import { PipPoster } from '../../../src/components/PipPoster';
import { chats, displayName, groups, isMuted, uploadAvatar, useChat, useHome, useSettings } from '../../../src/data';
import { memberActions, successorOf, type MemberAction } from '../../../src/groups/logic';
import { PeoplePicker } from '../../../src/groups/PeoplePicker';
import { column } from '../../../src/home/column';
import { MUTE_FOREVER } from '../../../src/home/logic';
import { ShareCard } from '../../../src/home/ShareCard';
import { useAction } from '../../../src/home/useAction';
import { useErrorText, useI18n } from '../../../src/i18n';
import { openChat, returnToChat, toChatList } from '../../../src/navigation';
import { PhotoButton } from '../../../src/settings/PhotoButton';
import {
  Badge, BottomInset, Button, ChatAvatar, EmptyState, Field, Header, KeyboardScrollView, ListRow, Menu, Screen, Section, Sheet,
  SkeletonRows, Switch, Txt, useDialog, UserAvatar, type IconName,
} from '../../../src/ui';

const ICONS: Record<MemberAction, IconName> = { promote: 'shield-checkmark-outline', demote: 'shield-outline', transfer: 'key-outline', remove: 'person-remove-outline' };

export default function GroupScreen() {
  const { t } = useI18n();
  const errorText = useErrorText();
  const router = useRouter();
  const dialog = useDialog();
  const id = Number(useLocalSearchParams<{ id: string }>().id);
  const { info, loading, error, gone, reload } = useChat(id);
  const { me } = useSettings();
  const { conversations } = useHome();
  const { busy, run } = useAction();
  const [target, setTarget] = useState<{ member: ChatMember; anchor: { x: number; y: number } | null } | null>(null);
  const [editing, setEditing] = useState(false);
  const [adding, setAdding] = useState(false);
  const [people, setPeople] = useState<UserV2[]>([]);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  useEffect(() => {
    if (gone) toChatList(router);
  }, [gone, router]);
  const memberIds = useMemo(() => info?.members.map((m) => m.user.id) ?? [], [info?.members]);

  if (!info || !me || info.kind !== 'group') {
    return (
      <Screen>
        <Header title={t('groups.info')} />
        {loading || gone ? <SkeletonRows /> : (
          <EmptyState art={<PipPoster pose="sad" size={120} />} title={error ? errorText(error) : t('error.group.only')} action={{ title: t('common.retry'), onPress: () => void reload().catch(() => undefined) }} />
        )}
      </Screen>
    );
  }
  const { group, members } = info;
  const role = group.myRole;
  const admin = role !== 'member';
  const link = group.inviteCode ? groups.inviteLink(group.inviteCode) : null;
  const order = { owner: 0, admin: 1, member: 2 };
  const sorted = [...members].sort((a, b) => order[a.role] - order[b.role] || displayName(a.user).localeCompare(displayName(b.user)));

  const act = async (action: MemberAction, member: ChatMember) => {
    const name = displayName(member.user);
    if (action === 'promote' || action === 'demote') {
      await run('role', () => groups.setRole(id, member.user.id, action === 'promote' ? 'admin' : 'member'), t(`groups.${action}.done`, { name }));
      return;
    }
    const sure = await dialog.confirm({
      title: t(`groups.${action}.title`, { name }), body: t(`groups.${action}.body`), confirmLabel: t(`groups.${action}`), danger: true,
    });
    if (!sure) return;
    if (action === 'transfer') await run('role', () => groups.setRole(id, member.user.id, 'owner'), t('groups.transfer.done', { name }));
    // Removing somebody also makes a new invite link: the reload in groups.remove brings it here.
    else await run('remove', () => groups.remove(id, member.user.id), t('groups.remove.done', { name }));
  };
  const leave = async () => {
    const next = role === 'owner' ? successorOf(members, me.id) : null;
    const body = role !== 'owner' ? t('groups.leave.body')
      : next ? t('groups.leave.owner', { name: displayName(next.user) }) : t('groups.leave.last');
    if (!(await dialog.confirm({ title: t('groups.leave.title', { title: group.title }), body, confirmLabel: t('groups.leave'), danger: true, art: <PipPoster pose="sad" size={96} /> }))) return;
    if (await run('leave', () => groups.leave(id), t('groups.left'))) toChatList(router);
  };
  const closeEdit = async () => {
    const changed = title.trim() !== group.title || description.trim() !== group.description;
    if (changed && !(await dialog.confirm({
      title: t('settings.unsaved.title'), body: t('groups.edit.unsaved'), confirmLabel: t('settings.unsaved.leave'), cancelLabel: t('settings.unsaved.stay'), danger: true,
    }))) return;
    setEditing(false);
  };
  const save = async () => {
    if (await run('save', () => groups.update(id, { title: title.trim(), description: description.trim() }), t('groups.saved'))) setEditing(false);
  };
  const add = async () => {
    if (await run('add', () => groups.add(id, people.map((p) => p.username)), t('groups.added', { count: people.length }))) {
      setAdding(false);
      setPeople([]);
    }
  };
  const talkTo = (user: UserV2) => {
    const chat = conversations.find((c) => c.partner?.id === user.id);
    if (chat) openChat(router, chat.chatId);
    else router.push(`/new-chat?u=${user.username}` as never);
  };

  return (
    <Screen>
      <Header title={t('groups.info')} />
      <KeyboardScrollView contentContainerStyle={[column, { padding: 16, gap: 22 }]}>
        <View style={{ alignItems: 'center', gap: 6 }}>
          {admin ? (
            <PhotoButton
              size={104} hasPhoto={group.avatarUrl !== null} label={t('groups.photo')}
              onPick={async (file) => groups.update(id, { avatarMediaId: file ? await uploadAvatar(file) : null })}
            >
              <ChatAvatar chat={info} size={104} />
            </PhotoButton>
          ) : <ChatAvatar chat={info} size={104} />}
          <Txt variant="title" center style={{ marginTop: 8 }}>{group.title}</Txt>
          <Txt variant="small">{t('groups.members', { count: group.memberCount })}</Txt>
          {group.description ? <Txt center style={{ maxWidth: 420 }}>{group.description}</Txt> : null}
          {admin ? (
            <Button
              title={t(group.description ? 'groups.edit' : 'groups.addDescription')} icon="create-outline" variant="ghost" size="sm"
              onPress={() => {
                setTitle(group.title);
                setDescription(group.description);
                setEditing(true);
              }}
            />
          ) : null}
        </View>

        <Section>
          <ListRow icon="chatbubbles-outline" title={t('groups.openChat')} chevron onPress={() => returnToChat(router, id)} />
          <ListRow icon="egg-outline" title={t('groups.openNest')} chevron onPress={() => router.navigate(`/nest/${id}` as never)} />
          <ListRow
            icon="notifications-off-outline" title={t('home.menu.mute')}
            right={<Switch label={t('home.menu.mute')} value={isMuted(info.settings)} onValueChange={(on) => void run('mute', () => chats.mute(id, on ? MUTE_FOREVER : null))} />}
          />
        </Section>

        <Section title={t('groups.members', { count: members.length })}>
          {admin && members.length < GROUP_MAX_MEMBERS ? <ListRow icon="person-add" title={t('groups.add')} onPress={() => setAdding(true)} /> : null}
          {sorted.map((member) => {
            const isMe = member.user.id === me.id;
            return (
              <ListRow
                key={member.user.id}
                left={<UserAvatar user={member.user} size={42} presence={!isMe} />}
                title={isMe ? t('common.you') : displayName(member.user)}
                subtitle={`@${member.user.username}`}
                right={member.role === 'member' ? null : <Badge label={t(`groups.role.${member.role}`)} tone={member.role === 'owner' ? 'pink' : 'violet'} />}
                accessibilityLabel={`${displayName(member.user)}, ${t(`groups.role.${member.role}`)}`}
                onPress={isMe ? undefined : () => setTarget({ member, anchor: null })}
                onContextMenu={isMe ? undefined : (anchor) => setTarget({ member, anchor })}
              />
            );
          })}
        </Section>

        {link ? (
          <ShareCard link={link} title={t('groups.invite.title')} body={t('groups.invite.body')} message={t('groups.invite.message', { title: group.title, url: link })}>
            <Button
              title={t('groups.invite.reset')} icon="refresh" variant="ghost" size="sm" loading={busy === 'reset'}
              onPress={() => void dialog.confirm({ title: t('groups.invite.reset'), body: t('groups.invite.resetBody'), confirmLabel: t('groups.invite.resetOk'), danger: true })
                .then((yes) => yes && run('reset', () => groups.resetInvite(id), t('groups.invite.resetDone')))}
            />
          </ShareCard>
        ) : null}

        <Section><ListRow icon="exit-outline" danger title={t('groups.leave')} onPress={() => void leave()} /></Section>
        <BottomInset min={16} />
      </KeyboardScrollView>

      <Menu
        visible={target !== null} anchor={target?.anchor} onClose={() => setTarget(null)} title={target ? displayName(target.member.user) : undefined}
        items={target ? [
          { label: t('groups.write'), icon: 'chatbubble-outline', onPress: () => talkTo(target.member.user) },
          ...memberActions(role, target.member.role, false).map((action) => ({
            label: t(`groups.${action}`), icon: ICONS[action], danger: action === 'remove', onPress: () => void act(action, target.member),
          })),
        ] : []}
      />
      <Sheet
        visible={editing} onClose={() => void closeEdit()} title={t('groups.edit')}
        footer={<Button title={t('common.save')} fullWidth size="lg" disabled={!title.trim()} loading={busy === 'save'} onPress={() => void save()} />}
      >
        <Field label={t('groups.name')} value={title} onChangeText={setTitle} maxLength={GROUP_TITLE_MAX} counter />
        <Field label={t('groups.description')} value={description} onChangeText={setDescription} maxLength={GROUP_DESCRIPTION_MAX} counter multiline placeholder={t('groups.descriptionPlaceholder')} />
      </Sheet>
      <Sheet
        visible={adding} onClose={() => setAdding(false)} title={t('groups.add')}
        footer={people.length ? <Button title={t('groups.addCount', { count: people.length })} fullWidth size="lg" loading={busy === 'add'} onPress={() => void add()} /> : null}
      >
        <PeoplePicker selected={people} onChange={setPeople} exclude={memberIds} />
      </Sheet>
    </Screen>
  );
}
