import React, { useEffect, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import { behaviourProfile, type DovecotePigeon } from '@pigeon/shared';
import { api } from '../api';
import { useErrorText, useI18n } from '../i18n';
import { colors, fonts, radius, shadow } from '../theme';
import { Button } from './Button';
import { Pip } from './Pip';
import { Sheet } from './Sheet';

const FOOD_EMOJI: Record<string, string> = {
  panettone: '🍰',
  pandoro: '⭐',
  pane: '🍞',
  pizza: '🍕',
  cornetto: '🥐',
  biscotto: '🍪',
  mais: '🌽',
  semi: '🌻',
};

/**
 * The shared dovecote: a global pool of pigeons up for adoption. Used both for
 * a first adoption and for swapping the pigeon of a chat.
 */
export function DovecoteSheet({
  visible,
  mode = 'adopt',
  busy = false,
  onClose,
  onPick,
}: {
  visible: boolean;
  mode?: 'adopt' | 'swap';
  busy?: boolean;
  onClose: () => void;
  onPick: (poolId: number) => void;
}) {
  const { t } = useI18n();
  const errorText = useErrorText();
  const [pool, setPool] = useState<DovecotePigeon[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!visible) return;
    let cancelled = false;
    setPool(null);
    setError(null);
    api<{ pigeons: DovecotePigeon[] }>('/api/dovecote')
      .then((data) => {
        if (!cancelled) setPool(data.pigeons);
      })
      .catch((err) => {
        if (!cancelled) setError(errorText(err));
      });
    return () => {
      cancelled = true;
    };
  }, [visible, errorText]);

  return (
    <Sheet visible={visible} onClose={onClose} maxWidth={560}>
      <View style={styles.wrap}>
        <Text style={styles.title}>
          {mode === 'swap' ? t('pigeon.dovecoteSwapTitle') : t('pigeon.dovecoteTitle')}
        </Text>
        <Text style={styles.subtitle}>
          {mode === 'swap' ? t('pigeon.dovecoteSwapSubtitle') : t('pigeon.dovecoteSubtitle')}
        </Text>

        {pool === null && !error ? (
          <View style={styles.loading}>
            <ActivityIndicator color={colors.primary} />
            <Text style={styles.muted}>{t('pigeon.dovecoteLoading')}</Text>
          </View>
        ) : null}
        {error ? <Text style={styles.error}>{error}</Text> : null}
        {pool !== null && pool.length === 0 ? (
          <Text style={styles.muted}>{t('pigeon.dovecoteEmpty')}</Text>
        ) : null}

        {pool?.map((candidate) => {
          const profile = behaviourProfile(candidate.personality, candidate.stage);
          return (
            <View key={candidate.id} style={styles.card}>
              <View style={styles.cardTop}>
                <View style={styles.pipWrap}>
                  <Pip
                    animation={profile.idleAnimations[0] ?? 'idle'}
                    size={84}
                    style={candidate.style}
                    speed={profile.animationSpeed}
                  />
                </View>
                <View style={styles.info}>
                  <View style={styles.nameRow}>
                    <Text style={styles.name} numberOfLines={1}>
                      {candidate.name}
                    </Text>
                    {candidate.origin === 'returned' ? (
                      <Text style={styles.returned} numberOfLines={1}>
                        {t('pigeon.dovecoteReturned')}
                      </Text>
                    ) : null}
                  </View>
                  <View style={styles.chips}>
                    <View style={styles.chip}>
                      <Text style={styles.chipText}>
                        {t(`pigeon.personality.${candidate.personality}`)}
                      </Text>
                    </View>
                    <View style={[styles.chip, styles.chipAge]}>
                      <Text style={[styles.chipText, { color: colors.woodStrong }]}>
                        {t(`pigeon.stage.${candidate.stage}`)}
                      </Text>
                    </View>
                    <Text style={styles.food}>{FOOD_EMOJI[candidate.style.food] ?? '🍽️'}</Text>
                  </View>
                  <Text style={styles.desc}>
                    {t(`pigeon.personalityDesc.${candidate.personality}`)}
                  </Text>
                </View>
              </View>
              <Button
                title={t('pigeon.dovecoteChoose')}
                accessibilityLabel={t('pigeon.dovecoteChooseName', { name: candidate.name })}
                size="sm"
                variant="soft"
                loading={busy}
                onPress={() => onPick(candidate.id)}
                fullWidth
              />
            </View>
          );
        })}
      </View>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: 10, paddingBottom: 8 },
  title: { fontFamily: fonts.displayBold, fontSize: 24, color: colors.textStrong, letterSpacing: -0.4 },
  subtitle: { fontFamily: fonts.regular, fontSize: 13, lineHeight: 19, color: colors.muted, maxWidth: 480 },
  loading: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 18 },
  muted: { fontFamily: fonts.regular, fontSize: 13, color: colors.muted },
  error: { fontFamily: fonts.regular, fontSize: 13, color: colors.red },
  card: {
    gap: 10,
    padding: 12,
    borderRadius: 24,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    ...shadow.sm,
  },
  cardTop: { flexDirection: 'row', alignItems: 'flex-start', gap: 12 },
  pipWrap: {
    backgroundColor: colors.primarySoft,
    borderRadius: 20,
    width: 92,
    height: 92,
    alignItems: 'center',
    justifyContent: 'center',
  },
  info: { flex: 1, minWidth: 0, gap: 5 },
  nameRow: { flexDirection: 'row', alignItems: 'baseline', gap: 6 },
  name: { fontFamily: fonts.displayBold, fontSize: 17, color: colors.textStrong, flexShrink: 1 },
  returned: { fontFamily: fonts.mono, fontSize: 9.5, color: colors.wood, textTransform: 'uppercase' },
  chips: { flexDirection: 'row', alignItems: 'center', gap: 5, flexWrap: 'wrap' },
  chip: {
    backgroundColor: colors.primarySoft,
    borderRadius: radius.full,
    paddingHorizontal: 9,
    paddingVertical: 3,
  },
  chipAge: { backgroundColor: colors.woodSoft },
  chipText: { fontFamily: fonts.medium, fontSize: 11, color: colors.primaryDeep },
  food: { fontSize: 13 },
  desc: { fontFamily: fonts.regular, fontSize: 12.5, lineHeight: 18, color: colors.text, marginTop: 2 },
});
