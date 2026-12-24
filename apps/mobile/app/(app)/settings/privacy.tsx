import React, { useState } from 'react';
import { useRouter } from 'expo-router';
import { PipPoster } from '../../../src/components/PipPoster';
import { useSettings } from '../../../src/data';
import { useAction } from '../../../src/home/useAction';
import { useI18n } from '../../../src/i18n';
import { account } from '../../../src/settings/account';
import { SettingsPage, ToggleRow } from '../../../src/settings/SettingsPage';
import { Avatar, Button, EmptyState, ListRow, Section, Sheet, SkeletonRows } from '../../../src/ui';

export default function PrivacyScreen() {
  const { t } = useI18n();
  const router = useRouter();
  const { me, update } = useSettings();
  const { busy, run } = useAction();
  const [blocked, setBlocked] = useState<string[] | null>(null);
  const [open, setOpen] = useState(false);
  if (!me) return null;
  const showBlocked = () => {
    setOpen(true);
    setBlocked(null);
    void run('blocked', async () => setBlocked(await account.blocked())).then((ok) => ok || setOpen(false));
  };
  return (
    <SettingsPage title={t('profile.privacy')}>
      <Section title={t('settings.privacy.who')} footer={t('settings.privacy.lastSeenOff')}>
        <ToggleRow icon="time-outline" title={t('profile.lastSeen')} note={t('profile.lastSeenNote')} value={me.showLastSeen} onChange={(on) => void run('pref', () => update({ showLastSeen: on }))} />
        <ToggleRow icon="checkmark-done-outline" title={t('profile.readReceipts')} note={t('profile.readReceiptsNote')} value={me.readReceipts} onChange={(on) => void run('pref', () => update({ readReceipts: on }))} />
      </Section>
      <Section title={t('settings.privacy.messages')} footer={t('settings.privacy.honest')}>
        <ListRow icon="lock-closed-outline" title={t('secret.title')} subtitle={t('home.new.secretBody')} chevron onPress={() => router.navigate('/secret' as never)} />
        <ListRow icon="document-text-outline" title={t('profile.terms')} chevron onPress={() => router.navigate('/legal' as never)} />
      </Section>
      <Section><ListRow icon="hand-left-outline" title={t('settings.blocked')} chevron onPress={showBlocked} /></Section>
      <Sheet visible={open} onClose={() => setOpen(false)} title={t('settings.blocked')}>
        {!blocked ? <SkeletonRows count={2} />
          : blocked.length === 0 ? <EmptyState art={<PipPoster pose="happy" size={110} />} title={t('settings.blocked.none')} body={t('settings.blocked.noneBody')} />
            : blocked.map((username) => (
              <ListRow
                key={username} left={<Avatar size={40} />} title={`@${username}`}
                right={(
                  <Button
                    title={t('settings.blocked.undo')} accessibilityLabel={`${t('settings.blocked.undo')} @${username}`} size="sm" variant="secondary" loading={busy === username}
                    onPress={() => void run(username, async () => {
                      await account.unblock(username);
                      setBlocked((now) => now?.filter((name) => name !== username) ?? null);
                    }, t('settings.blocked.undone', { username }))}
                  />
                )}
              />
            ))}
      </Sheet>
    </SettingsPage>
  );
}
