import React from 'react';
import { Image, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useI18n } from '../i18n';
import { makeStyles, Txt, useTheme, type IconName } from '../ui';

/** How to put Pigeon on the home screen of an iPhone: the only way Apple lets a web app send notifications. */
export function InstallSteps() {
  const { t } = useI18n();
  const { colors } = useTheme();
  const styles = useStyles();
  const steps: Array<{ icon: IconName; text: string }> = [
    { icon: 'share-outline', text: t('settings.install.share') },
    { icon: 'add-circle-outline', text: t('settings.install.add') },
    { icon: 'apps-outline', text: t('settings.install.open') },
  ];
  const dots = (from: number, count: number) => Array.from({ length: count }, (_, i) => (
    <View key={from + i} style={[styles.app, { backgroundColor: [colors.violetSoft, colors.beakSoft, colors.greenSoft, colors.woodSoft][(from + i) % 4] }]} />
  ));
  return (
    <View style={styles.card} testID="install-steps">
      {/* A little iPhone: Pigeon among the apps, and the share button where Safari has it. */}
      <View style={styles.phone} accessible accessibilityRole="image" accessibilityLabel={t('settings.install.picture')}>
        <View style={styles.notch} />
        <View style={styles.apps}>
          {dots(0, 4)}
          <View><Image source={require('../../assets/icon.png')} style={styles.app} /><View style={styles.badge} /></View>
          {dots(5, 4)}
        </View>
        <View style={styles.bar}>
          <Ionicons name="chevron-back" size={13} color={colors.faint} />
          <View style={styles.shareRing}><Ionicons name="share-outline" size={17} color={colors.onPink} /></View>
          <Ionicons name="copy-outline" size={13} color={colors.faint} />
        </View>
      </View>
      <View style={{ flex: 1, minWidth: 200, gap: 14 }}>
        {steps.map((step, i) => (
          <View key={step.icon} style={{ flexDirection: 'row', gap: 10, alignItems: 'center' }}>
            <View style={styles.number}><Txt variant="label" color="onPink">{i + 1}</Txt></View>
            <Txt style={{ flex: 1 }}>{step.text}</Txt>
            <Ionicons name={step.icon} size={22} color={colors.primary} />
          </View>
        ))}
      </View>
    </View>
  );
}

const useStyles = makeStyles(({ colors, radius }) => ({
  card: { flexDirection: 'row', flexWrap: 'wrap', gap: 20, alignItems: 'center', justifyContent: 'center', padding: 18, borderRadius: radius.xl, backgroundColor: colors.pinkSoft },
  phone: { width: 128, height: 214, borderRadius: 24, borderWidth: 4, borderColor: colors.borderStrong, backgroundColor: colors.surface, padding: 8, justifyContent: 'space-between' },
  notch: { alignSelf: 'center', width: 40, height: 8, borderRadius: 4, backgroundColor: colors.borderStrong },
  apps: { flexDirection: 'row', flexWrap: 'wrap', gap: 9, justifyContent: 'center' },
  app: { width: 26, height: 26, borderRadius: 7 },
  badge: { position: 'absolute', top: -4, right: -4, width: 10, height: 10, borderRadius: 5, backgroundColor: colors.red },
  bar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-around', height: 34 },
  shareRing: { width: 32, height: 32, borderRadius: 16, backgroundColor: colors.pink, alignItems: 'center', justifyContent: 'center' },
  number: { width: 26, height: 26, borderRadius: 13, backgroundColor: colors.pink, alignItems: 'center', justifyContent: 'center' },
}));
