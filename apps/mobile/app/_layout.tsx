import React, { useCallback, useEffect } from 'react';
import { ActivityIndicator, Platform, StyleSheet, Text, View } from 'react-native';
import { Stack, useRouter, useSegments } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import {
  Inter_400Regular,
  Inter_500Medium,
  Inter_600SemiBold,
  Inter_700Bold,
  useFonts as useInterFonts,
} from '@expo-google-fonts/inter';
import {
  SpaceGrotesk_500Medium,
  SpaceGrotesk_600SemiBold,
  SpaceGrotesk_700Bold,
  useFonts as useGroteskFonts,
} from '@expo-google-fonts/space-grotesk';
import { SpaceMono_400Regular, SpaceMono_700Bold, useFonts as useMonoFonts } from '@expo-google-fonts/space-mono';
import { AuthProvider, useAuth } from '../src/auth';
import { I18nProvider } from '../src/i18n';
import { ToastProvider } from '../src/toast';
import { RealtimeProvider } from '../src/realtime';
import { GlobalNotifier } from '../src/notifications';
import { OtaUpdater } from '../src/updates';
import { colors, fonts } from '../src/theme';
import { Pip } from '../src/components/Pip';
import type { Locale } from '@pigeon/shared';

function I18nBridge({ children }: { children: React.ReactNode }) {
  const { session, updateUser } = useAuth();
  const onLocaleChange = useCallback(
    (locale: Locale) => {
      if (session) updateUser({ locale }).catch(() => undefined);
    },
    [session, updateUser],
  );
  return (
    <I18nProvider userLocale={session?.user.locale} onUserLocaleChange={onLocaleChange}>
      {children}
    </I18nProvider>
  );
}

function BootSplash() {
  return (
    <View style={styles.splash}>
      <Pip animation="idle" size={150} />
      <Text style={styles.splashTitle}>Pigeon</Text>
      <ActivityIndicator color={colors.primary} />
    </View>
  );
}

function RootNavigator({ fontsReady }: { fontsReady: boolean }) {
  const { session, booting } = useAuth();
  const segments = useSegments();
  const router = useRouter();

  useEffect(() => {
    if (booting) return;
    const inApp = segments[0] === '(app)';
    const inRecoveryKit = segments[0] === 'recovery-kit';
    const inLegal = segments[0] === 'legal';
    if (!session && inApp) router.replace('/login' as never);
    else if (session && !inApp && !inRecoveryKit && !inLegal) router.replace('/home' as never);
  }, [session, booting, segments, router]);

  if (booting || !fontsReady) return <BootSplash />;

  return (
    <RealtimeProvider>
      <GlobalNotifier />
      <OtaUpdater />
      <StatusBar style="dark" />
      <Stack
        screenOptions={{
          headerShown: false,
          contentStyle: { backgroundColor: colors.bg },
          animation: Platform.OS === 'web' ? 'none' : 'slide_from_right',
        }}
      />
    </RealtimeProvider>
  );
}

export default function RootLayout() {
  const [interLoaded] = useInterFonts({
    Inter_400Regular,
    Inter_500Medium,
    Inter_600SemiBold,
    Inter_700Bold,
  });
  const [groteskLoaded] = useGroteskFonts({
    SpaceGrotesk_500Medium,
    SpaceGrotesk_600SemiBold,
    SpaceGrotesk_700Bold,
  });
  const [monoLoaded] = useMonoFonts({ SpaceMono_400Regular, SpaceMono_700Bold });
  const fontsReady = interLoaded && groteskLoaded && monoLoaded;

  return (
    <SafeAreaProvider>
      <AuthProvider>
        <I18nBridge>
          <ToastProvider>
            <RootNavigator fontsReady={fontsReady} />
          </ToastProvider>
        </I18nBridge>
      </AuthProvider>
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  splash: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.bg,
    gap: 10,
  },
  splashTitle: { fontFamily: fonts.displayBold, fontSize: 26, color: colors.textStrong },
});
