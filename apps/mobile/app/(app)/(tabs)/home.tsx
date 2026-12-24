import React from 'react';
import { EmptyArt } from '../../../src/art';
import { ChatList } from '../../../src/home/ChatList';
import { useI18n } from '../../../src/i18n';
import { EmptyState, Screen, useTwoPane } from '../../../src/ui';

/** The chats on phones. On wide windows they are already on the left, so this side waits for a choice. */
export default function HomeScreen() {
  const { t } = useI18n();
  if (useTwoPane()) {
    return (
      <Screen tone="clear" style={{ justifyContent: 'center' }}>
        <EmptyState art={<EmptyArt kind="chats" size={260} />} title={t('shell.pickChat')} body={t('shell.pickChatBody')} />
      </Screen>
    );
  }
  return <Screen floating={false}><ChatList /></Screen>;
}
