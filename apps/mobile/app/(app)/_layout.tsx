import React from 'react';
import { Platform } from 'react-native';
import { Stack } from 'expo-router';
import { colors } from '../../src/theme';

export default function AppLayout() {
  return (
    <Stack
      screenOptions={{
        headerShown: false,
        contentStyle: { backgroundColor: colors.bg },
        animation: Platform.OS === 'web' ? 'none' : 'slide_from_right',
      }}
    />
  );
}
