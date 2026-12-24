// The look of sealed letters: paper, airmail edge, wax. Different from the bubbles on purpose.
import React, { memo, useId, useSyncExternalStore } from 'react';
import { Platform, StyleSheet, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import Svg, { Defs, Path, Pattern, Rect } from 'react-native-svg';
import { ART, At, C, E, heart, P } from '../art/kit';
import { useSecretChats } from '../data';
import { useErrorText, useI18n } from '../i18n';
import { makeStyles, useTheme } from '../theme';
import { Txt } from '../ui';
import type { SecretChatView } from '../secret/manager';
import { renamedNames, trustOf } from './view';

const WAX = '#C8485F';
const WAX_DARK = '#98304A';

/** The striped edge of an airmail envelope. */
export const Airmail = memo(function Airmail({ height = 8 }: { height?: number }) {
  // Its own id: a hidden screen below may show the same stripes.
  const id = `air${useId().replace(/[^a-zA-Z0-9]/g, '')}`;
  return (
    <View style={{ height, overflow: 'hidden' }} importantForAccessibility="no-hide-descendants" aria-hidden>
      <Svg width="100%" height={height}>
        <Defs>
          <Pattern id={id} width={48} height={height} patternUnits="userSpaceOnUse">
            <Rect width={48} height={height} fill="#FFF7EC" />
            <Path d={`M4 ${height}L10 0H22L16 ${height}Z`} fill="#D9647A" />
            <Path d={`M28 ${height}L34 0H46L40 ${height}Z`} fill="#7A6FC4" />
          </Pattern>
        </Defs>
        <Rect width="100%" height={height} fill={`url(#${id})`} />
      </Svg>
    </View>
  );
});

function Wax({ x, y, k = 1, cracked = false }: { x: number; y: number; k?: number; cracked?: boolean }) {
  return (
    <At x={x} y={y} k={k}>
      <P d="M0 -21C8 -24 14 -17 19 -13C26 -7 20 0 22 7C24 16 14 17 9 21C2 26 -4 20 -11 20C-20 19 -18 10 -21 4C-25 -4 -18 -8 -15 -14C-12 -21 -6 -19 0 -21Z" f={WAX} s={WAX_DARK} w={2.4} />
      <C x={0} y={0} r={13} s={WAX_DARK} w={2} />
      <At x={0} y={1} k={0.62}><P d={heart} f="#F6B9C4" /></At>
      {cracked ? <P d="M-4 -21L3 -8L-5 2L4 11L-1 21" s="#FFF7EC" w={3.4} /> : null}
    </At>
  );
}

export const WaxSeal = memo(function WaxSeal({ size = 24 }: { size?: number }) {
  return <Svg width={size} height={size} viewBox="0 0 54 54"><Wax x={27} y={27} /></Svg>;
});

export type EnvelopeMood = 'sealed' | 'open' | 'waiting' | 'broken';
/** Big envelope for empty and waiting states. */
export const Envelope = memo(function Envelope({ mood = 'sealed', size = 170 }: { mood?: EnvelopeMood; size?: number }) {
  const ink = ART.ink;
  const faded = mood === 'broken';
  return (
    <Svg width={size} height={size * 0.78} viewBox="0 0 200 156">
      <E x={100} y={148} rx={78} ry={6} f={ink} o={0.12} />
      {mood === 'open' ? (
        <>
          <P d="M22 62L100 8L178 62V130H22Z" f="#E9D5BA" s={ink} w={3} />
          <P d="M38 26H162V110H38Z" f="#FFFFFF" s={ink} w={3} />
          <P d="M54 44H146M54 58H146M54 72H118" s="#B9AEDD" w={4} />
        </>
      ) : null}
      <P d="M22 60C22 55 25 52 30 52H170C175 52 178 55 178 60V134C178 139 175 142 170 142H30C25 142 22 139 22 134Z" f={mood === 'open' ? 'none' : faded ? '#EDE6DE' : '#FFF1DD'} s={mood === 'open' ? undefined : ink} w={3} />
      <P d="M22 62L84 104C94 111 106 111 116 104L178 62V134C178 139 175 142 170 142H30C25 142 22 139 22 134Z" f={faded ? '#E4DBD0' : '#FFF7EC'} s={ink} w={3} />
      <P d="M26 139L82 102M174 139L118 102" s={ink} w={3} o={0.5} />
      {mood === 'open' ? null : <P d="M24 56C28 51 172 51 176 56L114 103C105 110 95 110 86 103Z" f={faded ? '#D9CEC1' : '#F6DFC0'} s={ink} w={3} />}
      {[34, 58, 82, 106, 130, 154].map((x, i) => <P key={x} d={`M${x} 142L${x + 5} 134H${x + 15}L${x + 10} 142Z`} f={i % 2 ? '#7A6FC4' : '#D9647A'} o={faded ? 0.35 : 1} />)}
      {mood === 'open' ? null : <Wax x={100} y={102} k={1.05} cracked={faded} />}
      {mood === 'waiting' ? (
        <At x={160} y={42}>
          <C x={0} y={0} r={21} f="#FFFFFF" s={ink} w={3} /><P d="M0 -11V0L8 5" s={ink} w={3.4} />
        </At>
      ) : null}
    </Svg>
  );
});

/** What sealed letters protect and what they do not. Shown before the first letter, always the same words. */
export function Facts({ compact = false }: { compact?: boolean }) {
  const { t } = useI18n();
  const { colors } = useTheme();
  const styles = usePaper();
  const facts = [
    ['flask-outline', t('secret.fact.audit')],
    ['eye-outline', t('secret.fact.meta')],
    ['trash-outline', t('secret.fact.erase')],
    ['calendar-outline', t('secret.fact.idle')],
    ['phone-portrait-outline', t('secret.fact.device')],
    ['globe-outline', t(Platform.OS === 'web' ? 'secret.fact.browser' : 'secret.fact.browserPhone')],
    ['hourglass-outline', t('secret.fact.wait')],
  ] as const;
  return (
    <View style={[styles.facts, compact ? { padding: 14 } : null]} testID="secret-facts">
      <Txt variant="heading" accessibilityRole="header">{t('secret.facts')}</Txt>
      {facts.map(([icon, text]) => (
        <View key={icon} style={{ flexDirection: 'row', gap: 10 }}>
          <Ionicons name={icon} size={18} color={colors.violetDeep} style={{ marginTop: 1 }} />
          <Txt variant="small" color="text" style={{ flex: 1 }}>{text}</Txt>
        </View>
      ))}
    </View>
  );
}

/** Says when this device cannot save, on every secret screen. A live storage problem wins over the first start's error. */
export function ProblemBanner() {
  const { manager, error } = useSecretChats();
  const { t } = useI18n();
  const errorText = useErrorText();
  const { colors } = useTheme();
  const styles = usePaper();
  const problem = useSyncExternalStore(
    (listener) => manager?.subscribe(listener) ?? (() => undefined),
    () => manager?.getProblem() ?? null, () => null,
  );
  if (!problem && !error) return null;
  const storage = (problem ?? (error as { code?: string }))?.code === 'secret.storage';
  return (
    <View style={styles.problem} accessibilityRole="alert" testID="secret-problem">
      <Ionicons name="warning" size={20} color={colors.red} />
      <Txt variant="small" color="textStrong" style={{ flex: 1 }}>{storage ? t('secret.problem') : errorText(problem ?? error)}</Txt>
    </View>
  );
}

/** Verified, not verified, renamed or changed keys, in words and never by colour alone. */
export function TrustBadge({ chat }: { chat: SecretChatView }) {
  const { t } = useI18n();
  const { colors } = useTheme();
  const trust = trustOf(chat);
  const [icon, color, text] = {
    verified: ['shield-checkmark', 'greenStrong', t('secret.verified')],
    unverified: ['shield-outline', 'muted', t('secret.unverified')],
    renamed: ['alert-circle', 'beakDeep', t('secret.renamed', renamedNames(chat))],
    changed: ['warning', 'red', t('secret.row.lost')],
  }[trust] as [React.ComponentProps<typeof Ionicons>['name'], 'greenStrong' | 'muted' | 'beakDeep' | 'red', string];
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
      <Ionicons name={icon} size={13} color={colors[color]} />
      <Txt variant="caption" color={color} numberOfLines={1} style={{ flexShrink: 1 }}>{trust === 'changed' ? t('error.secret.keys_changed') : text}</Txt>
    </View>
  );
}

export const usePaper = makeStyles(({ colors, radius }) => ({
  root: { flex: 1, backgroundColor: colors.violetSoft },
  facts: { backgroundColor: colors.surface, borderRadius: radius.lg, padding: 18, gap: 11, borderWidth: 1, borderColor: colors.border },
  problem: { flexDirection: 'row', gap: 10, alignItems: 'center', backgroundColor: colors.redSoft, paddingHorizontal: 16, paddingVertical: 11, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.red },
}));
