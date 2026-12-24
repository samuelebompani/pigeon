import React from 'react';
import { Platform, View } from 'react-native';
import { Stack } from 'expo-router';
import { useAuth } from '../../src/auth';
import '../../src/home/register';
import { TwoPane, useReducedMotion, useTheme } from '../../src/ui';

// A link straight to a chat gets the chat list underneath, so Android's back button has somewhere to go.
export const unstable_settings = { anchor: '(tabs)' };

export default function AppLayout() {
  const { session } = useAuth();
  const { colors } = useTheme();
  const reduced = useReducedMotion();
  // Signed out: the root layout is already moving to the login page. Private screens must not mount meanwhile.
  if (!session) return <View style={{ flex: 1, backgroundColor: colors.bg }} />;
  return (
    <TwoPane>
      <Stack
        screenOptions={{
          headerShown: false,
          contentStyle: { backgroundColor: colors.bg },
          animation: Platform.OS === 'web' || reduced ? 'none' : 'slide_from_right',
        }}
      />
    </TwoPane>
  );
}
