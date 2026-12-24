import React from 'react';
import { StyleSheet, View } from 'react-native';
import { usePathname } from 'expo-router';
import { useTheme } from '../theme';
import { useWide } from './hooks';
import { getListPane } from './list-pane';
import { PaneContext } from './Screen';
import { NavRail } from './TabsShell';

/** Whether the chat list is shown next to the content right now. The home route then shows a placeholder. */
export function useTwoPane(): boolean {
  return useWide() && getListPane() !== null;
}

/** Rail and chat list on the left, the current screen on the right. One column on phones and small windows. */
export function TwoPane({ children }: { children: React.ReactNode }) {
  const wide = useWide();
  const List = getListPane();
  const { colors } = useTheme();
  const path = usePathname();
  const selected = /^\/(?:chat|nest)\/(\d+)/.exec(path);
  const split = wide && List !== null;
  // The content keeps its place in the tree, so resizing the window does not reset the open chat.
  return (
    <View style={styles.row}>
      {wide ? <NavRail key="rail" /> : null}
      {split ? (
        <View key="list" style={[styles.list, { backgroundColor: colors.surface, borderRightColor: colors.border }]}>
          <List selectedChatId={selected ? Number(selected[1]) : null} />
        </View>
      ) : null}
      <View key="content" style={styles.content}>
        <PaneContext.Provider value={split}>{children}</PaneContext.Provider>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flex: 1, flexDirection: 'row' },
  list: { width: 360, borderRightWidth: StyleSheet.hairlineWidth },
  content: { flex: 1, minWidth: 0 },
});
