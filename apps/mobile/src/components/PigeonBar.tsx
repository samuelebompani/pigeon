import React, { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View, type LayoutChangeEvent } from 'react-native';
import { hungerBand, type PigeonAction, type PigeonState, type PublicUser } from '@pigeon/shared';
import { api } from '../api';
import { useErrorText, useI18n } from '../i18n';
import { useToast } from '../toast';
import { colors, fonts } from '../theme';
import { Button } from './Button';
import { HungerBar } from './HungerBar';
import { Pip } from './Pip';
import { PERCH_PIP_SIZE, type PerchRect } from './FlyingPip';

/**
 * Compact dovecote strip shown at the top of an accepted chat: adopt Pip,
 * answer an adoption request, or see name / hunger / feed / open the nest.
 */
export function PigeonBar({
  chatId,
  pigeon,
  partner,
  onOpenNest,
  onActed,
  flying = false,
  onPerchRect,
}: {
  chatId: number;
  pigeon: PigeonState | null;
  partner: PublicUser;
  onOpenNest: () => void;
  onActed?: (action: PigeonAction) => void;
  flying?: boolean;
  onPerchRect?: (rect: PerchRect | null) => void;
}) {
  const { t } = useI18n();
  const errorText = useErrorText();
  const { showToast } = useToast();
  const [busy, setBusy] = useState<string | null>(null);
  const [barLayout, setBarLayout] = useState<PerchRect | null>(null);
  const [perchLayout, setPerchLayout] = useState<PerchRect | null>(null);

  useEffect(() => {
    if (pigeon?.status === 'active' && barLayout && perchLayout) {
      onPerchRect?.({
        x: barLayout.x + perchLayout.x,
        y: barLayout.y + perchLayout.y,
        width: perchLayout.width,
        height: perchLayout.height,
      });
    } else {
      onPerchRect?.(null);
    }
  }, [pigeon?.status, barLayout, perchLayout, onPerchRect]);

  useEffect(() => () => onPerchRect?.(null), [onPerchRect]);

  const act = async (action: PigeonAction, successMessage?: string) => {
    if (busy) return;
    setBusy(action);
    try {
      await api(`/api/chats/${chatId}/pigeon`, { method: 'POST', body: { action } });
      if (successMessage) showToast(successMessage, { tone: 'success' });
      onActed?.(action);
    } catch (err) {
      showToast(errorText(err), { tone: 'error' });
    } finally {
      setBusy(null);
    }
  };

  // No pigeon yet: invite the partner to adopt one together.
  if (!pigeon) {
    return (
      <View style={styles.bar}>
        <Pip animation="idle" size={40} />
        <View style={{ flex: 1 }}>
          <Text style={styles.title}>{t('pigeon.adoptShort')}</Text>
          <Text style={styles.subtitle} numberOfLines={1}>
            {t('home.spotlightEyebrow')}
          </Text>
        </View>
        <Button
          title={t('pigeon.adoptShort')}
          size="sm"
          variant="soft"
          loading={busy === 'request'}
          onPress={() => act('request', t('pigeon.requested'))}
        />
      </View>
    );
  }

  // Pending adoption request.
  if (pigeon.status === 'pending') {
    if (pigeon.requestedByMe) {
      return (
        <View style={styles.bar}>
          <Pip animation="sleep" size={40} />
          <View style={{ flex: 1 }}>
            <Text style={styles.title}>{t('pigeon.pendingWaiting', { username: partner.username })}</Text>
            <Text style={styles.subtitle} numberOfLines={2}>
              {t('pigeon.pendingWaitingBody')}
            </Text>
          </View>
          <Button
            title={t('home.cancelRequest')}
            size="sm"
            variant="ghost"
            loading={busy === 'cancel'}
            onPress={() => act('cancel', t('chat.requestCancelled'))}
          />
        </View>
      );
    }
    return (
      <View style={[styles.bar, styles.barPending]}>
        <Pip animation="hop" size={46} />
        <View style={{ flex: 1 }}>
          <Text style={styles.title}>{t('pigeon.pendingWants', { username: partner.username })}</Text>
          <Text style={styles.subtitle} numberOfLines={2}>
            {t('pigeon.pendingWantsBody')}
          </Text>
        </View>
        <View style={styles.actionsColumn}>
          <Button
            title={t('home.accept')}
            size="sm"
            variant="success"
            loading={busy === 'accept'}
            onPress={() => act('accept', t('pigeon.adopted'))}
          />
          <Button
            title={t('home.decline')}
            size="sm"
            variant="ghost"
            disabled={busy !== null}
            onPress={() => act('decline', t('chat.requestDeclined'))}
          />
        </View>
      </View>
    );
  }

  // Active pigeon.
  const name = pigeon.name ?? 'Pip';
  const band = hungerBand(pigeon.hunger);
  const onBarLayout = (event: LayoutChangeEvent) => {
    const { x, y, width, height } = event.nativeEvent.layout;
    setBarLayout({ x, y, width, height });
  };
  const onPerchLayout = (event: LayoutChangeEvent) => {
    const { x, y, width, height } = event.nativeEvent.layout;
    setPerchLayout({ x, y, width, height });
  };
  return (
    <View style={styles.bar} onLayout={onBarLayout}>
      <Pressable
        onPress={onOpenNest}
        accessibilityRole="button"
        accessibilityLabel={t('pigeon.nest')}
        hitSlop={6}
      >
        <View style={styles.perch} onLayout={onPerchLayout}>
          <View style={styles.perchRoof} />
          <View style={styles.perchEave} />
          <View style={[styles.perchPost, styles.perchPostLeft]} />
          <View style={[styles.perchPost, styles.perchPostRight]} />
          <View style={styles.perchBar} />
          <View style={[styles.perchPip, flying ? styles.perchPipFlying : null]}>
            <Pip animation="idle" size={PERCH_PIP_SIZE} style={pigeon.style} />
          </View>
        </View>
      </Pressable>
      <Pressable style={{ flex: 1, gap: 2 }} onPress={onOpenNest} accessibilityRole="button">
        <View style={styles.nameRow}>
          <Text style={styles.name} numberOfLines={1}>
            {name}
          </Text>
          <Text style={styles.band} numberOfLines={1}>
            {t(`pigeon.hunger.${band}`)}
          </Text>
        </View>
        <HungerBar hunger={pigeon.hunger} label={t('home.hunger', { percent: pigeon.hunger })} />
      </Pressable>
      <View style={styles.actionsRow}>
        <Button
          title="🌽"
          accessibilityLabel={t('pigeon.feed', { name })}
          size="sm"
          variant="soft"
          loading={busy === 'feed'}
          onPress={() => act('feed', t('pigeon.fed', { name }))}
        />
        <Button
          title={t('pigeon.nest')}
          size="sm"
          variant="secondary"
          loading={false}
          onPress={onOpenNest}
        />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 5,
    backgroundColor: colors.woodPale,
    borderBottomWidth: 1,
    borderBottomColor: colors.woodSoft,
  },
  perch: { width: 58, height: 54 },
  perchRoof: {
    position: 'absolute',
    top: 0,
    left: 6,
    width: 46,
    height: 8,
    borderTopLeftRadius: 7,
    borderTopRightRadius: 7,
    backgroundColor: colors.woodStrong,
  },
  perchEave: {
    position: 'absolute',
    top: 7,
    left: 2,
    width: 54,
    height: 4,
    borderRadius: 2,
    backgroundColor: colors.wood,
  },
  perchPost: {
    position: 'absolute',
    top: 10,
    width: 3,
    height: 36,
    backgroundColor: colors.wood,
  },
  perchPostLeft: { left: 5 },
  perchPostRight: { right: 5 },
  perchBar: {
    position: 'absolute',
    top: 44,
    left: 1,
    width: 56,
    height: 7,
    borderRadius: 4,
    backgroundColor: colors.wood,
    borderTopWidth: 2,
    borderTopColor: '#b98a6c',
  },
  perchPip: {
    position: 'absolute',
    top: 4,
    left: 9,
    width: PERCH_PIP_SIZE,
    height: PERCH_PIP_SIZE,
    alignItems: 'center',
    justifyContent: 'center',
  },
  perchPipFlying: { opacity: 0 },
  barPending: { backgroundColor: colors.neckSoft, borderBottomColor: '#c9e3dd' },
  title: { fontFamily: fonts.semibold, fontSize: 13.5, color: colors.woodStrong },
  subtitle: { fontFamily: fonts.regular, fontSize: 11.5, color: colors.muted, lineHeight: 16 },
  nameRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  name: { fontFamily: fonts.display, fontSize: 15, color: colors.woodStrong, flexShrink: 1 },
  band: { fontFamily: fonts.mono, fontSize: 10.5, color: colors.wood },
  actionsRow: { flexDirection: 'row', gap: 6, alignItems: 'center' },
  actionsColumn: { gap: 4, alignItems: 'stretch' },
});
