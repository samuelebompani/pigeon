import React from 'react';
import { View } from 'react-native';
import type { MessageHitV2 } from '@pigeon/shared';
import { chatTitle, displayName, useSettings } from '../data';
import { formatListTime } from '../format';
import { useI18n } from '../i18n';
import { plainText } from '../chat/text';
import { messagePreview } from '../message-preview';
import { ChatAvatar, ListRow, Txt } from '../ui';
import { snippet } from './logic';

/** A message outside its chat: search results and saved messages. */
export const HitRow = React.memo(function HitRow({ hit, query = '', right, onPress }: {
  hit: MessageHitV2; query?: string; right?: React.ReactNode; onPress: () => void;
}) {
  const { t, locale } = useI18n();
  const { me } = useSettings();
  const { message } = hit;
  const mine = message.userId === me?.id;
  const author = message.authorKind === 'pigeon' ? '' : mine ? `${t('common.you')}: ` : message.author && hit.kind === 'group' ? `${displayName(message.author)}: ` : '';
  const { head, match, tail } = snippet(plainText(messagePreview(message, t)), query);
  return (
    <ListRow
      left={<ChatAvatar chat={hit} size={44} />}
      title={chatTitle(hit)}
      subtitle={(
        <Txt variant="small" numberOfLines={3}>
          {author}{head}{match ? <Txt variant="small" color="primaryDeep" style={{ fontWeight: '700' }}>{match}</Txt> : null}{tail}
        </Txt>
      )}
      right={<View style={{ alignItems: 'flex-end' }}><Txt variant="caption">{formatListTime(message.createdAt, locale)}</Txt>{right}</View>}
      onPress={onPress}
    />
  );
});
