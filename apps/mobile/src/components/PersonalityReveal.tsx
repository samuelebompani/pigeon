import React from 'react';
import { View } from 'react-native';
import { behaviourProfile, type PigeonState } from '@pigeon/shared';
import { useI18n } from '../i18n';
import { useTheme } from '../theme';
import { Badge, Button, Sheet, Txt } from '../ui';
import { Pip } from './Pip';

/** Right after an adoption: who is this pigeon, with its favourite move. */
export function PersonalityReveal({ visible, pigeon, onClose }: { visible: boolean; pigeon: PigeonState | null; onClose: () => void }) {
  const { t, tx } = useI18n();
  const { colors, radius } = useTheme();
  const active = pigeon?.status === 'active' ? pigeon : null;
  const personality = active?.personality ?? 'chaotic';
  const profile = behaviourProfile(personality, active?.stage);
  return (
    <Sheet
      visible={visible && active !== null} onClose={onClose} maxWidth={440}
      footer={<Button title={t('pigeon.revealCta')} onPress={onClose} size="lg" variant="pink" fullWidth />}
    >
      {active ? (
        <View style={{ alignItems: 'center', gap: 10 }} testID="reveal">
          <View style={{ backgroundColor: colors.pinkSoft, borderRadius: radius.xl, paddingHorizontal: 34 }}>
            <Pip animation={profile.idleAnimations[1] ?? 'happy'} size={176} style={active.style} stage={active.stage} speed={profile.animationSpeed} priority={5} />
          </View>
          <Txt variant="hero" center>{t('pigeon.revealTitle', { name: active.name ?? t('avatar.pigeon') })}</Txt>
          <Txt color="muted" center>{t('pigeon.revealSubtitle')}</Txt>
          <View style={{ flexDirection: 'row', gap: 6 }}>
            <Badge label={t(`pigeon.personality.${personality}`)} tone="violet" />
            <Badge label={t(`pigeon.stage.${active.stage}`)} tone="green" />
          </View>
          <Txt center style={{ maxWidth: 340 }}>{tx(`pigeon.personalityDesc.${personality}`)}</Txt>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, justifyContent: 'center' }}>
            {[1, 2, 3].map((i) => <Badge key={i} label={tx(`pigeon.trait.${personality}.${i}`)} tone="neutral" />)}
          </View>
        </View>
      ) : null}
    </Sheet>
  );
}
