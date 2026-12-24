import React, { useState } from 'react';
import { Linking, View } from 'react-native';
import { Image } from 'expo-image';
import type { LinkPreview } from '@pigeon/shared';
import { useTheme } from '../theme';
import { Press, Txt } from '../ui';
import { safeUrl } from './text';

export function LinkCard({ preview, mine }: { preview: LinkPreview; mine: boolean }) {
  const { colors } = useTheme();
  const [broken, setBroken] = useState(false);
  const url = safeUrl(preview.url);
  if (!url || !(preview.title || preview.description || preview.image)) return null;
  const host = /^https?:\/\/(?:www\.)?([^/:?#]+)/i.exec(url)?.[1] ?? url;
  const image = preview.image && /^https:\/\//i.test(preview.image) && !broken ? preview.image : null;
  return (
    <Press
      onPress={() => void Linking.openURL(url).catch(() => undefined)}
      accessibilityRole="link"
      accessibilityLabel={preview.title ?? host}
      style={{
        borderRadius: 13, overflow: 'hidden', marginTop: 6, width: 270, maxWidth: '100%',
        backgroundColor: mine ? 'rgba(255,255,255,0.15)' : colors.surface3,
      }}
    >
      {image ? <Image source={{ uri: image }} style={{ width: '100%', height: 132 }} contentFit="cover" onError={() => setBroken(true)} /> : null}
      <View style={{ padding: 10, gap: 2 }}>
        <Txt variant="caption" numberOfLines={1} style={{ color: mine ? colors.onBubbleMineMuted : colors.muted }}>{preview.siteName || host}</Txt>
        {preview.title ? <Txt variant="label" numberOfLines={2} style={{ color: mine ? colors.onBubbleMine : colors.onBubbleTheirs }}>{preview.title}</Txt> : null}
        {preview.description ? <Txt variant="small" numberOfLines={2} style={{ color: mine ? colors.onBubbleMineMuted : colors.muted }}>{preview.description}</Txt> : null}
      </View>
    </Press>
  );
}
