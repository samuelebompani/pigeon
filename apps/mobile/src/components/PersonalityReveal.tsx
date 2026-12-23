import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { behaviourProfile, type PigeonState } from '@pigeon/shared';
import { useI18n } from '../i18n';
import { colors, fonts, radius } from '../theme';
import { Button } from './Button';
import { Pip } from './Pip';
import { Sheet } from './Sheet';

/**
 * Little celebration shown right after a pigeon is adopted: introduces its name,
 * personality, description and traits (and previews the personality's animation).
 */
export function PersonalityReveal({
  visible,
  pigeon,
  onClose,
}: {
  visible: boolean;
  pigeon: PigeonState | null;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const active = pigeon?.status === 'active' ? pigeon : null;
  const personality = active?.personality ?? 'chaotic';
  const profile = behaviourProfile(personality, active?.stage);
  const name = active?.name ?? 'Pip';

  return (
    <Sheet visible={visible && active !== null} onClose={onClose} maxWidth={460}>
      {active ? (
        <View style={styles.wrap}>
          <View style={styles.pipWrap}>
            <Pip
              animation={profile.idleAnimations[1] ?? 'happy'}
              size={160}
              style={active.style}
              speed={profile.animationSpeed}
            />
          </View>
          <Text style={styles.title}>{t('pigeon.revealTitle', { name })}</Text>
          <Text style={styles.subtitle}>{t('pigeon.revealSubtitle')}</Text>

          <View style={styles.chipRow}>
            <View style={styles.chip}>
              <Text style={styles.chipText}>{t(`pigeon.personality.${personality}`)}</Text>
            </View>
            <View style={[styles.chip, styles.chipAge]}>
              <Text style={[styles.chipText, { color: colors.woodStrong }]}>
                {t(`pigeon.stage.${active?.stage ?? 'adult'}`)}
              </Text>
            </View>
          </View>
          <Text style={styles.desc}>{t(`pigeon.personalityDesc.${personality}`)}</Text>

          <View style={styles.traits}>
            {[1, 2, 3].map((i) => (
              <View key={i} style={styles.trait}>
                <Text style={styles.traitText}>{t(`pigeon.trait.${personality}.${i}`)}</Text>
              </View>
            ))}
          </View>

          <Button title={t('pigeon.revealCta')} onPress={onClose} size="lg" fullWidth style={{ marginTop: 6 }} />
        </View>
      ) : null}
    </Sheet>
  );
}

const styles = StyleSheet.create({
  wrap: { alignItems: 'center', gap: 8, paddingBottom: 6 },
  pipWrap: {
    backgroundColor: colors.woodPale,
    borderRadius: radius.xl,
    paddingHorizontal: 24,
    paddingTop: 4,
    marginTop: -6,
  },
  title: { fontFamily: fonts.displayBold, fontSize: 24, color: colors.textStrong, textAlign: 'center' },
  subtitle: {
    fontFamily: fonts.regular,
    fontSize: 13.5,
    color: colors.muted,
    textAlign: 'center',
    lineHeight: 19,
    maxWidth: 340,
  },
  chipRow: { flexDirection: 'row', gap: 6, flexWrap: 'wrap', justifyContent: 'center', marginTop: 2 },
  chip: {
    backgroundColor: colors.primarySoft,
    borderRadius: radius.full,
    paddingHorizontal: 12,
    paddingVertical: 4,
  },
  chipAge: { backgroundColor: colors.woodSoft },
  chipText: { fontFamily: fonts.semibold, fontSize: 13, color: colors.primaryDeep },
  desc: {
    fontFamily: fonts.regular,
    fontSize: 14,
    color: colors.text,
    textAlign: 'center',
    lineHeight: 20,
    maxWidth: 360,
  },
  traits: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, justifyContent: 'center', marginTop: 2 },
  trait: {
    backgroundColor: colors.surface2,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.full,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  traitText: { fontFamily: fonts.medium, fontSize: 12.5, color: colors.text },
});
