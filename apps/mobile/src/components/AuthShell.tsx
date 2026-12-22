import React from 'react';
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors, fonts, radius, shadow } from '../theme';
import { useI18n } from '../i18n';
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

/** Shared layout for login/register: Pip hero + brand + form card. */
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
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <ScrollView
          contentContainerStyle={[
            styles.scroll,
            { paddingTop: insets.top + 16, paddingBottom: insets.bottom + 24 },
          ]}
          keyboardShouldPersistTaps="handled"
        >
          <View style={styles.topRow}>
            <View style={styles.brandRow}>
              <Pip animation="idle" size={64} />
              <View>
                <Text style={styles.brand}>{t('app.name')}</Text>
                <Text style={styles.tag}>{t('brand.tag')}</Text>
              </View>
            </View>
            <LangToggle />
          </View>

          <View style={styles.hero}>
            <Pip animation="happy" size={132} />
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
        </ScrollView>
      </KeyboardAvoidingView>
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
  flex: { flex: 1 },
  scroll: { paddingHorizontal: 22, gap: 18 },
  topRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  brandRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  brand: { fontFamily: fonts.displayBold, fontSize: 22, color: colors.textStrong, letterSpacing: -0.3 },
  tag: { fontFamily: fonts.mono, fontSize: 11, color: colors.muted },
  langWrap: {
    flexDirection: 'row',
    backgroundColor: colors.surface,
    borderRadius: radius.full,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 3,
    gap: 2,
  },
  langBtn: { paddingHorizontal: 12, paddingVertical: 8, borderRadius: radius.full, minHeight: 34, justifyContent: 'center' },
  langBtnActive: { backgroundColor: colors.primary },
  langText: { fontFamily: fonts.mono, fontSize: 12, color: colors.muted },
  langTextActive: { color: colors.white },
  hero: { alignItems: 'center', gap: 6 },
  title: { fontFamily: fonts.display, fontSize: 28, color: colors.textStrong, textAlign: 'center', letterSpacing: -0.4 },
  subtitle: { fontFamily: fonts.regular, fontSize: 15, color: colors.muted, textAlign: 'center', lineHeight: 22, maxWidth: 360 },
  badges: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 6, marginTop: 6 },
  badge: {
    backgroundColor: colors.primarySoft,
    borderRadius: radius.full,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  badgeText: { fontFamily: fonts.medium, fontSize: 12, color: colors.primaryDeep },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.xl,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 18,
    gap: 14,
    ...shadow.sm,
  },
  footer: { alignItems: 'center', gap: 10 },
});
