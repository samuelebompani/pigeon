import React, { useState } from 'react';
import { Ionicons } from '@expo/vector-icons';
import { View } from 'react-native';
import type { HomePayload } from '@pigeon/shared';
import { chats, displayName, type HomeState } from '../data';
import { formatListTime } from '../format';
import { useI18n } from '../i18n';
import { Button, makeStyles, Press, Txt, useDialog, useTheme, UserAvatar } from '../ui';
import type { UserV2 } from '@pigeon/shared';
import { useAction } from './useAction';

type Request = HomePayload['incoming'][number];

/** People who want to write to me, and the notes of mine still waiting for an answer: one line of them when there are chats below. */
export function Requests({ incoming, outgoing, compact, onOpen }: Pick<HomeState, 'incoming' | 'outgoing'> & { compact: boolean; onOpen: (chatId: number) => void }) {
  const { t, locale } = useI18n();
  const { colors } = useTheme();
  const styles = useStyles();
  const { busy, run } = useAction();
  const { confirm } = useDialog();
  const [unfolded, setUnfolded] = useState(false);
  const listed = !compact || unfolded;
  if (incoming.length + outgoing.length === 0) return null;
  const decline = async (request: Request) => {
    const name = displayName(request.partner as UserV2);
    if (await confirm({ title: t('chat.declineTitle'), body: t('chat.declineBody', { name }), confirmLabel: t('home.decline'), danger: true })) {
      await run('no', () => chats.decline(request.chatId), t('chat.requestDeclined'));
    }
  };
  const person = (request: Request, text: string) => {
    const user = request.partner as UserV2;
    return (
      <Press onPress={() => onOpen(request.chatId)} accessibilityLabel={`${displayName(user)}, ${text}`} style={styles.person}>
        <UserAvatar user={user} size={44} />
        <View style={{ flex: 1, minWidth: 0 }}>
          <View style={{ flexDirection: 'row', gap: 6 }}>
            <Txt variant="heading" numberOfLines={1} style={{ flex: 1 }}>{displayName(user)}</Txt>
            <Txt variant="caption">{formatListTime(request.requestedAt, locale)}</Txt>
          </View>
          <Txt variant="small" numberOfLines={2}>{text}</Txt>
        </View>
      </Press>
    );
  };
  return (
    <View style={{ gap: 8, paddingHorizontal: 12, paddingBottom: 8 }}>
      {incoming.length ? <Txt variant="label" color="muted" accessibilityRole="header">{t('home.incomingTitle')}</Txt> : null}
      {incoming.map((request) => (
        <View key={request.chatId} style={[styles.card, { backgroundColor: colors.pinkSoft }]}>
          {person(request, request.preview || t('home.noPreview'))}
          <View style={styles.buttons}>
            <Button
              title={t('home.decline')} variant="secondary" size="sm" style={{ flex: 1 }} disabled={busy !== null}
              onPress={() => void decline(request)}
            />
            <Button
              title={t('home.accept')} variant="pink" size="sm" style={{ flex: 1 }} loading={busy === `yes${request.chatId}`} disabled={busy !== null}
              onPress={() => void run(`yes${request.chatId}`, () => chats.accept(request.chatId), t('chat.requestAccepted'))
                .then((ok) => ok && onOpen(request.chatId))}
            />
          </View>
        </View>
      ))}
      {outgoing.length && !compact ? <Txt variant="label" color="muted" accessibilityRole="header">{t('home.outgoingTitle')}</Txt> : null}
      {outgoing.length && compact ? (
        <Press onPress={() => setUnfolded((now) => !now)} aria-expanded={unfolded} style={styles.line} testID="outgoing">
          <Ionicons name="paper-plane-outline" size={15} color={colors.muted} />
          <Txt variant="small" numberOfLines={1} style={{ flex: 1 }}>
            {outgoing.length === 1 ? t('home.outgoing.one', { name: displayName(outgoing[0]!.partner as UserV2) }) : t('home.outgoing.many', { count: outgoing.length })}
          </Txt>
          <Ionicons name={unfolded ? 'chevron-up' : 'chevron-down'} size={16} color={colors.muted} />
        </Press>
      ) : null}
      {(listed ? outgoing : []).map((request) => (
        <View key={request.chatId} style={[styles.card, styles.row]}>
          <View style={{ flex: 1, minWidth: 0 }}>{person(request, t('home.outgoingSub'))}</View>
          <Button
            title={t('common.cancel')} accessibilityLabel={t('home.cancelRequest')} variant="ghost" size="sm" disabled={busy !== null}
            onPress={() => void run('cancel', () => chats.cancelRequest(request.chatId), t('chat.requestCancelled'))}
          />
        </View>
      ))}
    </View>
  );
}

const useStyles = makeStyles(({ colors, radius }) => ({
  card: { borderRadius: radius.lg, padding: 10, gap: 8, backgroundColor: colors.surface2 },
  line: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 44, paddingHorizontal: 4 },
  row: { flexDirection: 'row', alignItems: 'center' },
  person: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 48 },
  buttons: { flexDirection: 'row', gap: 8 },
}));
