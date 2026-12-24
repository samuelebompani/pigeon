import React, { createContext, useContext } from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { SafeAreaView, type Edge } from 'react-native-safe-area-context';
import { useTheme } from '../theme';
import { useWide } from './hooks';

/** True inside the right pane of the two-pane layout, where a screen fills its pane. */
export const PaneContext = createContext(false);

/** Soft sky, violet and icon-pink shapes behind the content. */
export function SkyBackdrop() {
  const { colors } = useTheme();
  return (
    <View pointerEvents="none" style={[StyleSheet.absoluteFill, { overflow: 'hidden' }]}>
      <View style={[styles.blob, { top: -170, left: -150, width: 540, height: 540, backgroundColor: colors.decorSky, opacity: 0.95 }]} />
      <View style={[styles.blob, { bottom: -210, right: -180, width: 580, height: 580, backgroundColor: colors.decorViolet, opacity: 0.95 }]} />
      <View style={[styles.blob, { top: '36%', right: -130, width: 320, height: 320, backgroundColor: colors.decorPink, opacity: 0.85 }]} />
    </View>
  );
}

export type ScreenProps = {
  children: React.ReactNode;
  style?: StyleProp<ViewStyle>;
  /** Infinity: as wide as the window, for pages that centre their content themselves. */
  maxWidth?: number;
  edges?: Edge[];
  /** `surface`: a plain sheet. `clear`: content directly on the sky. */
  tone?: 'surface' | 'clear';
  /** Rounded frame on wide web windows. */
  floating?: boolean;
};

/** Root of every screen: background, safe areas, and a centred column on wide windows. */
export function Screen({
  children, style, maxWidth = 720, edges = ['top', 'left', 'right'], tone = 'surface', floating = true,
}: ScreenProps) {
  const { colors, shadow } = useTheme();
  const wide = useWide();
  const inPane = useContext(PaneContext);
  const framed = floating && wide && !inPane && tone === 'surface';
  return (
    <View style={[styles.root, { backgroundColor: tone === 'surface' && !framed ? colors.surface : colors.bg }]}>
      {tone === 'clear' || framed ? <SkyBackdrop /> : null}
      <SafeAreaView edges={edges} style={[{ flex: 1 }, framed ? { paddingVertical: 18 } : null]}>
        <View
          style={[
            styles.shell,
            { maxWidth: (inPane && tone === 'surface') || maxWidth === Infinity ? undefined : maxWidth, backgroundColor: tone === 'surface' ? colors.surface : 'transparent' },
            framed ? [styles.frame, { borderColor: colors.border }, shadow.lg] : null,
            style,
          ]}
        >
          {children}
        </View>
      </SafeAreaView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, overflow: 'hidden' },
  blob: { position: 'absolute', borderRadius: 999 },
  shell: { flex: 1, width: '100%', alignSelf: 'center' },
  frame: { borderRadius: 30, overflow: 'hidden', borderWidth: 1 },
});
