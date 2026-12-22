import React, { useCallback, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import type { AdminStats } from '@pigeon/shared';
import { Screen } from '../../src/components/Screen';
import { Button } from '../../src/components/Button';
import { api } from '../../src/api';
import { useAuth } from '../../src/auth';
import { useErrorText, useI18n } from '../../src/i18n';
import { colors, fonts, radius, shadow } from '../../src/theme';
import { formatTime } from '../../src/format';

export default function AdminScreen() {
  const router = useRouter();
  const { session } = useAuth();
  const { t } = useI18n();
  const errorText = useErrorText();
  const { width } = useWindowDimensions();
  const isAdmin = Boolean(session?.user.isAdmin);
  const twoColumns = width >= 600;

  const [stats, setStats] = useState<AdminStats | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(
    async (silent = false) => {
      if (!isAdmin) {
        setLoading(false);
        return;
      }
      try {
        const data = await api<AdminStats>('/api/admin/stats');
        setStats(data);
        setError(null);
      } catch (err) {
        setError(errorText(err));
        if (!silent) {
          // keep the previous stats visible when a refresh fails
        }
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [errorText, isAdmin],
  );

  useFocusEffect(
    useCallback(() => {
      void load(false);
    }, [load]),
  );

  const cardStyle = twoColumns ? styles.cardHalf : undefined;

  return (
    <Screen>
      <View style={styles.header}>
        <Pressable
          onPress={() => (router.canGoBack() ? router.back() : router.replace('/profile' as never))}
          hitSlop={10}
          style={styles.headerBtn}
          accessibilityRole="button"
          accessibilityLabel={t('common.back')}
        >
          <Ionicons name="chevron-back" size={24} color={colors.textStrong} />
        </Pressable>
        <View style={{ flex: 1, alignItems: 'center', minWidth: 0 }}>
          <Text style={styles.headerEyebrow}>{t('app.name')}</Text>
          <Text style={styles.headerTitle}>{t('admin.title')}</Text>
        </View>
        <Pressable
          onPress={() => {
            setRefreshing(true);
            void load(true);
          }}
          hitSlop={10}
          style={styles.headerBtn}
          accessibilityRole="button"
          accessibilityLabel={t('admin.refresh')}
        >
          <Ionicons name="refresh" size={20} color={colors.primaryDeep} />
        </Pressable>
      </View>

      {!isAdmin ? (
        <View style={styles.centered}>
          <Ionicons name="lock-closed-outline" size={40} color={colors.muted} />
          <Text style={styles.errorTitle}>{t('admin.denied')}</Text>
          <Text style={styles.mutedText}>{t('admin.deniedBody')}</Text>
          <Button title={t('common.back')} variant="secondary" onPress={() => router.replace('/profile' as never)} />
        </View>
      ) : loading && !stats ? (
        <View style={styles.centered}>
          <ActivityIndicator color={colors.primary} />
        </View>
      ) : !stats ? (
        <View style={styles.centered}>
          <Text style={styles.errorTitle}>{error ?? t('common.error')}</Text>
          <Button
            title={t('common.retry')}
            onPress={() => {
              setLoading(true);
              void load(false);
            }}
          />
        </View>
      ) : (
        <ScrollView
          contentContainerStyle={styles.scroll}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={() => {
                setRefreshing(true);
                void load(true);
              }}
              tintColor={colors.primary}
            />
          }
        >
          <Text style={styles.subtitle}>{t('admin.subtitle')}</Text>
          <Text style={styles.updated}>
            {t('admin.updatedAt', { time: formatTime(stats.generatedAt) })}
          </Text>
          {error ? <Text style={styles.inlineError}>{error}</Text> : null}

          {/* Hero summary */}
          <View style={styles.heroRow}>
            <HeroStat
              label={t('admin.usersTotal')}
              value={stats.users.total}
              hint={`+${stats.users.new7d} · 7g`}
            />
            <HeroStat
              label={t('admin.accepted')}
              value={stats.chats.accepted}
              hint={`${stats.chats.acceptanceRate}%`}
            />
            <HeroStat
              label={t('admin.messagesTotal')}
              value={stats.messages.total}
              hint={`+${stats.messages.last24h} · 24h`}
            />
            <HeroStat
              label={t('admin.pigeonsActive')}
              value={stats.pigeons.active}
              hint={`${stats.pigeons.adoptionRate}%`}
            />
          </View>

          {/* Trends */}
          <View style={[styles.card, styles.cardFull]}>
            <Text style={styles.cardTitle}>{t('admin.trends')}</Text>
            <Text style={styles.subLabel}>{t('admin.trendMessages')}</Text>
            <StackedBars points={stats.trends.messages} />
            <View style={styles.legendRow}>
              <LegendDot color={colors.primary} label={t('admin.legendHuman')} />
              <LegendDot color={colors.beak} label={t('admin.legendPigeon')} />
            </View>
            <Text style={[styles.subLabel, { marginTop: 8 }]}>{t('admin.trendUsers')}</Text>
            <SimpleBars points={stats.trends.users} />
            <View style={styles.legendRow}>
              <LegendDot color={colors.neck} label={t('admin.legendUsers')} />
            </View>
          </View>

          {/* Users */}
          <View style={[styles.card, cardStyle]}>
            <Text style={styles.cardTitle}>{t('admin.users')}</Text>
            <StatRow label={t('admin.usersTotal')} value={stats.users.total} />
            <StatRow label={t('admin.new24h')} value={stats.users.new24h} />
            <StatRow label={t('admin.new7d')} value={stats.users.new7d} />
            <StatRow label={t('admin.new30d')} value={stats.users.new30d} />
            <StatRow label={t('admin.active7d')} value={stats.activeUsers.d7} />
            <StatRow label={t('admin.active30d')} value={stats.activeUsers.d30} />
            <StatRow label={t('admin.receiptsOff')} value={stats.users.receiptsOff} />
          </View>

          {/* Chats */}
          <View style={[styles.card, cardStyle]}>
            <Text style={styles.cardTitle}>{t('admin.chats')}</Text>
            <StatRow label={t('admin.chatsTotal')} value={stats.chats.total} />
            <StatRow label={t('admin.accepted')} value={stats.chats.accepted} />
            <StatRow label={t('admin.pending')} value={stats.chats.pending} />
            <StatRow label={t('admin.declined')} value={stats.chats.declined} />
            <StatRow label={t('admin.activeChats7d')} value={stats.chats.active7d} />
            <StatRow label={t('admin.activeChats30d')} value={stats.chats.active30d} />
            <StatRow label={t('admin.acceptanceRate')} value={`${stats.chats.acceptanceRate}%`} />
            <StatRow label={t('admin.avgMessages')} value={stats.chats.avgMessages} />
          </View>

          {/* Messages */}
          <View style={[styles.card, twoColumns ? styles.cardHalf : undefined]}>
            <Text style={styles.cardTitle}>{t('admin.messages')}</Text>
            <StatRow label={t('admin.messagesTotal')} value={stats.messages.total} />
            <StatRow label={t('admin.human')} value={stats.messages.human} />
            <StatRow label={t('admin.pigeon')} value={stats.messages.pigeon} />
            <StatRow label={t('admin.stickersCount')} value={stats.messages.stickers} />
            <StatRow label={t('admin.replies')} value={stats.messages.replies} />
            <StatRow label={t('admin.edited')} value={stats.messages.edited} />
            <StatRow label={t('admin.ephemeral')} value={stats.messages.ephemeral} />
            <StatRow label={t('admin.removed')} value={stats.messages.removed} />
            <StatRow label={t('admin.last24h')} value={stats.messages.last24h} />
            <StatRow label={t('admin.last7d')} value={stats.messages.last7d} />
            <StatRow label={t('admin.last30d')} value={stats.messages.last30d} />
            <StatRow label={t('admin.avgLength')} value={stats.messages.avgLength} />
          </View>

          {/* Pigeons */}
          <View style={[styles.card, twoColumns ? styles.cardHalf : undefined]}>
            <Text style={styles.cardTitle}>{t('admin.pigeons')}</Text>
            <StatRow label={t('admin.pigeonsTotal')} value={stats.pigeons.total} />
            <StatRow label={t('admin.pigeonsActive')} value={stats.pigeons.active} />
            <StatRow label={t('admin.pigeonsPending')} value={stats.pigeons.pending} />
            <StatRow label={t('admin.adoptionRate')} value={`${stats.pigeons.adoptionRate}%`} />

            <Text style={styles.subLabel}>{t('admin.hunger')}</Text>
            <Text style={styles.mutedSmall}>
              {t('admin.hungerAvg', { percent: stats.pigeons.hunger.avgHunger })}
            </Text>
            <BarList
              items={stats.pigeons.hunger.bands.map((band) => ({
                key: band.key,
                label:
                  band.key === 'content'
                    ? t('admin.hungerContent')
                    : band.key === 'hungry'
                      ? t('admin.hungerHungry')
                      : t('admin.hungerDesperate'),
                count: band.count,
                color: band.key === 'content' ? colors.green : band.key === 'hungry' ? '#d08a3a' : colors.red,
              }))}
            />

            <Text style={styles.subLabel}>{t('admin.personalities')}</Text>
            <BarList
              items={stats.personalities.map((item) => ({
                key: item.key,
                label: t(`pigeon.personality.${item.key}`),
                count: item.count,
                color: colors.violet,
              }))}
            />
          </View>

          {/* Stickers */}
          <View style={[styles.card, cardStyle]}>
            <Text style={styles.cardTitle}>{t('admin.stickers')}</Text>
            {stats.stickers.every((s) => s.count === 0) ? (
              <Text style={styles.mutedSmall}>{t('admin.noStickers')}</Text>
            ) : (
              <BarList
                items={stats.stickers
                  .filter((item) => item.count > 0)
                  .map((item) => ({
                    key: item.key,
                    label: t(`sticker.${item.key}`),
                    count: item.count,
                    color: colors.beak,
                  }))}
              />
            )}
          </View>

          {/* Interactions */}
          <View style={[styles.card, cardStyle]}>
            <Text style={styles.cardTitle}>{t('admin.interactions')}</Text>
            <StatRow label={t('admin.reactions')} value={stats.interactions.reactions} />
            <StatRow label={t('admin.pins')} value={stats.interactions.pins} />
            <StatRow label={t('admin.bookmarks')} value={stats.interactions.bookmarks} />
          </View>

          {/* Safety */}
          <View style={[styles.card, twoColumns ? styles.cardHalf : undefined]}>
            <Text style={styles.cardTitle}>{t('admin.safety')}</Text>
            <StatRow label={t('admin.blocks')} value={stats.safety.blocks} />
            <StatRow label={t('admin.reportsTotal')} value={stats.safety.reportsTotal} />
            <StatRow label={t('admin.reportsOpen')} value={stats.safety.reportsOpen} />
            <StatRow label={t('admin.reportsReviewed')} value={stats.safety.reportsReviewed} />
            <StatRow label={t('admin.reportsDismissed')} value={stats.safety.reportsDismissed} />
            <Text style={styles.subLabel}>{t('admin.reportReasons')}</Text>
            <BarList
              items={stats.reportReasons.map((item) => ({
                key: item.key,
                label: t(`report.reason.${item.key}`),
                count: item.count,
                color: colors.red,
              }))}
            />
          </View>

          {/* Pigeon names */}
          <View style={[styles.card, styles.cardFull]}>
            <Text style={styles.cardTitle}>{t('admin.names')}</Text>
            {stats.pigeons.names.length === 0 ? (
              <Text style={styles.mutedSmall}>{t('admin.noNames')}</Text>
            ) : (
              <View style={styles.namesWrap}>
                {stats.pigeons.names.map((name) => (
                  <View key={name} style={styles.nameChip}>
                    <Text style={styles.nameChipText}>{name}</Text>
                  </View>
                ))}
              </View>
            )}
          </View>
        </ScrollView>
      )}
    </Screen>
  );
}

function HeroStat({ label, value, hint }: { label: string; value: number; hint: string }) {
  return (
    <View style={styles.heroStat}>
      <Text style={styles.heroValue}>{value}</Text>
      <Text style={styles.heroLabel} numberOfLines={1}>
        {label}
      </Text>
      <Text style={styles.heroHint}>{hint}</Text>
    </View>
  );
}

function StatRow({ label, value }: { label: string; value: number | string }) {
  return (
    <View style={styles.statRow}>
      <Text style={styles.statLabel}>{label}</Text>
      <Text style={styles.statValue}>{value}</Text>
    </View>
  );
}

function BarList({
  items,
}: {
  items: { key: string; label: string; count: number; color: string }[];
}) {
  const max = Math.max(1, ...items.map((item) => item.count));
  return (
    <View style={{ gap: 6 }}>
      {items.map((item) => (
        <View key={item.key} style={styles.barRow}>
          <Text style={styles.barLabel} numberOfLines={1}>
            {item.label}
          </Text>
          <View style={styles.barTrack}>
            <View
              style={[
                styles.barFill,
                { width: `${Math.round((item.count / max) * 100)}%`, backgroundColor: item.color },
              ]}
            />
          </View>
          <Text style={styles.barCount}>{item.count}</Text>
        </View>
      ))}
    </View>
  );
}

function StackedBars({ points }: { points: AdminStats['trends']['messages'] }) {
  const max = Math.max(1, ...points.map((p) => p.total));
  return (
    <View style={styles.chart}>
      {points.map((point) => {
        const humanHeight = (point.human / max) * 100;
        const pigeonHeight = (point.pigeon / max) * 100;
        return (
          <View key={point.date} style={styles.chartCol}>
            <View style={styles.chartBarArea}>
              {point.pigeon > 0 ? (
                <View
                  style={[
                    styles.chartSegment,
                    { height: `${pigeonHeight}%`, backgroundColor: colors.beak, borderTopLeftRadius: 4, borderTopRightRadius: 4 },
                  ]}
                />
              ) : null}
              {point.human > 0 ? (
                <View
                  style={[
                    styles.chartSegment,
                    {
                      height: `${humanHeight}%`,
                      backgroundColor: colors.primary,
                      borderTopLeftRadius: point.pigeon > 0 ? 0 : 4,
                      borderTopRightRadius: point.pigeon > 0 ? 0 : 4,
                    },
                  ]}
                />
              ) : null}
            </View>
            <Text style={styles.chartDay}>{point.date.slice(8)}</Text>
          </View>
        );
      })}
    </View>
  );
}

function SimpleBars({ points }: { points: { date: string; count: number }[] }) {
  const max = Math.max(1, ...points.map((p) => p.count));
  return (
    <View style={styles.chart}>
      {points.map((point) => (
        <View key={point.date} style={styles.chartCol}>
          <View style={styles.chartBarArea}>
            {point.count > 0 ? (
              <View
                style={[
                  styles.chartSegment,
                  {
                    height: `${(point.count / max) * 100}%`,
                    backgroundColor: colors.neck,
                    borderTopLeftRadius: 4,
                    borderTopRightRadius: 4,
                  },
                ]}
              />
            ) : null}
          </View>
          <Text style={styles.chartDay}>{point.date.slice(8)}</Text>
        </View>
      ))}
    </View>
  );
}

function LegendDot({ color, label }: { color: string; label: string }) {
  return (
    <View style={styles.legendItem}>
      <View style={[styles.legendDot, { backgroundColor: color }]} />
      <Text style={styles.legendText}>{label}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 6,
    paddingVertical: 8,
    backgroundColor: colors.surface,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  headerBtn: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center', borderRadius: 20 },
  headerEyebrow: {
    fontFamily: fonts.mono,
    fontSize: 10,
    color: colors.muted,
    textTransform: 'uppercase',
    letterSpacing: 0.6,
  },
  headerTitle: { fontFamily: fonts.display, fontSize: 17, color: colors.textStrong },
  centered: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 12, padding: 24 },
  errorTitle: { fontFamily: fonts.semibold, fontSize: 17, color: colors.textStrong, textAlign: 'center' },
  mutedText: { fontFamily: fonts.regular, fontSize: 14, color: colors.muted, textAlign: 'center', lineHeight: 20, maxWidth: 340 },
  mutedSmall: { fontFamily: fonts.regular, fontSize: 12.5, color: colors.muted, lineHeight: 18 },
  scroll: { padding: 14, paddingBottom: 40, flexDirection: 'row', flexWrap: 'wrap', gap: 12, alignItems: 'flex-start' },
  subtitle: { width: '100%', fontFamily: fonts.regular, fontSize: 12.5, color: colors.muted, lineHeight: 18 },
  updated: { width: '100%', marginTop: -8, fontFamily: fonts.mono, fontSize: 11, color: colors.faint },
  inlineError: { width: '100%', fontFamily: fonts.medium, fontSize: 12.5, color: colors.red },
  heroRow: { width: '100%', flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  heroStat: {
    flexGrow: 1,
    flexBasis: '45%',
    backgroundColor: colors.primarySoft,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: '#d3e0ea',
    paddingVertical: 12,
    paddingHorizontal: 14,
  },
  heroValue: { fontFamily: fonts.displayBold, fontSize: 26, color: colors.primaryDeep, letterSpacing: -0.3 },
  heroLabel: { fontFamily: fonts.medium, fontSize: 13, color: colors.textStrong, marginTop: 2 },
  heroHint: { fontFamily: fonts.mono, fontSize: 11, color: colors.muted, marginTop: 2 },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.xl,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 14,
    gap: 7,
    ...shadow.sm,
  },
  cardHalf: { flexGrow: 1, flexBasis: '47%' },
  cardFull: { width: '100%' },
  cardTitle: { fontFamily: fonts.display, fontSize: 16, color: colors.textStrong, marginBottom: 2 },
  subLabel: {
    fontFamily: fonts.mono,
    fontSize: 10.5,
    color: colors.muted,
    textTransform: 'uppercase',
    letterSpacing: 0.6,
    marginTop: 8,
  },
  statRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  statLabel: { fontFamily: fonts.regular, fontSize: 13.5, color: colors.text, flex: 1 },
  statValue: { fontFamily: fonts.semibold, fontSize: 13.5, color: colors.textStrong },
  legendRow: { flexDirection: 'row', gap: 14, marginTop: 4, flexWrap: 'wrap' },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  legendDot: { width: 9, height: 9, borderRadius: 5 },
  legendText: { fontFamily: fonts.medium, fontSize: 12, color: colors.muted },
  barRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  barLabel: { width: 108, fontFamily: fonts.regular, fontSize: 12.5, color: colors.text },
  barTrack: { flex: 1, height: 8, borderRadius: 999, backgroundColor: colors.surface3, overflow: 'hidden' },
  barFill: { height: '100%', borderRadius: 999, minWidth: 2 },
  barCount: { fontFamily: fonts.mono, fontSize: 11.5, color: colors.textStrong, width: 34, textAlign: 'right' },
  chart: { flexDirection: 'row', alignItems: 'flex-end', gap: 4, height: 130, marginTop: 4 },
  chartCol: { flex: 1, alignItems: 'center', gap: 4, height: '100%' },
  chartBarArea: {
    flex: 1,
    width: '100%',
    justifyContent: 'flex-end',
    alignItems: 'stretch',
    backgroundColor: colors.surface2,
    borderRadius: 4,
    overflow: 'hidden',
  },
  chartSegment: { width: '100%' },
  chartDay: { fontFamily: fonts.mono, fontSize: 9.5, color: colors.faint },
  namesWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  nameChip: {
    backgroundColor: colors.woodPale,
    borderWidth: 1,
    borderColor: colors.woodSoft,
    borderRadius: radius.full,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  nameChipText: { fontFamily: fonts.medium, fontSize: 12.5, color: colors.woodStrong },
});
