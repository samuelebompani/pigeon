import React from 'react';
import { Image, View } from 'react-native';
import Constants from 'expo-constants';
import { useRouter } from 'expo-router';
import { PipPoster } from '../../../src/components/PipPoster';
import { APP_URL } from '../../../src/config';
import { useI18n } from '../../../src/i18n';
import { SettingsPage } from '../../../src/settings/SettingsPage';
import { ListRow, Section, Txt } from '../../../src/ui';

export default function AboutScreen() {
  const { t } = useI18n();
  const router = useRouter();
  return (
    <SettingsPage title={t('settings.about')}>
      <View style={{ alignItems: 'center', gap: 6 }}>
        <Image source={require('../../../assets/icon.png')} style={{ width: 92, height: 92, borderRadius: 26 }} accessibilityIgnoresInvertColors />
        <Txt variant="title">{t('app.name')}</Txt>
        <Txt color="muted">{t('settings.about.version', { version: Constants.expoConfig?.version ?? '2' })}</Txt>
        <Txt center style={{ maxWidth: 380, marginTop: 6 }}>{t('settings.about.body')}</Txt>
      </View>
      <Section>
        <ListRow icon="globe-outline" title={t('settings.about.server')} subtitle={APP_URL.replace(/^https?:\/\//, '')} />
        <ListRow icon="document-text-outline" title={t('profile.terms')} chevron onPress={() => router.navigate('/legal' as never)} />
      </Section>
      <View style={{ alignItems: 'center' }}><PipPoster pose="skate" size={130} /><Txt variant="small">{t('settings.about.love')}</Txt></View>
    </SettingsPage>
  );
}
