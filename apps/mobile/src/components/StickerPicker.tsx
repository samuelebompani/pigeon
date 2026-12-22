import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { MESSAGE_STICKERS, type PigeonAnimation, type PigeonStyle } from '@pigeon/shared';
import { colors, fonts, radius } from '../theme';
import { useI18n } from '../i18n';
import { Button } from './Button';
import { Pip } from './Pip';

export function StickerPicker({
  style,
  onSend,
  sending,
}: {
  style: Partial<PigeonStyle> | null;
  onSend: (sticker: PigeonAnimation) => void;
  sending?: boolean;
}) {
  const { t } = useI18n();
  const [selected, setSelected] = useState<PigeonAnimation>('idle');
  return (
    <View style={styles.wrap}>
      <View style={styles.preview}>
        <Pip animation={selected} size={150} style={style} />
        <Text style={styles.previewLabel}>{t(`sticker.${selected}`)}</Text>
      </View>
      <View style={styles.grid}>
        {MESSAGE_STICKERS.map((sticker) => {
          const active = selected === sticker;
          return (
            <Pressable
              key={sticker}
              onPress={() => setSelected(sticker)}
              accessibilityRole="button"
              accessibilityState={{ selected: active }}
              style={[styles.chip, active ? styles.chipActive : null]}
            >
              <Text style={[styles.chipText, active ? styles.chipTextActive : null]}>{t(`sticker.${sticker}`)}</Text>
            </Pressable>
          );
        })}
      </View>
      <Button title={t('chat.sendSticker')} onPress={() => onSend(selected)} loading={sending} fullWidth />
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: 12 },
  preview: { alignItems: 'center', backgroundColor: colors.surface2, borderRadius: radius.lg, paddingVertical: 4 },
  previewLabel: { fontFamily: fonts.mono, fontSize: 12, color: colors.muted, marginTop: -8, marginBottom: 8 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  chip: {
    width: '31.5%',
    paddingVertical: 8,
    paddingHorizontal: 6,
    borderRadius: radius.full,
    backgroundColor: colors.surface2,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
  },
  chipActive: { backgroundColor: colors.primary, borderColor: colors.primary },
  chipText: { fontFamily: fonts.medium, fontSize: 12.5, color: colors.text, textAlign: 'center' },
  chipTextActive: { color: colors.white },
});
