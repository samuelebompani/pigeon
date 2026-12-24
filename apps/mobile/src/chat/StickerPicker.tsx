import React from 'react';
import { ScrollView, View } from 'react-native';
import { MESSAGE_STICKERS } from '@pigeon/shared';
import { PipPoster } from '../components/PipPoster';
import { useI18n } from '../i18n';
import { Press, Txt } from '../ui';
import { useRoom } from './room';

/** The chat's own pigeon in every pose. One tap sends it. */
export const StickerPicker = React.memo(function StickerPicker({ onPick, height = 300 }: { onPick: (sticker: string) => void; height?: number }) {
  const { t } = useI18n();
  const { pigeonStyle, pigeonStage } = useRoom();
  return (
    <ScrollView style={{ height }} contentContainerStyle={{ paddingHorizontal: 6, paddingBottom: 10 }} keyboardShouldPersistTaps="always">
      <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
        {MESSAGE_STICKERS.map((sticker) => (
          <Press
            key={sticker} onPress={() => onPick(sticker)} effect="highlight" feedback="tap" testID={`sticker-${sticker}`}
            accessibilityLabel={`${t('chat.sendSticker')}: ${t(`sticker.${sticker}`)}`}
            style={{ width: '25%', alignItems: 'center', paddingVertical: 6, borderRadius: 16 }}
          >
            <PipPoster pose={sticker} size={76} style={pigeonStyle} stage={pigeonStage} />
            <Txt variant="caption" numberOfLines={1}>{t(`sticker.${sticker}`)}</Txt>
          </Press>
        ))}
      </View>
    </ScrollView>
  );
});
