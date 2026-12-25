import React, { useCallback, useEffect, useState, useRef } from 'react';
import { ActivityIndicator, Image, Platform, StyleSheet, View } from 'react-native';
import { Stack, usePathname, useRootNavigationState, useRouter, useSegments } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useFonts } from 'expo-font';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { Inter_400Regular } from '@expo-google-fonts/inter/400Regular';
import { Inter_500Medium } from '@expo-google-fonts/inter/500Medium';
import { Inter_600SemiBold } from '@expo-google-fonts/inter/600SemiBold';
import { Inter_700Bold } from '@expo-google-fonts/inter/700Bold';
import { SpaceGrotesk_600SemiBold } from '@expo-google-fonts/space-grotesk/600SemiBold';
import { SpaceGrotesk_700Bold } from '@expo-google-fonts/space-grotesk/700Bold';
import { SpaceMono_400Regular } from '@expo-google-fonts/space-mono/400Regular';
import type { Locale } from '@pigeon/shared';
import { AuthProvider, useAuth } from '../src/auth';
import { DataBridge } from '../src/data/DataBridge';
import { sync } from '../src/data/client';
import { I18nProvider } from '../src/i18n';
import { isInvited, rememberPath, setCurrentPath, takePendingPath } from '../src/navigation';
import { GlobalNotifier } from '../src/notifications';
import { ThemeProvider, useTheme } from '../src/theme';
import { ToastProvider } from '../src/toast';
import { DialogProvider, RootErrorBoundary, Txt } from '../src/ui';
import { watchKeyboardBack } from '../src/ui/hardware-back';
import { OtaUpdater } from '../src/updates';

/** Longest wait for fonts. A font that fails must never keep the app closed: the system font will do. */
const FONT_PATIENCE_MS = 3000;

function I18nBridge({ children }: { children: React.ReactNode }) {
  const { session, updateUser } = useAuth();
  const signedIn = session !== null;
  const onLocaleChange = useCallback(
    (locale: Locale) => {
      if (signedIn) updateUser({ locale }).catch(() => undefined);
    },
    [signedIn, updateUser],
  );
  return (
    <I18nProvider userLocale={session?.user.locale} onUserLocaleChange={onLocaleChange}>
      {children}
    </I18nProvider>
  );
}

/** Covers the navigator while starting. No animation here: this is the moment with the least memory to spare. */
function BootSplash() {
  const { colors } = useTheme();
  return (
    <View style={[StyleSheet.absoluteFill, styles.splash, { backgroundColor: colors.bg }]}>
      <Image source={require('../assets/icon.png')} style={styles.splashIcon} />
      <Txt variant="hero">Pigeon</Txt>
      <ActivityIndicator color={colors.primary} />
    </View>
  );
}

const forgetPages = () => sync.forgetPages();

const PUBLIC = new Set(['login', 'register', 'recover', 'legal']);

function RootNavigator({ fontsReady }: { fontsReady: boolean }) {
  const { session, booting, pendingRecoveryCodes } = useAuth();
  const { colors, scheme } = useTheme();
  const router = useRouter();
  const path = usePathname();
  const first = useSegments()[0] as string | undefined;
  setCurrentPath(path, useRootNavigationState());
  const signedIn = session !== null;
  const hasCodes = Boolean(pendingRecoveryCodes?.length);

  const wasSignedIn = useRef(false);
  useEffect(() => {
    if (signedIn) wasSignedIn.current = true;
    // "/" redirects by itself (app/index.tsx).
    if (booting || first === undefined) return;
    if (!signedIn) {
      if (PUBLIC.has(first)) return;
      // Opened from an invite or a notification: go there after signing in.
      rememberPath(path, !wasSignedIn.current);
      wasSignedIn.current = false;
      if (router.canDismiss()) router.dismissAll();
      // Somebody with an invite is probably new; the sign-up page links to the login.
      router.replace((isInvited() ? '/register' : '/login') as never);
      return;
    }
    if (first === 'login' || first === 'register' || first === 'recover') {
      // Recover was opened over the login page: nothing of the two may stay behind the chats.
      if (router.canDismiss()) router.dismissAll();
      router.replace((hasCodes ? '/recovery-kit' : '/home') as never);
      return;
    }
    if (first === '(app)') {
      const waiting = takePendingPath();
      if (waiting && waiting !== path) router.push(waiting as never);
    }
  }, [booting, signedIn, hasCodes, first, path, router]);

  // The navigator is always mounted, so links and notifications that arrive during start are not lost.
  return (
    <>
      <StatusBar style={scheme === 'dark' ? 'light' : 'dark'} />
      <Stack
        screenOptions={{
          headerShown: false,
          contentStyle: { backgroundColor: colors.bg },
          animation: Platform.OS === 'web' ? 'none' : 'fade',
        }}
      />
      {booting || !fontsReady ? <BootSplash /> : null}
      {signedIn ? <GlobalNotifier /> : null}
      <OtaUpdater />
    </>
  );
}

export default function RootLayout() {
  const [loaded, fontError] = useFonts({
    Inter_400Regular, Inter_500Medium, Inter_600SemiBold, Inter_700Bold,
    SpaceGrotesk_600SemiBold, SpaceGrotesk_700Bold, SpaceMono_400Regular,
  });
  const [waited, setWaited] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setWaited(true), FONT_PATIENCE_MS);
    return () => clearTimeout(timer);
  }, []);
  useEffect(watchKeyboardBack, []);

  return (
    <SafeAreaProvider>
      <ThemeProvider>
        <AuthProvider>
          <I18nBridge>
            <RootErrorBoundary onStuck={forgetPages}>
              <DataBridge />
              <ToastProvider>
                <DialogProvider>
                  <RootNavigator fontsReady={loaded || Boolean(fontError) || waited} />
                </DialogProvider>
              </ToastProvider>
            </RootErrorBoundary>
          </I18nBridge>
        </AuthProvider>
      </ThemeProvider>
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  splash: { alignItems: 'center', justifyContent: 'center', gap: 12 },
  splashIcon: { width: 104, height: 104, borderRadius: 26 },
});
