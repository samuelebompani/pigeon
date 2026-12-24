import React, { useMemo, useState } from 'react';
import { ScrollView, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import type { UserV2 } from '@pigeon/shared';
import { PipPoster } from '../components/PipPoster';
import { displayName, useHome } from '../data';
import { matchChats } from '../home/logic';
import { useI18n } from '../i18n';
import { EmptyState, Press, SearchField, Txt, useTheme, UserAvatar } from '../ui';

/** People I already chat with: only they can be put in a group. */
export function PeoplePicker({ selected, onChange, exclude = [], onInvite }: {
  selected: UserV2[]; onChange: (people: UserV2[]) => void; exclude?: number[]; onInvite?: () => void;
}) {
  const { t } = useI18n();
  const { colors, radius } = useTheme();
  const { conversations } = useHome();
  const [query, setQuery] = useState('');
  const all = useMemo(
    () => conversations.filter((c) => c.kind === 'direct' && !exclude.includes(c.partner.id)),
    [conversations, exclude],
  );
  const shown = query.trim() ? matchChats(all, query) : all;
  const toggle = (user: UserV2) =>
    onChange(selected.some((p) => p.id === user.id) ? selected.filter((p) => p.id !== user.id) : [...selected, user]);
  if (all.length === 0) {
    return (
      <EmptyState
        art={<PipPoster pose="walk" size={110} />} title={t('groups.pick.none')} body={t('groups.pick.noneBody')}
        action={onInvite ? { title: t('home.share.title'), icon: 'person-add', onPress: onInvite } : undefined}
      />
    );
  }
  return (
    <View style={{ gap: 8 }}>
      {selected.length ? (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flexGrow: 0 }} contentContainerStyle={{ gap: 10, paddingVertical: 4 }}>
          {selected.map((user) => (
            <Press key={user.id} onPress={() => toggle(user)} accessibilityLabel={t('groups.pick.remove', { name: displayName(user) })} style={{ width: 62, alignItems: 'center', gap: 2 }}>
              <UserAvatar user={user} size={48} />
              <View style={{ position: 'absolute', right: 4, top: -2, backgroundColor: colors.surface, borderRadius: 10 }}>
                <Ionicons name="close-circle" size={19} color={colors.muted} />
              </View>
              <Txt variant="caption" color="muted" numberOfLines={1}>{displayName(user).split(' ')[0]}</Txt>
            </Press>
          ))}
        </ScrollView>
      ) : null}
      {all.length > 6 ? <SearchField value={query} onChangeText={setQuery} placeholder={t('groups.pick.search')} /> : null}
      <View>
        {shown.map((chat) => {
          const user = chat.partner as UserV2;
          const active = selected.some((p) => p.id === user.id);
          return (
            <Press
              key={user.id} onPress={() => toggle(user)} effect="highlight" feedback="select" accessibilityRole="checkbox"
              accessibilityLabel={displayName(user)} accessibilityState={{ checked: active }} aria-checked={active}
              style={{ flexDirection: 'row', alignItems: 'center', gap: 12, padding: 8, minHeight: 58, borderRadius: radius.md }}
            >
              <UserAvatar user={user} size={42} />
              <View style={{ flex: 1, minWidth: 0 }}>
                <Txt variant="heading" numberOfLines={1}>{displayName(user)}</Txt>
                <Txt variant="small">@{user.username}</Txt>
              </View>
              <Ionicons name={active ? 'checkmark-circle' : 'ellipse-outline'} size={26} color={active ? colors.primary : colors.borderStrong} />
            </Press>
          );
        })}
      </View>
    </View>
  );
}
