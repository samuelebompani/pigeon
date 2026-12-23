import React from 'react';
import {
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors, fonts, radius, shadow } from '../theme';
import { useI18n } from '../i18n';

/** Bottom sheet (centred dialog on wide web screens) built on RN Modal. */
export function Sheet({
  visible,
  onClose,
  title,
  children,
  maxWidth = 560,
}: {
  visible: boolean;
  onClose: () => void;
  title?: string;
  children: React.ReactNode;
  maxWidth?: number;
}) {
  const insets = useSafeAreaInsets();
  const { t } = useI18n();
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose} statusBarTranslucent>
      <KeyboardAvoidingView
        style={styles.root}
        behavior={Platform.OS === 'web' ? undefined : 'padding'}
      >
        <Pressable
          style={styles.backdrop}
          onPress={onClose}
          accessibilityRole="button"
          accessibilityLabel={t('common.close')}
        />
        <View
          style={[
            styles.sheet,
            { maxWidth, paddingBottom: Math.max(insets.bottom, 16) + 4 },
          ]}
        >
          {title ? (
            <View style={styles.header}>
              <Text style={styles.title}>{title}</Text>
              <Pressable
                onPress={onClose}
                hitSlop={14}
                accessibilityRole="button"
                accessibilityLabel={t('common.close')}
                style={styles.closeBtn}
              >
                <Text style={styles.close}>✕</Text>
              </Pressable>
            </View>
          ) : null}
          <ScrollView
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={styles.content}
            showsVerticalScrollIndicator={false}
          >
            {children}
          </ScrollView>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, justifyContent: 'flex-end', alignItems: 'center' },
  backdrop: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: colors.overlay },
  sheet: {
    width: '100%',
    maxHeight: '88%',
    backgroundColor: colors.surface,
    borderTopLeftRadius: 30,
    borderTopRightRadius: 30,
    borderBottomLeftRadius: Platform.OS === 'web' ? 30 : 0,
    borderBottomRightRadius: Platform.OS === 'web' ? 30 : 0,
    borderWidth: 1,
    borderColor: colors.border,
    paddingTop: 14,
    paddingHorizontal: 20,
    ...shadow.lg,
    ...(Platform.OS === 'web' ? ({ marginBottom: 24 } as object) : null),
  },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: 8 },
  title: { fontFamily: fonts.displayBold, fontSize: 20, color: colors.textStrong, flex: 1, paddingRight: 12, letterSpacing: -0.3 },
  closeBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.surface2,
  },
  close: { fontSize: 15, color: colors.muted },
  content: { paddingBottom: 8, gap: 12 },
});
