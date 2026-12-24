import React, { useCallback } from 'react';
import { useAuth } from '../auth';
import { PipPoster } from '../components/PipPoster';
import { messages, useSecretChats } from '../data';
import { useI18n } from '../i18n';
import { useDialog } from '../ui';

/** Signs out, after saying what would be lost: messages not sent yet, and sealed letters, which live only here. */
export function useLogout(): () => Promise<void> {
  const { logout } = useAuth();
  const { t } = useI18n();
  const dialog = useDialog();
  const { chats } = useSecretChats();
  const secrets = chats.filter((c) => c.status === 'open' || c.status === 'outgoing').length;
  return useCallback(async () => {
    const waiting = messages.waiting();
    const body = [
      waiting ? t('settings.logout.waiting', { count: waiting }) : '',
      secrets ? t('settings.logout.secret', { count: secrets }) : '',
      !waiting && !secrets ? t('settings.logout.body') : '',
    ].filter(Boolean).join('\n\n');
    const sure = await dialog.confirm({
      title: t('settings.logout.title'), body, confirmLabel: t('auth.logout'), danger: true,
      art: <PipPoster pose={waiting || secrets ? 'sad' : 'fly'} size={100} />,
    });
    if (sure) await logout();
  }, [dialog, logout, secrets, t]);
}
