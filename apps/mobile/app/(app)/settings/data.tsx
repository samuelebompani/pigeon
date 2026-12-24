import React, { useCallback, useEffect, useState } from 'react';
import { Platform } from 'react-native';
import { Image } from 'expo-image';
import { useAuth } from '../../../src/auth';
import { PipPoster } from '../../../src/components/PipPoster';
import { messages, useSettings } from '../../../src/data';
import { useAction } from '../../../src/home/useAction';
import { useI18n } from '../../../src/i18n';
import { account } from '../../../src/settings/account';
import { saveJson } from '../../../src/settings/export';
import { formatBytes } from '../../../src/settings/logic';
import { SettingsPage } from '../../../src/settings/SettingsPage';
import { ListRow, Section, useDialog } from '../../../src/ui';

export default function DataScreen() {
  const { t } = useI18n();
  const dialog = useDialog();
  const { me } = useSettings();
  const { deleteAccount } = useAuth();
  const { busy, run } = useAction();
  const [used, setUsed] = useState<number | null>(null);
  const measure = useCallback(() => {
    // Only browsers can say how much they keep for a site.
    if (Platform.OS === 'web') void navigator.storage?.estimate?.().then((e) => setUsed(e.usage ?? null), () => undefined);
  }, []);
  useEffect(measure, [measure]);
  if (!me) return null;
  const waiting = messages.waiting();
  const remove = async () => {
    if (!(await dialog.confirm({ title: t('settings.delete.title'), body: t('settings.delete.body'), confirmLabel: t('settings.delete.next'), danger: true, art: <PipPoster pose="sad" size={110} /> }))) return;
    const password = await dialog.prompt({ title: t('profile.dangerZone'), body: t('profile.deleteWarning'), label: t('auth.password'), secure: true, danger: true, confirmLabel: t('profile.deleteConfirm') });
    if (password) await run('delete', () => deleteAccount(password), t('profile.accountDeleted'));
  };
  return (
    <SettingsPage title={t('settings.data')}>
      <Section title={t('settings.storage')} footer={t('settings.storage.note')}>
        {used !== null ? <ListRow icon="pie-chart-outline" title={t('settings.storage.used')} subtitle={formatBytes(used)} /> : null}
        <ListRow icon="paper-plane-outline" title={t('settings.storage.waiting')} subtitle={waiting ? t('settings.storage.waitingCount', { count: waiting }) : t('settings.storage.waitingNone')} />
        <ListRow
          icon="images-outline" title={t('settings.storage.clear')} subtitle={t('settings.storage.clearBody')} disabled={busy !== null}
          onPress={() => void run('clear', async () => {
            await Image.clearMemoryCache();
            await Image.clearDiskCache();
            measure();
          }, t('settings.storage.cleared'))}
        />
      </Section>
      <Section title={t('settings.export.title')} footer={t('settings.export.note')}>
        <ListRow
          icon="download-outline" title={t('profile.exportData')} subtitle={t(busy === 'export' ? 'common.loading' : 'settings.export.body')} disabled={busy !== null}
          onPress={() => void run('export', async () => saveJson(`pigeon-export-${me.username}.json`, await account.export()))}
        />
      </Section>
      <Section><ListRow icon="trash-outline" danger title={t('profile.dangerZone')} subtitle={t('settings.delete.row')} disabled={busy !== null} onPress={() => void remove()} /></Section>
    </SettingsPage>
  );
}
