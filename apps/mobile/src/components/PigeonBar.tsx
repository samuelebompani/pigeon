import React, { useEffect, useState } from 'react';
import { Image, Pressable, StyleSheet, Text, View, type LayoutChangeEvent } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { type PigeonAction, type PigeonState, type PublicUser } from '@pigeon/shared';
import { api } from '../api';
import { useErrorText, useI18n } from '../i18n';
import { useToast } from '../toast';
import { colors, fonts, radius } from '../theme';
import { Button } from './Button';
import { DovecoteSheet } from './DovecoteSheet';
import { HungerBar } from './HungerBar';
import { Pip } from './Pip';
import type { PerchRect } from './FlyingPip';

const DOVECOTE = require('../../assets/dovecote.png');

/**
 * Compact dovecote strip shown at the top of an accepted chat: adopt from the
 * shared dovecote, answer an adoption/swap request, or see name / hunger / feed.
 * The active pigeon itself is rendered by FlyingPip on top of the dovecote roof.
 */
export function PigeonBar({
  chatId,
  pigeon,
  partner,
  onOpenNest,
  onActed,
  onFly,
  onDovecoteRect,
}: {
  chatId: number;
  pigeon: PigeonState | null;
  partner: PublicUser;
  onOpenNest: () => void;
  onActed?: (action: PigeonAction) => void;
  onFly?: () => void;
  onDovecoteRect?: (rect: PerchRect | null) => void;
}) {
  const { t } = useI18n();
  const errorText = useErrorText();
  const { showToast } = useToast();
  const [busy, setBusy] = useState<string | null>(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [barLayout, setBarLayout] = useState<PerchRect | null>(null);
  const [dovecoteLayout, setDovecoteLayout] = useState<PerchRect | null>(null);

  const active = pigeon?.status === 'active' ? pigeon : null;
  const pending = pigeon?.pending ?? null;
  const candidate = pending?.candidate ?? null;

  useEffect(() => {
    if (active && barLayout && dovecoteLayout) {
      onDovecoteRect?.({
        x: barLayout.x + dovecoteLayout.x,
        y: barLayout.y + dovecoteLayout.y,
        width: dovecoteLayout.width,
        height: dovecoteLayout.height,
      });
    } else {
      onDovecoteRect?.(null);
    }
  }, [active, barLayout, dovecoteLayout, onDovecoteRect]);

  useEffect(() => () => onDovecoteRect?.(null), [onDovecoteRect]);

  const act = async (
    action: PigeonAction,
    successMessage?: string,
    extra?: Record<string, unknown>,
  ) => {
    if (busy) return;
    setBusy(action);
    try {
      await api(`/api/chats/${chatId}/pigeon`, { method: 'POST', body: { action, ...extra } });
      if (successMessage) showToast(successMessage, { tone: 'success' });
      onActed?.(action);
    } catch (err) {
      showToast(errorText(err), { tone: 'error' });
    } finally {
      setBusy(null);
    }
  };

  const pickFromDovecote = (poolId: number) => {
    setPickerOpen(false);
    void act('request', t('pigeon.requested'), { poolId });
  };

  const onBarLayout = (event: LayoutChangeEvent) => {
    const { x, y, width, height } = event.nativeEvent.layout;
    setBarLayout({ x, y, width, height });
  };
  const onDovecoteLayout = (event: LayoutChangeEvent) => {
    const { x, y, width, height } = event.nativeEvent.layout;
    setDovecoteLayout({ x, y, width, height });
  };

  return (
    <>
      {/* Nothing yet: pick the first pigeon from the shared dovecote. */}
      {!active && !pending ? (
        <View style={styles.bar}>
          <Image source={DOVECOTE} style={styles.dovecoteBadge} resizeMode="contain" />
          <View style={{ flex: 1 }}>
            <Text style={styles.title}>{t('pigeon.adoptShort')}</Text>
            <Text style={styles.subtitle} numberOfLines={1}>
              {t('pigeon.dovecoteHint')}
            </Text>
          </View>
          <Button
            title={t('pigeon.dovecoteOpen')}
            size="sm"
            variant="soft"
            onPress={() => setPickerOpen(true)}
          />
        </View>
      ) : null}

      {/* Pending adoption or swap: show the candidate waiting for an answer. */}
      {pending ? (
        <View style={[styles.bar, styles.barPending]}>
          <View style={styles.candidateBadge}>
            {candidate ? (
              <Pip
                animation={pending.requestedByMe ? 'sleep' : 'hop'}
                size={48}
                style={candidate.style}
              />
            ) : (
              <Image source={DOVECOTE} style={styles.dovecoteBadge} resizeMode="contain" />
            )}
          </View>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={styles.candidateName} numberOfLines={1}>
              {candidate
                ? `${candidate.name} · ${t(`pigeon.personality.${candidate.personality}`)}`
                : t('pigeon.adoptShort')}
            </Text>
            <Text style={styles.subtitle} numberOfLines={2}>
              {pending.requestedByMe
                ? t('pigeon.pendingWaiting', { username: partner.username })
                : t(pending.replacesActive ? 'pigeon.pendingSwapWants' : 'pigeon.pendingWants', {
                    username: partner.username,
                  })}
              {pending.replacesActive
                ? ` ${t('pigeon.pendingSwapNote', { name: active?.name ?? t('avatar.pigeon') })}`
                : ''}
            </Text>
          </View>
          {pending.requestedByMe ? (
            <Button
              title={t('home.cancelRequest')}
              size="sm"
              variant="ghost"
              loading={busy === 'cancel'}
              onPress={() => act('cancel', t('chat.requestCancelled'))}
            />
          ) : (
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
          )}
        </View>
      ) : null}

      {/* Adopted pigeon. */}
      {active ? (
        <View style={[styles.bar, styles.barActive]} onLayout={onBarLayout}>
          <Pressable
            onPress={() => onFly?.()}
            accessibilityRole="button"
            accessibilityLabel={t('pigeon.fly')}
            hitSlop={6}
          >
            <View style={styles.dovecoteButton} onLayout={onDovecoteLayout}>
              <Image source={DOVECOTE} style={styles.dovecote} resizeMode="contain" />
            </View>
          </Pressable>
          <Pressable style={{ flex: 1, gap: 2 }} onPress={onOpenNest} accessibilityRole="button">
            <View style={styles.nameRow}>
              <Text style={styles.name} numberOfLines={1}>
                {active.name ?? t('avatar.pigeon')}
              </Text>
              <Text style={styles.band} numberOfLines={1}>
                {t(`pigeon.personality.${active.personality ?? 'unknown'}`)}
              </Text>
            </View>
            <HungerBar hunger={active.hunger} label={t('home.hunger', { percent: active.hunger })} />
          </Pressable>
          <View style={styles.actionsRow}>
            <Button
              title="🌽"
              accessibilityLabel={t('pigeon.feed', { name: active.name ?? t('avatar.pigeon') })}
              size="sm"
              variant="soft"
              loading={busy === 'feed'}
              onPress={() => act('feed', t('pigeon.fed', { name: active.name ?? t('avatar.pigeon') }))}
            />
            <Pressable
              onPress={() => onFly?.()}
              accessibilityRole="button"
              accessibilityLabel={t('pigeon.fly')}
              hitSlop={6}
              style={styles.flyBtn}
            >
              <Ionicons name="paper-plane-outline" size={16} color={colors.primaryDeep} />
            </Pressable>
            <Button title={t('pigeon.nest')} size="sm" variant="secondary" onPress={onOpenNest} />
          </View>
        </View>
      ) : null}

      <DovecoteSheet
        visible={pickerOpen}
        mode={active ? 'swap' : 'adopt'}
        busy={busy === 'request'}
        onClose={() => setPickerOpen(false)}
        onPick={pickFromDovecote}
      />
    </>
  );
}

const styles = StyleSheet.create({
  bar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 14,
    paddingVertical: 8,
    backgroundColor: colors.surface,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  barActive: { backgroundColor: colors.surface, borderBottomColor: colors.border },
  barPending: { backgroundColor: colors.neckSoft, borderBottomColor: colors.neckSoft },
  dovecoteBadge: { width: 44, height: 44 },
  candidateBadge: {
    width: 58,
    height: 58,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 18,
    backgroundColor: colors.surface,
    overflow: 'hidden',
  },
  dovecoteButton: {
    width: 58,
    height: 58,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 20,
    backgroundColor: colors.primarySoft,
  },
  dovecote: { width: 54, height: 54 },
  title: { fontFamily: fonts.semibold, fontSize: 14, color: colors.textStrong },
  candidateName: { fontFamily: fonts.semibold, fontSize: 14, color: colors.textStrong },
  subtitle: { fontFamily: fonts.regular, fontSize: 11.5, color: colors.muted, lineHeight: 16 },
  nameRow: { flexDirection: 'row', alignItems: 'center', gap: 7 },
  name: { fontFamily: fonts.displayBold, fontSize: 16, color: colors.textStrong, flexShrink: 1 },
  band: { fontFamily: fonts.mono, fontSize: 10, color: colors.primary, textTransform: 'uppercase', letterSpacing: 0.4 },
  actionsRow: { flexDirection: 'row', gap: 6, alignItems: 'center' },
  flyBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.primarySoft,
  },
  actionsColumn: { gap: 4, alignItems: 'stretch' },
});
