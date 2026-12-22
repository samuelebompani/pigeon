import React from 'react';
import { Platform, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { SafeAreaView, type Edge } from 'react-native-safe-area-context';
import { colors, shadow } from '../theme';

/**
 * App shell: full-bleed background on mobile, a centred 680px "device" column
 * on the web with soft decorative blobs behind it.
 */
export function Screen({
  children,
  style,
  maxWidth = 680,
  edges = ['top', 'left', 'right'],
  tone = 'surface',
}: {
  children: React.ReactNode;
  style?: StyleProp<ViewStyle>;
  maxWidth?: number;
  edges?: Edge[];
  tone?: 'surface' | 'clear';
}) {
  return (
    <View style={styles.root}>
      <View pointerEvents="none" style={styles.decorTop} />
      <View pointerEvents="none" style={styles.decorBottom} />
      <SafeAreaView edges={edges} style={styles.safe}>
        <View
          style={[
            styles.shell,
            {
              maxWidth,
              backgroundColor: tone === 'surface' ? colors.surface : 'transparent',
              borderColor: colors.border,
            },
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
  decorTop: {
    position: 'absolute',
    top: -140,
    left: -120,
    width: 420,
    height: 420,
    borderRadius: 210,
    backgroundColor: '#d6ebf0',
    opacity: 0.8,
  },
  decorBottom: {
    position: 'absolute',
    bottom: -160,
    right: -140,
    width: 460,
    height: 460,
    borderRadius: 230,
    backgroundColor: '#e7dff6',
    opacity: 0.7,
  },
  shell: {
    flex: 1,
    width: '100%',
    alignSelf: 'center',
    ...(Platform.OS === 'web'
      ? ({ borderLeftWidth: 1, borderRightWidth: 1, ...shadow.md } as object)
      : null),
  },
});
