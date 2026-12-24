import React, { useCallback, useEffect, useState } from 'react';
import { Linking, Platform, View } from 'react-native';
import { PipPoster, type PipPose } from '../../../src/components/PipPoster';
import { useSettings } from '../../../src/data';
import { useAction } from '../../../src/home/useAction';
import { useI18n } from '../../../src/i18n';
import { onAppVisible } from '../../../src/lifecycle';
import { disablePushOnDevice, enablePushOnDevice, getPushStatus, type PushStatus } from '../../../src/push';
import { InstallSteps } from '../../../src/settings/InstallSteps';
import { SettingsPage, ToggleRow } from '../../../src/settings/SettingsPage';
import { Button, makeStyles, Section, Skeleton, Txt } from '../../../src/ui';

const POSE: Record<PushStatus, PipPose> = { enabled: 'happy', off: 'sleep', denied: 'sad', unavailable: 'read', needsInstall: 'walk' };

export default function NotificationsScreen() {
  const { t } = useI18n();
  const styles = useStyles();
  const { me, update } = useSettings();
  const { busy, run } = useAction();
  const [status, setStatus] = useState<PushStatus | null>(null);
  const check = useCallback(() => void getPushStatus().then(setStatus, () => setStatus('unavailable')), []);
  useEffect(() => {
    check();
    // Back from the phone's settings: the answer may be different now.
    return onAppVisible((visible) => visible && check());
  }, [check]);
  if (!me) return null;
  const web = Platform.OS === 'web';
  const body = status === 'denied' ? t(web ? 'settings.push.deniedWeb' : 'settings.push.denied') : status ? t(`settings.push.${status}`) : '';
  return (
    <SettingsPage title={t('profile.notifications')}>
      <View style={[styles.card, status === 'enabled' ? styles.on : null]} testID={`push-${status ?? 'loading'}`}>
        {status ? (
          <>
            <PipPoster pose={POSE[status]} size={96} />
            <View style={{ flex: 1, gap: 6 }}>
              <Txt variant="heading">{t(`settings.push.${status}.title`)}</Txt>
              <Txt variant="small" color="text">{body}</Txt>
              {status === 'off' ? (
                <Button
                  title={t('home.push.on')} size="sm" style={{ alignSelf: 'flex-start' }} loading={busy === 'push'}
                  onPress={() => void run('push', async () => {
                    const result = await enablePushOnDevice();
                    setStatus(result === 'enabled' ? 'enabled' : result);
                  })}
                />
              ) : null}
              {status === 'enabled' && web ? (
                <Button
                  title={t('settings.push.turnOff')} size="sm" variant="secondary" style={{ alignSelf: 'flex-start' }} loading={busy === 'push'}
                  onPress={() => void run('push', async () => {
                    await disablePushOnDevice();
                    setStatus('off');
                  })}
                />
              ) : null}
              {!web && (status === 'denied' || status === 'enabled') ? (
                <Button title={t('settings.push.openSettings')} size="sm" variant="secondary" style={{ alignSelf: 'flex-start' }} onPress={() => void Linking.openSettings()} />
              ) : null}
            </View>
          </>
        ) : <Skeleton height={96} radius={20} />}
      </View>
      {status === 'needsInstall' ? <InstallSteps /> : null}
      <Section title={t('settings.push.what')} footer={t('settings.push.whatNote')}>
        <ToggleRow icon="chatbubble-ellipses-outline" title={t('profile.notifyMessages')} value={me.notifyMessages} onChange={(on) => void run('pref', () => update({ notifyMessages: on }))} />
        <ToggleRow icon="egg-outline" title={t('profile.notifyPigeon')} value={me.notifyPigeon} onChange={(on) => void run('pref', () => update({ notifyPigeon: on }))} />
      </Section>
      <Txt variant="small">{t('settings.push.privacy')}</Txt>
    </SettingsPage>
  );
}

const useStyles = makeStyles(({ colors, radius }) => ({
  card: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 16, borderRadius: radius.xl, backgroundColor: colors.surface3, minHeight: 128 },
  on: { backgroundColor: colors.greenSoft },
}));
