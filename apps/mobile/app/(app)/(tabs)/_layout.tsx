import React from 'react';
import { Platform, StyleSheet, View } from 'react-native';
import { Tabs } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors, fonts, shadow } from '../../../src/theme';
import { useI18n } from '../../../src/i18n';

export default function TabsLayout() {
  const { t } = useI18n();
  // On the web/PWA the tab bar must leave room for the home indicator / gesture bar.
  const insets = useSafeAreaInsets();
  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: colors.primaryDeep,
        tabBarInactiveTintColor: colors.faint,
        tabBarStyle: {
          backgroundColor: colors.surface,
          borderTopWidth: 0,
          maxWidth: 720,
          width: '100%',
          alignSelf: 'center',
          paddingTop: 8,
          height: 68 + insets.bottom,
          paddingBottom: Math.max(insets.bottom, 10),
          ...shadow.md,
        },
        tabBarLabelStyle: { fontFamily: fonts.semibold, fontSize: 11.5, letterSpacing: 0.2 },
        sceneStyle: { backgroundColor: colors.bg },
      }}
    >
      <Tabs.Screen
        name="home"
        options={{
          title: t('tabs.chats'),
          tabBarIcon: ({ color, focused }) => (
            <View style={[styles.iconWrap, focused ? styles.iconWrapActive : null]}>
              <Ionicons name={focused ? 'chatbubbles' : 'chatbubbles-outline'} size={22} color={String(color)} />
            </View>
          ),
        }}
      />
      <Tabs.Screen
        name="profile"
        options={{
          title: t('tabs.profile'),
          tabBarIcon: ({ color, focused }) => (
            <View style={[styles.iconWrap, focused ? styles.iconWrapActive : null]}>
              <Ionicons name={focused ? 'person-circle' : 'person-circle-outline'} size={22} color={String(color)} />
            </View>
          ),
        }}
      />
    </Tabs>
  );
}

const styles = StyleSheet.create({
  iconWrap: {
    width: 46,
    height: 30,
    borderRadius: 15,
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconWrapActive: { backgroundColor: colors.primarySoft },
});
