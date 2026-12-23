import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { Screen } from '../src/components/Screen';
import { KeyboardScrollView } from '../src/components/KeyboardScrollView';
import { RecoveryCodeList } from '../src/components/RecoveryCodeList';
import { Button } from '../src/components/Button';
import { useAuth } from '../src/auth';
import { useI18n } from '../src/i18n';
import { colors, fonts, radius, shadow } from '../src/theme';

export default function RecoveryKitScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { pendingRecoveryCodes, clearPendingRecoveryCodes } = useAuth();
  const { t } = useI18n();
  const codes = pendingRecoveryCodes ?? [];
  const hasCodes = codes.length > 0;

  return (
    <Screen maxWidth={480} tone="clear" edges={['left', 'right']}>
      <KeyboardScrollView
        keyboardInputOffset={48}
        contentContainerStyle={[
          styles.scroll,
          { paddingTop: insets.top + 20, paddingBottom: insets.bottom + 24 },
        ]}
      >
        <View style={styles.hero}>
          <View style={styles.iconCircle}>
            <Ionicons name="key-outline" size={30} color={colors.primaryDeep} />
          </View>
          <Text style={styles.title}>
            {hasCodes ? t('auth.recoveryKit.title') : t('auth.recoveryKit.missingTitle')}
          </Text>
          <Text style={styles.subtitle}>
            {hasCodes ? t('auth.recoveryKit.subtitle') : t('auth.recoveryKit.missingBody')}
          </Text>
        </View>

        <View style={styles.card}>
          {hasCodes ? (
            <>
              <Text style={styles.body}>{t('auth.recoveryKit.body')}</Text>
              <RecoveryCodeList codes={codes} />
              <View style={styles.warningBox}>
                <Ionicons name="warning-outline" size={17} color={colors.red} />
                <Text style={styles.warningText}>{t('auth.recoveryKit.warning')}</Text>
              </View>
              <Button
                title={t('auth.recoveryKit.confirm')}
                size="lg"
                fullWidth
                onPress={() => {
                  clearPendingRecoveryCodes();
                  router.replace('/home' as never);
                }}
              />
            </>
          ) : (
            <>
              <Button
                title={t('auth.recoveryKit.goProfile')}
                size="lg"
                fullWidth
                onPress={() => router.replace('/profile' as never)}
              />
              <Button
                title={t('auth.recoveryKit.goHome')}
                variant="secondary"
                fullWidth
                onPress={() => router.replace('/home' as never)}
              />
            </>
          )}
        </View>
      </KeyboardScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  scroll: { paddingHorizontal: 22, gap: 18 },
  hero: { alignItems: 'center', gap: 8 },
  iconCircle: {
    width: 72,
    height: 72,
    borderRadius: 36,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.primarySoft,
    borderWidth: 1,
    borderColor: '#d3e0ea',
  },
  title: {
    fontFamily: fonts.display,
    fontSize: 26,
    color: colors.textStrong,
    textAlign: 'center',
    letterSpacing: -0.4,
  },
  subtitle: {
    fontFamily: fonts.regular,
    fontSize: 14.5,
    color: colors.muted,
    textAlign: 'center',
    lineHeight: 21,
    maxWidth: 360,
  },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.xl,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 18,
    gap: 14,
    ...shadow.sm,
  },
  body: { fontFamily: fonts.regular, fontSize: 13.5, color: colors.text, lineHeight: 20 },
  warningBox: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    padding: 11,
    borderRadius: radius.md,
    backgroundColor: colors.redSoft,
    borderWidth: 1,
    borderColor: `${colors.red}33`,
  },
  warningText: { flex: 1, fontFamily: fonts.medium, fontSize: 12.5, color: colors.red, lineHeight: 18 },
});
