import React from 'react';
import { StyleSheet, View } from 'react-native';
import { Tabs, usePathname, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useHome } from '../data/hooks';
import { useI18n } from '../i18n';
import { unlessUnsaved } from '../navigation';
import { useTheme } from '../theme';
import { Badge } from './controls';
import type { IconName } from './Button';
import { useKeyboardVisible, useWide } from './hooks';
import { Press } from './Press';
import { Txt } from './Txt';

export type TabItem = { name: string; label: string; icon: IconName; activeIcon: IconName; badge?: number };

/** The tabs of the app, in one place for the bottom bar and the side rail. */
export function useTabItems(): TabItem[] {
  const { t } = useI18n();
  const { totalUnread, incoming } = useHome();
  return [
    { name: 'home', label: t('tabs.chats'), icon: 'chatbubbles-outline', activeIcon: 'chatbubbles', badge: totalUnread + incoming.length },
    { name: 'profile', label: t('tabs.profile'), icon: 'person-circle-outline', activeIcon: 'person-circle' },
  ];
}

function TabButton({ item, active, onPress, vertical }: { item: TabItem; active: boolean; onPress: () => void; vertical?: boolean }) {
  const { colors } = useTheme();
  const { t } = useI18n();
  return (
    <Press
      accessibilityRole="tab"
      accessibilityState={{ selected: active }}
      aria-selected={active}
      accessibilityLabel={item.badge ? `${item.label}, ${t('common.unread', { count: item.badge })}` : item.label}
      feedback="select"
      onPress={onPress}
      style={vertical ? styles.railItem : styles.tab}
    >
      <View style={[styles.pill, active ? { backgroundColor: colors.pink } : null]}>
        <Ionicons name={active ? item.activeIcon : item.icon} size={23} color={active ? colors.onPink : colors.muted} />
        {item.badge ? <View style={styles.badge}><Badge count={item.badge} /></View> : null}
      </View>
      <Txt variant="caption" color={active ? 'textStrong' : 'muted'} numberOfLines={1}>{item.label}</Txt>
    </Press>
  );
}

/** `(tabs)/_layout.tsx` is just this. The bar hides on wide windows (the rail replaces it) and with the keyboard up. */
export function TabsShell() {
  const items = useTabItems();
  const wide = useWide();
  const keyboard = useKeyboardVisible();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <Tabs
      screenOptions={{ headerShown: false, sceneStyle: { backgroundColor: colors.bg } }}
      tabBar={({ state, emitter, navigateToTab }) =>
        wide || keyboard ? null : (
          <View
            accessibilityRole="tablist"
            style={[styles.bar, { backgroundColor: colors.surface, borderTopColor: colors.border, paddingBottom: Math.max(insets.bottom, 8) }]}
          >
            {items.map((item) => {
              const index = state.routes.findIndex((route) => route.name === item.name);
              if (index < 0) return null;
              return (
                <TabButton
                  key={item.name}
                  item={item}
                  active={state.index === index}
                  onPress={() => {
                    const event = emitter.emit({ type: 'tabPress', target: state.routes[index].key, canPreventDefault: true });
                    if (state.index !== index && !event.defaultPrevented) navigateToTab(state.routes[index].key);
                  }}
                />
              );
            })}
          </View>
        )}
    >
      {items.map((item) => <Tabs.Screen key={item.name} name={item.name} options={{ title: item.label }} />)}
    </Tabs>
  );
}

/** Side navigation of the wide layout. */
export function NavRail() {
  const items = useTabItems();
  const { t } = useI18n();
  const { colors } = useTheme();
  const router = useRouter();
  const path = usePathname();
  return (
    <View
      accessibilityRole="tablist"
      accessibilityLabel={t('shell.navigation')}
      style={[styles.rail, { backgroundColor: colors.surface2, borderRightColor: colors.border }]}
    >
      {items.map((item) => (
        <TabButton
          key={item.name}
          vertical
          item={item}
          active={(item.name === 'profile') === /^\/(profile|settings|admin)/.test(path)}
          onPress={() => unlessUnsaved(() => router.dismissTo(`/${item.name}` as never))}
        />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  bar: { flexDirection: 'row', borderTopWidth: StyleSheet.hairlineWidth, paddingTop: 8 },
  tab: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 3, minHeight: 52 },
  rail: { width: 84, paddingTop: 20, gap: 10, borderRightWidth: StyleSheet.hairlineWidth },
  railItem: { alignItems: 'center', justifyContent: 'center', gap: 4, minHeight: 60 },
  pill: { width: 58, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  badge: { position: 'absolute', top: -5, left: 32 },
});
