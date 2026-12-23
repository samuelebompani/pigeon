import React from 'react';
import { Platform, StyleSheet, useWindowDimensions, View, type StyleProp, type ViewStyle } from 'react-native';
import { SafeAreaView, type Edge } from 'react-native-safe-area-context';
import { colors, shadow } from '../theme';

/**
 * App shell: full-bleed background on mobile, a floating rounded "device"
 * column on wide web screens with soft decorative blobs behind it.
 */
export function Screen({
  children,
  style,
  maxWidth = 720,
  edges = ['top', 'left', 'right'],
  tone = 'surface',
  floating: allowFloating = true,
}: {
  children: React.ReactNode;
  style?: StyleProp<ViewStyle>;
  maxWidth?: number;
  edges?: Edge[];
  tone?: 'surface' | 'clear';
  /** Rounded floating frame on wide web screens (disabled for tabbed screens). */
  floating?: boolean;
}) {
  const { width } = useWindowDimensions();
  const floating = allowFloating && Platform.OS === 'web' && width >= 900 && tone === 'surface';
  return (
    <View style={styles.root}>
      <View pointerEvents="none" style={styles.decorOne} />
      <View pointerEvents="none" style={styles.decorTwo} />
      <View pointerEvents="none" style={styles.decorThree} />
      <SafeAreaView edges={edges} style={[styles.safe, floating ? styles.safeFloating : null]}>
        <View
          style={[
            styles.shell,
            {
              maxWidth,
              backgroundColor: tone === 'surface' ? colors.surface : 'transparent',
            },
            floating ? styles.shellFloating : null,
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
  root: { flex: 1, backgroundColor: colors.bg, overflow: 'hidden' },
  safe: { flex: 1 },
  safeFloating: { paddingVertical: 18 },
  decorOne: {
    position: 'absolute',
    top: -170,
    left: -150,
    width: 540,
    height: 540,
    borderRadius: 270,
    backgroundColor: '#C7EAF5',
    opacity: 0.78,
  },
  decorTwo: {
    position: 'absolute',
    bottom: -210,
    right: -180,
    width: 580,
    height: 580,
    borderRadius: 290,
    backgroundColor: '#E4DCFF',
    opacity: 0.7,
  },
  decorThree: {
    position: 'absolute',
    top: '36%',
    right: -130,
    width: 320,
    height: 320,
    borderRadius: 160,
    backgroundColor: '#FFE2D6',
    opacity: 0.55,
  },
  shell: {
    flex: 1,
    width: '100%',
    alignSelf: 'center',
  },
  shellFloating: {
    borderRadius: 34,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.85)',
    ...shadow.lg,
  },
});
