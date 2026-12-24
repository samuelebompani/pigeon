import React, { useState } from 'react';
import { ActivityIndicator, Platform, StyleSheet, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import type { LocalFile } from '../data';
import { useAction } from '../home/useAction';
import { useI18n } from '../i18n';
import { Menu, Press, useTheme } from '../ui';
import { pickPhoto } from './photo';

/** A picture with a camera on it. `onPick` uploads; null means "remove it". */
export function PhotoButton({ children, size, hasPhoto, label, onPick }: {
  children: React.ReactNode; size: number; hasPhoto: boolean; label: string; onPick: (file: LocalFile | null) => Promise<unknown>;
}) {
  const { t } = useI18n();
  const { colors } = useTheme();
  const { busy, run } = useAction();
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
  const pick = (from: 'library' | 'camera') => run('photo', async () => {
    const file = await pickPhoto(from);
    if (file) await onPick(file);
  });
  return (
    <>
      <Press
        accessibilityLabel={label} disabled={busy !== null} effect="scale"
        onPress={(event) => {
          // A browser opens its file dialog only from the tap itself, and has no camera choice to offer.
          if (Platform.OS === 'web' && !hasPhoto) void pick('library');
          else setMenu({ x: event.nativeEvent.pageX, y: event.nativeEvent.pageY });
        }}
        style={{ width: size, height: size }}
      >
        {children}
        <View style={[styles.camera, { backgroundColor: colors.primary, borderColor: colors.surface }]}>
          {busy ? <ActivityIndicator size="small" color={colors.onPrimary} /> : <Ionicons name="camera" size={16} color={colors.onPrimary} />}
        </View>
      </Press>
      <Menu
        visible={menu !== null} anchor={menu} onClose={() => setMenu(null)} title={label}
        items={[
          { label: t('settings.photo.library'), icon: 'images-outline', onPress: () => void pick('library') },
          Platform.OS !== 'web' && { label: t('settings.photo.camera'), icon: 'camera-outline', onPress: () => void pick('camera') },
          hasPhoto && { label: t('settings.photo.remove'), icon: 'trash-outline', danger: true, onPress: () => void run('photo', () => onPick(null)) },
        ]}
      />
    </>
  );
}

const styles = StyleSheet.create({
  camera: { position: 'absolute', right: -4, bottom: -4, width: 34, height: 34, borderRadius: 17, borderWidth: 3, alignItems: 'center', justifyContent: 'center' },
});
