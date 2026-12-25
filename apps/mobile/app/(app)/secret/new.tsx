import React, { useMemo, useState } from 'react';
import { ScrollView, View } from 'react-native';
import { useIsFocused, useLocalSearchParams, useRouter } from 'expo-router';
import type { UserV2 } from '@pigeon/shared';
import { displayName, useHome, useSecretChats } from '../../../src/data';
import { useErrorText, useI18n } from '../../../src/i18n';
import { Airmail, Envelope, Facts, ProblemBanner, usePaper } from '../../../src/secret-ui/Parts';
import { isLive } from '../../../src/secret-ui/view';
import { Badge, BottomInset, Button, EmptyState, Header, makeStyles, Press, Screen, SearchField, Txt, useBackCloses, useHardwareBack, UserAvatar } from '../../../src/ui';

export default function NewSecret() {
  const { username } = useLocalSearchParams<{ username?: string }>();
  const router = useRouter();
  const { t } = useI18n();
  const errorText = useErrorText();
  const paper = usePaper();
  const styles = useStyles();
  const { conversations, loaded } = useHome();
  const { manager, chats, status } = useSecretChats();
  const [query, setQuery] = useState('');
  const [picked, setPicked] = useState<string | null>(username ?? null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const people = useMemo(() => conversations.flatMap((c) => (c.partner ? [c.partner] : [])), [conversations]);
  const live = useMemo(() => new Map(chats.filter((c) => isLive(c.status)).map((c) => [c.partner.id, c.chatId])), [chats]);
  const person = people.find((p) => p.username.toLowerCase() === picked?.toLowerCase()) ?? null;
  const wanted = query.trim().toLowerCase();
  const shown = people.filter((p) => !wanted || p.username.toLowerCase().includes(wanted) || displayName(p).toLowerCase().includes(wanted));

  const focused = useIsFocused();
  const choose = (user: UserV2) => {
    const chatId = live.get(user.id);
    if (chatId !== undefined) router.replace(`/secret/${chatId}` as never);
    else {
      setError(null);
      setPicked(user.username);
    }
  };
  const request = async () => {
    if (!manager || !person) return;
    const existing = live.get(person.id);
    if (existing !== undefined) {
      router.replace(`/secret/${existing}` as never);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const chat = await manager.request(person.username);
      router.replace(`/secret/${chat.chatId}` as never);
    } catch (err) {
      setError(errorText(err));
      setBusy(false);
    }
  };

  const toPeople = person !== null && !username;
  useHardwareBack(toPeople && focused, () => { if (!busy) setPicked(null); });
  useBackCloses(toPeople && focused, () => setPicked(null));
  return (
    <Screen>
      <Header title={t('secret.new')} onBack={toPeople ? () => { if (!busy) setPicked(null); } : undefined} />
      <Airmail />
      <ProblemBanner />
      <ScrollView style={paper.root} contentContainerStyle={{ padding: 16, gap: 14, flexGrow: 1 }} keyboardShouldPersistTaps="handled">
        {status === 'unavailable' ? <EmptyState art={<Envelope mood="broken" />} title={t('secret.unsupported')} body={t('secret.unsupportedBody')} /> : person ? (
          <>
            <View style={{ alignItems: 'center', gap: 8 }}>
              <Envelope size={140} />
              <Txt variant="title" center>{displayName(person)}</Txt>
              <Txt variant="small">{`@${person.username}`}</Txt>
              <Txt color="muted" center style={{ maxWidth: 420 }}>{t('secret.requestNote', { name: displayName(person) })}</Txt>
            </View>
            <Facts />
            {error ? <Txt variant="label" color="red" center accessibilityRole="alert">{error}</Txt> : null}
            <Button title={t('secret.requestTo', { name: displayName(person) })} icon="mail" size="lg" fullWidth loading={busy} disabled={!manager} onPress={() => void request()} />
          </>
        ) : (
          <>
            <Txt variant="title">{t('secret.newTitle')}</Txt>
            <Txt color="muted">{picked && loaded ? t('secret.newNotContact', { username: picked }) : t('secret.newHint')}</Txt>
            {people.length > 5 ? <SearchField value={query} onChangeText={setQuery} placeholder={t('secret.searchPeople')} /> : null}
            {loaded && people.length === 0 ? <EmptyState art={<Envelope mood="waiting" />} title={t('secret.newEmpty')} action={{ title: t('home.new.chat'), icon: 'chatbubble-ellipses-outline', onPress: () => router.navigate('/new-chat' as never) }} /> : null}
            {shown.map((user) => (
              <Press key={user.id} onPress={() => choose(user)} accessibilityLabel={displayName(user)} style={styles.person}>
                <UserAvatar user={user} size={44} />
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Txt variant="heading" numberOfLines={1}>{displayName(user)}</Txt>
                  <Txt variant="small" numberOfLines={1}>{`@${user.username}`}</Txt>
                </View>
                {live.has(user.id) ? <Badge label={t('secret.already')} tone="violet" /> : null}
              </Press>
            ))}
          </>
        )}
        <BottomInset min={8} />
      </ScrollView>
    </Screen>
  );
}

const useStyles = makeStyles(({ colors, radius }) => ({
  person: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 64, paddingHorizontal: 14, paddingVertical: 9, borderRadius: radius.md, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border },
}));
