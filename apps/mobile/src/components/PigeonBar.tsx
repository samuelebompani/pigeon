import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { hungerBand, type PigeonAction, type PigeonState, type PublicUser } from '@pigeon/shared';
import { api } from '../api';
import { useErrorText, useI18n } from '../i18n';
import { useToast } from '../toast';
import { colors, fonts } from '../theme';
import { Button } from './Button';
import { HungerBar } from './HungerBar';
import { Pip } from './Pip';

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
}: {
  chatId: number;
  pigeon: PigeonState | null;
  partner: PublicUser;
  onOpenNest: () => void;
  onActed?: (action: PigeonAction) => void;
}) {
  const { t } = useI18n();
  const errorText = useErrorText();
  const { showToast } = useToast();
  const [busy, setBusy] = useState<string | null>(null);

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
  return (
    <View style={styles.bar}>
      <Pressable onPress={onOpenNest} accessibilityRole="button" hitSlop={6}>
        <Pip animation="idle" size={46} style={pigeon.style} />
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
    paddingVertical: 7,
    backgroundColor: colors.woodPale,
    borderBottomWidth: 1,
    borderBottomColor: colors.woodSoft,
  },
  barPending: { backgroundColor: colors.neckSoft, borderBottomColor: '#c9e3dd' },
  title: { fontFamily: fonts.semibold, fontSize: 13.5, color: colors.woodStrong },
  subtitle: { fontFamily: fonts.regular, fontSize: 11.5, color: colors.muted, lineHeight: 16 },
  nameRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  name: { fontFamily: fonts.display, fontSize: 15, color: colors.woodStrong, flexShrink: 1 },
  band: { fontFamily: fonts.mono, fontSize: 10.5, color: colors.wood },
  actionsRow: { flexDirection: 'row', gap: 6, alignItems: 'center' },
  actionsColumn: { gap: 4, alignItems: 'stretch' },
});
