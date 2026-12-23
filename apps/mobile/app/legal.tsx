import React from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { LEGAL_VERSION } from '@pigeon/shared';
import { Screen } from '../src/components/Screen';
import { LangToggle } from '../src/components/AuthShell';
import { useI18n } from '../src/i18n';
import { colors, fonts, radius, shadow } from '../src/theme';

const SECTIONS = [1, 2, 3, 4, 5, 6, 7, 8] as const;

/** In-app Terms of Service and Privacy Policy summary (required for informed consent). */
export default function LegalScreen() {
  const router = useRouter();
  const { t } = useI18n();

  const goBack = () => {
    if (router.canGoBack()) router.back();
    else router.replace('/login' as never);
  };

  return (
    <Screen maxWidth={640} tone="clear" edges={['top', 'left', 'right', 'bottom']}>
      <ScrollView contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>
        <View style={styles.topBar}>
          <Pressable onPress={goBack} accessibilityRole="button" hitSlop={10} style={styles.backBtn}>
            <Ionicons name="chevron-back" size={20} color={colors.textStrong} />
            <Text style={styles.backText}>{t('common.back')}</Text>
          </Pressable>
          <LangToggle />
        </View>

        <Text style={styles.title}>{t('legal.title')}</Text>
        <Text style={styles.subtitle}>{t('legal.subtitle')}</Text>

        {SECTIONS.map((n) => (
          <View key={n} style={styles.card}>
            <Text style={styles.cardTitle}>{t(`legal.s${n}.title`)}</Text>
            <Text style={styles.body}>{t(`legal.s${n}.body`)}</Text>
          </View>
        ))}

        <Text style={styles.version}>{t('legal.updated', { version: LEGAL_VERSION })}</Text>
        <View style={{ height: 16 }} />
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  scroll: { paddingHorizontal: 20, paddingTop: 12, paddingBottom: 24, gap: 12 },
  topBar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  backBtn: { flexDirection: 'row', alignItems: 'center', gap: 2, paddingVertical: 4 },
  backText: { fontFamily: fonts.semibold, fontSize: 14, color: colors.textStrong },
  title: { fontFamily: fonts.display, fontSize: 26, color: colors.textStrong, letterSpacing: -0.4 },
  subtitle: { fontFamily: fonts.regular, fontSize: 14, color: colors.muted, lineHeight: 20 },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.xl,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 15,
    gap: 6,
    ...shadow.sm,
  },
  cardTitle: { fontFamily: fonts.semibold, fontSize: 15, color: colors.textStrong },
  body: { fontFamily: fonts.regular, fontSize: 13.5, color: colors.text, lineHeight: 20 },
  version: { fontFamily: fonts.mono, fontSize: 10.5, color: colors.muted, textAlign: 'center', marginTop: 4 },
});
