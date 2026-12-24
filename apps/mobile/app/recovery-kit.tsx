import React from 'react';
import { View } from 'react-native';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useAuth } from '../src/auth';
import { PipPoster } from '../src/components/PipPoster';
import { RecoveryCodeList } from '../src/components/RecoveryCodeList';
import { useI18n } from '../src/i18n';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { BottomInset, Button, KeyboardScrollView, makeStyles, Screen, Txt, useTheme } from '../src/ui';

export default function RecoveryKitScreen() {
  const { top } = useSafeAreaInsets();
  const router = useRouter();
  const { pendingRecoveryCodes, clearPendingRecoveryCodes } = useAuth();
  const { t } = useI18n();
  const { colors } = useTheme();
  const styles = useStyles();
  const codes = pendingRecoveryCodes ?? [];
  const some = codes.length > 0;
  return (
    <Screen maxWidth={Infinity} tone="clear">
      <KeyboardScrollView offset={top} contentContainerStyle={{ width: '100%', maxWidth: 480, alignSelf: 'center', padding: 20, gap: 14 }}>
        <View style={{ alignItems: 'center', gap: 4 }}>
          <PipPoster pose={some ? 'happy' : 'read'} size={104} />
          <Txt variant="hero" center>{t(some ? 'auth.recoveryKit.title' : 'auth.recoveryKit.missingTitle')}</Txt>
          <Txt color="muted" center>{t(some ? 'auth.recoveryKit.subtitle' : 'auth.recoveryKit.missingBody')}</Txt>
        </View>
        <View style={styles.card}>
          {some ? (
            <>
              <Txt variant="small" color="text">{t('auth.recoveryKit.body')}</Txt>
              <RecoveryCodeList codes={codes} />
              <View style={styles.warning}>
                <Ionicons name="warning-outline" size={18} color={colors.beakDeep} />
                <Txt variant="small" color="beakDeep" style={{ flex: 1 }}>{t('auth.recoveryKit.warning')}</Txt>
              </View>
              <Button
                title={t('auth.recoveryKit.confirm')} size="lg" fullWidth
                onPress={() => {
                  clearPendingRecoveryCodes();
                  router.replace('/home' as never);
                }}
              />
            </>
          ) : (
            <>
              <Button title={t('auth.recoveryKit.goHome')} size="lg" fullWidth onPress={() => router.replace('/home' as never)} />
              <Button title={t('auth.recoveryKit.goProfile')} variant="secondary" fullWidth onPress={() => router.replace('/settings/security' as never, { withAnchor: true })} />
            </>
          )}
        </View>
        <BottomInset min={12} />
      </KeyboardScrollView>
    </Screen>
  );
}

const useStyles = makeStyles(({ colors, radius, shadow }) => ({
  card: { backgroundColor: colors.surface, borderRadius: radius.xl, padding: 18, gap: 14, ...shadow.lg },
  warning: { flexDirection: 'row', gap: 8, padding: 12, borderRadius: radius.md, backgroundColor: colors.beakSoft },
}));
