import React, { useCallback, useEffect, useState } from 'react';
import { View } from 'react-native';
import { type DovecotePigeon } from '@pigeon/shared';
import { nest } from '../data';
import { useErrorText, useI18n } from '../i18n';
import { makeStyles } from '../theme';
import { Badge, Button, EmptyState, Sheet, SkeletonRows, Txt } from '../ui';
import { PipPoster } from './PipPoster';
import type { PipAnimation } from './pip-types';

const POSE: Record<string, PipAnimation> = { grumpy: 'peck', affectionate: 'coo', chaotic: 'dance', lazy: 'sleep', dramatic: 'sad' };

/** The shared dovecote: pigeons waiting for a home. For a first adoption (`adopt`) or to change pigeon (`swap`). */
export function DovecoteSheet({ visible, mode = 'adopt', busy = false, onClose, onPick }: {
  visible: boolean; mode?: 'adopt' | 'swap'; busy?: boolean; onClose: () => void; onPick: (poolId: number) => void;
}) {
  const { t, tx } = useI18n();
  const styles = useStyles();
  const errorText = useErrorText();
  const [pool, setPool] = useState<DovecotePigeon[] | null>(null);
  const [error, setError] = useState<unknown>(null);
  const load = useCallback(() => {
    setPool(null);
    setError(null);
    nest.dovecote().then(({ pigeons }) => setPool(pigeons), setError);
  }, []);
  useEffect(() => {
    if (visible) load();
  }, [visible, load]);
  return (
    <Sheet visible={visible} onClose={onClose} title={t(mode === 'swap' ? 'pigeon.dovecoteSwapTitle' : 'pigeon.dovecoteTitle')}>
      <Txt variant="small">{t(mode === 'swap' ? 'pigeon.dovecoteSwapSubtitle' : 'pigeon.dovecoteSubtitle')}</Txt>
      {error ? <EmptyState title={errorText(error)} action={{ title: t('common.retry'), onPress: load }} /> : null}
      {!pool && !error ? <SkeletonRows count={4} /> : null}
      {pool?.length === 0 ? <EmptyState art={<PipPoster pose="sleep" size={120} />} title={t('pigeon.dovecoteEmpty')} /> : null}
      {pool?.map((pigeon) => (
        <View key={pigeon.id} style={styles.card}>
          <View style={styles.picture}><PipPoster pose={POSE[pigeon.personality] ?? 'idle'} size={86} style={pigeon.style} stage={pigeon.stage} /></View>
          <View style={{ flex: 1, minWidth: 0, gap: 5 }}>
            <Txt variant="heading">{pigeon.name}</Txt>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 5 }}>
              <Badge label={t(`pigeon.personality.${pigeon.personality}`)} tone="violet" />
              <Badge label={t(`pigeon.stage.${pigeon.stage}`)} tone="green" />
              {pigeon.origin === 'returned' ? <Badge label={t('pigeon.dovecoteReturned')} tone="beak" /> : null}
            </View>
            <Txt variant="small">{tx(`pigeon.personalityDesc.${pigeon.personality}`)}</Txt>
            <Button
              title={t('pigeon.dovecoteChoose')} accessibilityLabel={t('pigeon.dovecoteChooseName', { name: pigeon.name })} size="sm" variant="soft"
              loading={busy} onPress={() => onPick(pigeon.id)} style={{ alignSelf: 'flex-start', marginTop: 2 }}
            />
          </View>
        </View>
      ))}
    </Sheet>
  );
}

const useStyles = makeStyles(({ colors, radius }) => ({
  card: { flexDirection: 'row', gap: 12, padding: 12, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface2 },
  picture: { width: 92, height: 92, borderRadius: radius.md, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.primarySoft },
}));
