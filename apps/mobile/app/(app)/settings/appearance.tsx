import React from 'react';
import { View } from 'react-native';
import type { ThemePreference } from '@pigeon/shared';
import { PipPoster } from '../../../src/components/PipPoster';
import { useSettings } from '../../../src/data';
import { useI18n } from '../../../src/i18n';
import { SettingsPage } from '../../../src/settings/SettingsPage';
import { ListRow, makeStyles, Section, Segmented, Txt, useTheme } from '../../../src/ui';
import { Ionicons } from '@expo/vector-icons';

export default function AppearanceScreen() {
  const { t } = useI18n();
  const { colors } = useTheme();
  const styles = useStyles();
  const { theme, setTheme, locale, setLocale } = useSettings();
  return (
    <SettingsPage title={t('settings.appearance')}>
      <View style={styles.sample} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" aria-hidden>
        <View style={[styles.bubble, { alignSelf: 'flex-start', backgroundColor: colors.bubbleTheirs }]}><Txt style={{ color: colors.onBubbleTheirs }}>{t('settings.sample.them')}</Txt></View>
        <View style={[styles.bubble, { alignSelf: 'flex-end', backgroundColor: colors.bubbleMine }]}><Txt style={{ color: colors.onBubbleMine }}>{t('settings.sample.me')}</Txt></View>
        <View style={{ flexDirection: 'row', alignItems: 'flex-end' }}>
          <PipPoster pose="coo" size={62} />
          <View style={[styles.bubble, { backgroundColor: colors.bubblePigeon }]}><Txt style={{ color: colors.onBubblePigeon }}>{t('settings.sample.pigeon')}</Txt></View>
        </View>
      </View>
      <View style={{ gap: 8 }}>
        <Txt variant="label" color="muted">{t('settings.theme')}</Txt>
        <Segmented<ThemePreference>
          label={t('settings.theme')} value={theme} onChange={setTheme}
          options={[
            { value: 'system', label: t('settings.theme.system'), icon: 'contrast' }, { value: 'light', label: t('settings.theme.light'), icon: 'sunny' },
            { value: 'dark', label: t('settings.theme.dark'), icon: 'moon' },
          ]}
        />
        <Txt variant="small">{t('settings.themeHint')}</Txt>
      </View>
      <Section title={t('profile.language')}>
        {([['it', 'Italiano'], ['en', 'English']] as const).map(([code, name]) => (
          <ListRow key={code} icon="language" title={name} selected={locale === code} onPress={() => setLocale(code)} right={locale === code ? <Ionicons name="checkmark" size={20} color={colors.primary} /> : null} />
        ))}
      </Section>
    </SettingsPage>
  );
}

const useStyles = makeStyles(({ colors, radius }) => ({
  sample: { gap: 8, padding: 16, borderRadius: radius.xl, backgroundColor: colors.bgDeep },
  bubble: { maxWidth: '78%', paddingHorizontal: 14, paddingVertical: 9, borderRadius: 18 },
}));
