import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { DeliveryGlyph } from '../art/icons';
import { useDelivery, type ChatMessage } from '../data';
import { formatTime } from '../format';
import { useI18n } from '../i18n';
import { fonts, useTheme } from '../theme';

type Look = 'mine' | 'theirs' | 'photo' | 'plain';

/** Letters the time line takes, for the gap the text leaves on its last line. */
export function metaLength(message: ChatMessage, mine: boolean, editedLabel: string): number {
  return 7 + (mine ? 7 : 0) + (message.editedAt ? editedLabel.length * 2 + 2 : 0) + (message.expiresAt ? 4 : 0) + (message.bookmarked ? 4 : 0);
}

/** Time, "edited", timer, saved mark and the feathers. */
export function Meta({ message, mine, look }: { message: ChatMessage; mine: boolean; look: Look }) {
  const { colors } = useTheme();
  const { t } = useI18n();
  const color = look === 'photo' ? '#FFFFFF' : look === 'mine' ? colors.onBubbleMineMuted : look === 'plain' ? colors.muted : colors.faint;
  return (
    <View style={[styles.row, look === 'photo' ? styles.photo : null]} pointerEvents="none">
      {message.bookmarked ? <Ionicons name="bookmark" size={10} color={color} accessibilityLabel={t('chat.savedMark')} /> : null}
      {message.expiresAt ? <Ionicons name="timer-outline" size={12} color={color} accessibilityLabel={t('chat.disappearingTitle')} /> : null}
      {message.editedAt ? <Text style={[styles.text, { color }]}>{t('chat.edited')}</Text> : null}
      <Text style={[styles.text, { color }]}>{formatTime(message.createdAt)}</Text>
      {mine ? <Feathers message={message} color={color} read={look === 'plain' ? colors.neckDeep : colors.pink} /> : null}
    </View>
  );
}

function Feathers({ message, color, read }: { message: ChatMessage; color: string; read: string }) {
  const { t } = useI18n();
  const state = useDelivery(message.chatId, message);
  return (
    <View accessible accessibilityRole="image" accessibilityLabel={t(`chat.delivery.${state}`)} testID={`delivery-${state}`}>
      <DeliveryGlyph state={state} size={12} color={color} readColor={read} failedColor="#D9415D" />
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  photo: { backgroundColor: 'rgba(8,20,32,0.55)', borderRadius: 10, paddingHorizontal: 7, paddingVertical: 3 },
  text: { fontFamily: fonts.medium, fontSize: 11, lineHeight: 14 },
});
