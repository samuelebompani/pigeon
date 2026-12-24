import React, { useState } from 'react';
import { Animated, Modal, Pressable, StyleSheet, useWindowDimensions, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useI18n } from '../i18n';
import { useTheme } from '../theme';
import { useBackCloses } from './back';
import { closedKeyboard } from './hardware-back';
import type { IconName } from './Button';
import { useWide } from './hooks';
import { Press } from './Press';
import { Sheet, useModalMotion } from './Sheet';
import { Txt } from './Txt';

export type MenuItem = {
  label: string;
  icon?: IconName;
  onPress: () => void;
  danger?: boolean;
  disabled?: boolean;
  /** Second line, e.g. why it is disabled. */
  detail?: string;
  selected?: boolean;
};

export type MenuProps = {
  visible: boolean;
  onClose: () => void;
  items: Array<MenuItem | null | false>;
  title?: string;
  /** Above the items: a reaction bar, a message preview. */
  header?: React.ReactNode;
  /** Window position of the click (event.nativeEvent.pageX/pageY): on wide windows the menu opens there. */
  anchor?: { x: number; y: number } | null;
};

const WIDTH = 250;
const MAX_WIDTH = 340;

/** Context menu: a sheet on phones, a popover at the pointer on wide windows. */
export function Menu({ visible, onClose, items, title, header, anchor }: MenuProps) {
  const { colors, shadow, radius } = useTheme();
  const { t } = useI18n();
  const wide = useWide();
  const window = useWindowDimensions();
  const { mounted, progress } = useModalMotion(visible);
  const [width, setWidth] = useState(MAX_WIDTH);
  const popover = wide && Boolean(anchor);
  useBackCloses(visible && popover, onClose); // the sheet does it itself
  const shown = items.filter((item): item is MenuItem => Boolean(item));
  const rows = (
    <View accessibilityRole="menu">
      {header}
      {shown.map((item) => {
        const color = item.danger ? 'red' : 'textStrong';
        return (
          <Press
            key={item.label}
            effect="highlight"
            feedback="select"
            accessibilityRole="menuitem"
            accessibilityLabel={item.label}
            accessibilityState={{ disabled: Boolean(item.disabled), selected: item.selected }}
            disabled={item.disabled}
            onPress={() => {
              onClose();
              item.onPress();
            }}
            style={[styles.item, { borderRadius: radius.sm, opacity: item.disabled ? 0.45 : 1 }]}
          >
            {item.icon ? <Ionicons name={item.icon} size={20} color={colors[item.danger ? 'red' : 'muted']} /> : null}
            <View style={{ flex: 1 }}>
              <Txt color={color}>{item.label}</Txt>
              {item.detail ? <Txt variant="caption">{item.detail}</Txt> : null}
            </View>
            {item.selected ? <Ionicons name="checkmark" size={18} color={colors.primary} /> : null}
          </Press>
        );
      })}
    </View>
  );
  if (!wide || !anchor) return <Sheet visible={visible} onClose={onClose} title={title}>{rows}</Sheet>;
  if (!mounted) return null;
  const estimate = shown.length * 46 + (header ? 60 : 0) + 24;
  // A reaction bar makes it wider than its minimum, so its real width counts once known.
  const left = Math.max(12, Math.min(anchor.x, window.width - width - 12));
  const top = Math.max(12, Math.min(anchor.y, window.height - estimate - 12));
  return (
    <Modal visible transparent animationType="none" onRequestClose={() => { if (!closedKeyboard()) onClose(); }}>
      <Animated.View
        onLayout={(event) => setWidth(event.nativeEvent.layout.width)}
        style={[styles.popover, shadow.md, { left, top, opacity: progress, backgroundColor: colors.surface, borderColor: colors.border, borderRadius: radius.md }]}
      >
        {rows}
      </Animated.View>
      {/* After the menu: the keyboard starts from the first item. */}
      <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityLabel={t('common.close')} />
    </Modal>
  );
}

const styles = StyleSheet.create({
  item: { minHeight: 46, flexDirection: 'row', alignItems: 'center', gap: 14, paddingHorizontal: 12, paddingVertical: 6 },
  popover: { position: 'absolute', zIndex: 1, minWidth: WIDTH, maxWidth: MAX_WIDTH, borderWidth: 1, padding: 6 },
});
