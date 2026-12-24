import React from 'react';
import { ScrollView, View } from 'react-native';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { LEGAL_VERSION } from '@pigeon/shared';
import { useAuth } from '../src/auth';
import { LangToggle } from '../src/components/AuthShell';
import { PipPoster } from '../src/components/PipPoster';
import { column } from '../src/home/column';
import { useI18n } from '../src/i18n';
import { goBack } from '../src/navigation';
import { BottomInset, Header, makeStyles, Screen, Txt, useTheme, type IconName } from '../src/ui';

const SECTIONS = [1, 2, 3, 4, 5, 6, 7, 8, 9] as const;
const SHORT: ReadonlyArray<readonly [1 | 2 | 3 | 4, IconName]> = [[1, 'eye-outline'], [2, 'lock-closed-outline'], [3, 'ban-outline'], [4, 'download-outline']];

/** Terms and privacy, in words people can read. */
export default function LegalScreen() {
  const router = useRouter();
  const { t } = useI18n();
  const { session } = useAuth();
  const { colors } = useTheme();
  const styles = useStyles();
  return (
    <Screen maxWidth={680}>
      <Header title={t('legal.title')} subtitle={t('legal.updated', { version: LEGAL_VERSION })} right={<LangToggle />} onBack={() => goBack(router, session ? '/home' : '/login')} />
      <ScrollView contentContainerStyle={[column, { padding: 18, gap: 20 }]}>
        <View style={styles.short}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
            <PipPoster pose="read" size={76} />
            <View style={{ flex: 1 }}>
              <Txt variant="title">{t('legal.short')}</Txt>
              <Txt variant="small" color="text">{t('legal.subtitle')}</Txt>
            </View>
          </View>
          {SHORT.map(([n, icon]) => (
            <View key={n} style={{ flexDirection: 'row', gap: 10 }}>
              <Ionicons name={icon} size={20} color={colors.pinkDeep} style={{ marginTop: 1 }} />
              <Txt style={{ flex: 1 }}>{t(`legal.short${n}`)}</Txt>
            </View>
          ))}
        </View>
        {SECTIONS.map((n) => (
          <View key={n} style={{ gap: 6 }}>
            <Txt variant="heading" accessibilityRole="header" style={{ fontSize: 17 }}>{n}. {t(`legal.s${n}.title`)}</Txt>
            <Txt style={{ lineHeight: 23 }} selectable>{t(`legal.s${n}.body`)}</Txt>
          </View>
        ))}
        <BottomInset min={16} />
      </ScrollView>
    </Screen>
  );
}

const useStyles = makeStyles(({ colors, radius }) => ({
  short: { gap: 14, padding: 18, borderRadius: radius.xl, backgroundColor: colors.pinkSoft },
}));
