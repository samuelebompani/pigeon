import React, { useContext } from 'react';
import { StyleSheet, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useI18n } from '../i18n';
import { goBack } from '../navigation';
import { useTheme } from '../theme';
import { IconButton } from './Button';
import { Press } from './Press';
import { PaneContext } from './Screen';
import { Txt } from './Txt';

/** Top bar: back, optional avatar, title and subtitle, actions on the right. */
export function Header({
  title, subtitle, left, right, onBack, back = true, onPressTitle, titleLabel, large,
}: {
  title: string;
  subtitle?: React.ReactNode;
  /** Between the back button and the title, usually an avatar. */
  left?: React.ReactNode;
  right?: React.ReactNode;
  /** Defaults to the previous screen, or home when there is none. */
  onBack?: () => void;
  back?: boolean;
  onPressTitle?: () => void;
  titleLabel?: string;
  /** Big title for the root of a tab. */
  large?: boolean;
}) {
  const { colors } = useTheme();
  const { t } = useI18n();
  const router = useRouter();
  const inPane = useContext(PaneContext);
  const text = (
    <>
      {left}
      <View style={{ flex: 1, minWidth: 0 }}>
        <Txt variant={large ? 'hero' : 'heading'} accessibilityRole="header" numberOfLines={1}>{title}</Txt>
        {typeof subtitle === 'string' ? <Txt variant="small" numberOfLines={1}>{subtitle}</Txt> : subtitle}
      </View>
    </>
  );
  return (
    <View style={[styles.bar, large ? styles.large : { borderBottomColor: colors.border, borderBottomWidth: StyleSheet.hairlineWidth }]}>
      {back ? (
        <IconButton icon={inPane ? 'close' : 'chevron-back'} label={t('common.back')} iconSize={24} onPress={onBack ?? (() => goBack(router))} />
      ) : null}
      {onPressTitle ? (
        <Press onPress={onPressTitle} accessibilityLabel={titleLabel ?? title} style={styles.title}>{text}</Press>
      ) : <View style={styles.title}>{text}</View>}
      {right ? <View style={styles.right}>{right}</View> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  bar: { flexDirection: 'row', alignItems: 'center', gap: 4, minHeight: 60, paddingHorizontal: 8, paddingVertical: 6 },
  large: { paddingHorizontal: 16, paddingTop: 12 },
  title: { flex: 1, minWidth: 0, minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 10, paddingLeft: 4 },
  right: { flexDirection: 'row', alignItems: 'center' },
});
