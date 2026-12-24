import React, { useCallback, useEffect, useState } from 'react';
import { View } from 'react-native';
import type { SearchResult, UserV2 } from '@pigeon/shared';
import { EmptyArt, PipPoster } from '../art';
import { chats, displayName, useSettings } from '../data';
import { useErrorText, useI18n } from '../i18n';
import { Button, EmptyState, Field, makeStyles, SkeletonRows, Txt, UserAvatar } from '../ui';
import { useAction } from './useAction';

/** Looks one person up by exact username and offers the right next step: open, answer, or introduce yourself. */
export function PersonCard({ username, onOpen }: { username: string; onOpen: (chatId: number) => void }) {
  const { t } = useI18n();
  const errorText = useErrorText();
  const styles = useStyles();
  const { me } = useSettings();
  const { busy, run } = useAction();
  const [state, setState] = useState<{ result?: SearchResult | null; error?: unknown }>({});
  const [note, setNote] = useState(() => t('home.intro.default', { name: me ? displayName(me) : '' }));
  const isMe = me?.username.toLowerCase() === username.toLowerCase();

  const load = useCallback((alive: () => boolean = () => true) => {
    setState({});
    chats.findUser(username).then(
      ({ result }) => alive() && setState({ result }),
      (error: unknown) => alive() && setState({ error }),
    );
  }, [username]);
  useEffect(() => {
    if (isMe) return;
    let active = true;
    load(() => active);
    return () => {
      active = false;
    };
  }, [load, isMe]);

  if (isMe) return <EmptyState art={<PipPoster pose="hop" size={120} />} title={t('home.find.self')} body={t('home.find.selfBody')} />;
  if (state.error) return <EmptyState title={errorText(state.error)} action={{ title: t('common.retry'), onPress: () => load() }} />;
  if (state.result === undefined) return <SkeletonRows count={1} />;
  if (!state.result) {
    return <EmptyState art={<EmptyArt kind="results" size={180} />} title={t('home.find.none', { username })} body={t('home.find.noneBody')} />;
  }
  const { chat, blocked } = state.result;
  const user = state.result.user as UserV2;
  const writable = !chat && !blocked;
  const status = blocked ? 'blocked' : !chat ? null
    : chat.status === 'accepted' ? 'accepted' : chat.status === 'declined' ? 'closed' : chat.requestedByMe ? 'requested' : 'incoming';
  return (
    <View style={styles.card} testID="person">
      <UserAvatar user={user} size={84} ring />
      <View style={{ alignItems: 'center' }}>
        <Txt variant="title" center>{displayName(user)}</Txt>
        <Txt color="muted">@{user.username}</Txt>
      </View>
      {user.bio ? <Txt center>{user.bio}</Txt> : null}
      {status ? <Txt variant="small" center>{t(`home.result.${status}`)}</Txt> : null}
      {writable ? (
        <View style={{ alignSelf: 'stretch', gap: 12 }}>
          <Field
            label={t('home.introTitle')} value={note} onChangeText={setNote} multiline maxLength={500} counter
            placeholder={t('home.introPlaceholder', { username: user.username })} hint={t('home.introHint')}
          />
          <Button
            title={t('home.introSend')} icon="paper-plane" size="lg" fullWidth disabled={!note.trim()} loading={busy === 'send'}
            onPress={() => void run('send', async () => onOpen((await chats.request(user.username, note.trim())).chatId), t('home.introSent'))}
          />
        </View>
      ) : null}
      {chat && !blocked && chat.status !== 'declined' ? (
        <Button title={t(chat.status === 'accepted' ? 'home.result.open' : 'home.result.see')} icon="chatbubble-ellipses" onPress={() => onOpen(chat.id)} />
      ) : null}
    </View>
  );
}

const useStyles = makeStyles(({ colors, radius }) => ({
  card: { alignItems: 'center', gap: 12, padding: 18, borderRadius: radius.xl, backgroundColor: colors.surface2, borderWidth: 1, borderColor: colors.border },
}));
