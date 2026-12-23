import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors, fonts, radius, shadow } from '../theme';
import { useI18n } from '../i18n';
import { KeyboardScrollView } from './KeyboardScrollView';
import { Pip } from './Pip';
import { Screen } from './Screen';

export function LangToggle() {
  const { locale, setLocale } = useI18n();
  return (
    <View style={styles.langWrap}>
      {(['it', 'en'] as const).map((code) => {
        const active = locale === code;
        return (
          <Pressable
            key={code}
            onPress={() => setLocale(code)}
            accessibilityRole="button"
            hitSlop={6}
            style={[styles.langBtn, active ? styles.langBtnActive : null]}
          >
            <Text style={[styles.langText, active ? styles.langTextActive : null]}>{code.toUpperCase()}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

/** Shared layout for login/register: brand bar, dark hero with Pip, and a crisp form card. */
export function AuthShell({
  title,
  subtitle,
  children,
  footer,
}: {
  title: string;
  subtitle: string;
  children: React.ReactNode;
  footer?: React.ReactNode;
}) {
  const { t } = useI18n();
  const insets = useSafeAreaInsets();
  return (
    <Screen maxWidth={480} tone="clear" edges={['left', 'right']}>
      <KeyboardScrollView
        keyboardInputOffset={72}
        contentContainerStyle={[
          styles.scroll,
          { paddingTop: insets.top + 18, paddingBottom: insets.bottom + 28 },
        ]}
      >
        <View style={styles.topRow}>
          <View style={styles.brandRow}>
            <View style={styles.brandMark}>
              <Pip animation="idle" size={46} />
            </View>
            <View>
              <Text style={styles.brand}>{t('app.name')}</Text>
              <Text style={styles.tag}>{t('brand.tag')}</Text>
            </View>
          </View>
          <LangToggle />
        </View>

        <View style={styles.hero}>
          <View pointerEvents="none" style={styles.heroGlowA} />
          <View pointerEvents="none" style={styles.heroGlowB} />
          <View style={styles.heroPip}>
            <Pip animation="happy" size={136} />
          </View>
          <Text style={styles.eyebrow}>{t('home.eyebrow')}</Text>
          <Text style={styles.title}>{title}</Text>
          <Text style={styles.subtitle}>{subtitle}</Text>
          <View style={styles.badges}>
            <Badge label={t('auth.badge.chat')} />
            <Badge label={t('auth.badge.pigeon')} />
            <Badge label={t('auth.badge.free')} />
          </View>
        </View>

        <View style={styles.card}>{children}</View>
        {footer ? <View style={styles.footer}>{footer}</View> : null}
      </KeyboardScrollView>
    </Screen>
  );
}

function Badge({ label }: { label: string }) {
  return (
    <View style={styles.badge}>
      <Text style={styles.badgeText}>{label}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  scroll: { paddingHorizontal: 20, gap: 18 },
  topRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  brandRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  brandMark: {
    width: 48,
    height: 48,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.surface,
    ...shadow.sm,
  },
  brand: { fontFamily: fonts.displayBold, fontSize: 22, color: colors.textStrong, letterSpacing: -0.4 },
  tag: { fontFamily: fonts.mono, fontSize: 10, color: colors.muted, textTransform: 'uppercase', letterSpacing: 0.8 },
  langWrap: {
    flexDirection: 'row',
    backgroundColor: colors.surface,
    borderRadius: radius.full,
    padding: 3,
    gap: 2,
    ...shadow.sm,
  },
  langBtn: { paddingHorizontal: 11, paddingVertical: 7, borderRadius: radius.full, minHeight: 32, justifyContent: 'center' },
  langBtnActive: { backgroundColor: colors.ink },
  langText: { fontFamily: fonts.mono, fontSize: 11, color: colors.muted },
  langTextActive: { color: colors.white },
  hero: {
    backgroundColor: colors.ink,
    borderRadius: 32,
    paddingHorizontal: 22,
    paddingTop: 10,
    paddingBottom: 22,
    alignItems: 'center',
    gap: 6,
    overflow: 'hidden',
    ...shadow.md,
  },
  heroGlowA: {
    position: 'absolute',
    top: -90,
    right: -70,
    width: 220,
    height: 220,
    borderRadius: 110,
    backgroundColor: '#0E7490',
    opacity: 0.55,
  },
  heroGlowB: {
    position: 'absolute',
    bottom: -110,
    left: -70,
    width: 240,
    height: 240,
    borderRadius: 120,
    backgroundColor: '#F97355',
    opacity: 0.2,
  },
  heroPip: { marginTop: -4, marginBottom: -6 },
  eyebrow: {
    fontFamily: fonts.mono,
    fontSize: 10,
    color: 'rgba(255,255,255,0.62)',
    textTransform: 'uppercase',
    letterSpacing: 1.1,
  },
  title: {
    fontFamily: fonts.displayBold,
    fontSize: 28,
    color: colors.white,
    textAlign: 'center',
    letterSpacing: -0.6,
  },
  subtitle: {
    fontFamily: fonts.regular,
    fontSize: 14.5,
    color: 'rgba(255,255,255,0.76)',
    textAlign: 'center',
    lineHeight: 21,
    maxWidth: 340,
  },
  badges: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 6, marginTop: 8 },
  badge: {
    backgroundColor: 'rgba(255,255,255,0.12)',
    borderRadius: radius.full,
    paddingHorizontal: 11,
    paddingVertical: 5,
  },
  badgeText: { fontFamily: fonts.medium, fontSize: 11.5, color: 'rgba(255,255,255,0.92)' },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.xl,
    padding: 20,
    gap: 14,
    ...shadow.lg,
  },
  footer: { alignItems: 'center', gap: 10 },
});
