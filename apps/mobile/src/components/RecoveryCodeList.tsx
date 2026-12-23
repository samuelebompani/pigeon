import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import * as Clipboard from 'expo-clipboard';
import { Ionicons } from '@expo/vector-icons';
import { useI18n } from '../i18n';
import { useToast } from '../toast';
import { colors, fonts, radius } from '../theme';
import { Button } from './Button';

/** Displays a one-time set of recovery codes with tap-to-copy and copy-all. */
export function RecoveryCodeList({ codes }: { codes: string[] }) {
  const { t } = useI18n();
  const { showToast } = useToast();

  const copyOne = async (code: string) => {
    try {
      await Clipboard.setStringAsync(code);
      showToast(t('auth.recoveryKit.copiedOne'), { tone: 'success' });
    } catch {
      showToast(t('common.error'), { tone: 'error' });
    }
  };

  const copyAll = async () => {
    try {
      await Clipboard.setStringAsync(codes.join('\n'));
      showToast(t('auth.recoveryKit.copied'), { tone: 'success' });
    } catch {
      showToast(t('common.error'), { tone: 'error' });
    }
  };

  return (
    <View style={styles.wrap}>
      <View style={styles.grid}>
        {codes.map((code) => (
          <Pressable
            key={code}
            onPress={() => void copyOne(code)}
            accessibilityRole="button"
            accessibilityLabel={code}
            style={({ pressed }) => [styles.codeChip, pressed ? styles.codeChipPressed : null]}
          >
            <Text style={styles.codeText}>{code}</Text>
          </Pressable>
        ))}
      </View>
      <Button
        title={t('auth.recoveryKit.copyAll')}
        variant="secondary"
        size="md"
        onPress={() => void copyAll()}
        left={<Ionicons name="copy-outline" size={16} color={colors.textStrong} />}
        fullWidth
      />
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: 10 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  codeChip: {
    flexGrow: 1,
    flexBasis: '46%',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 11,
    paddingHorizontal: 8,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    backgroundColor: colors.surface2,
  },
  codeChipPressed: { backgroundColor: colors.primarySoft, borderColor: colors.primary },
  codeText: { fontFamily: fonts.mono, fontSize: 13.5, color: colors.textStrong, letterSpacing: 0.4 },
});
