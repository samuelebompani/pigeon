import React, { useCallback, useState, type ReactNode } from 'react';
import {
  ActivityIndicator,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import type { AdminStats } from '@pigeon/shared';
import { Screen } from '../../src/components/Screen';
import { Button } from '../../src/components/Button';
import { api } from '../../src/api';
import { useAuth } from '../../src/auth';
import { useErrorText, useI18n } from '../../src/i18n';
import {
  colors,
  fonts,
  radius,
  shadow,
  PIGEON_COLOR_SWATCH,
  PIGEON_EYE_SWATCH,
} from '../../src/theme';
import { formatTime } from '../../src/format';

type IconName = React.ComponentProps<typeof Ionicons>['name'];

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

const HUNGER_COLORS = ['#4b9a6b', '#7da65c', '#d08a3a', '#c96945', colors.red];

const STAGE_COLORS: Record<string, string> = {
  baby: '#d99a3a',
  young: '#5f8a5a',
  adult: colors.primary,
  elder: colors.violet,
};

type AdminTab = 'overview' | 'pigeons' | 'people' | 'safety';

export default function AdminScreen() {
  const router = useRouter();
  const { session } = useAuth();
  const { t } = useI18n();
  const errorText = useErrorText();
  const { width } = useWindowDimensions();
  const isAdmin = Boolean(session?.user.isAdmin);
  const twoColumns = width >= 700;
  const fourColumns = width >= 640;

  const [stats, setStats] = useState<AdminStats | null>(null);
  const [tab, setTab] = useState<AdminTab>('overview');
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
  const tabs: { key: AdminTab; label: string; icon: IconName }[] = [
    { key: 'overview', label: t('admin.tabOverview'), icon: 'stats-chart-outline' },
    { key: 'pigeons', label: t('admin.tabPigeons'), icon: 'paw-outline' },
    { key: 'people', label: t('admin.tabPeople'), icon: 'people-outline' },
    { key: 'safety', label: t('admin.tabSafety'), icon: 'shield-checkmark-outline' },
  ];

  return (
    <Screen maxWidth={960} tone="clear" edges={['top', 'left', 'right', 'bottom']}>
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
          key={tab}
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
          {/* Intro */}
          <View style={styles.intro}>
            <View style={{ flex: 1, gap: 4 }}>
              <Text style={styles.subtitle}>{t('admin.subtitle')}</Text>
              <Text style={styles.updated}>
                {t('admin.updatedAt', { time: formatTime(stats.generatedAt) })}
              </Text>
            </View>
            <View style={styles.anonymousBadge}>
              <Ionicons name="shield-checkmark-outline" size={13} color={colors.greenStrong} />
              <Text style={styles.anonymousBadgeText}>{t('admin.anonymousBadge')}</Text>
            </View>
          </View>
          {error ? <Text style={styles.inlineError}>{error}</Text> : null}

          {/* Tabs */}
          <View style={styles.tabs}>
            {tabs.map((item) => {
              const active = tab === item.key;
              return (
                <Pressable
                  key={item.key}
                  onPress={() => setTab(item.key)}
                  style={[styles.tab, active ? styles.tabActive : null]}
                  accessibilityRole="button"
                  accessibilityState={{ selected: active }}
                >
                  <Ionicons name={item.icon} size={15} color={active ? colors.white : colors.primaryDeep} />
                  <Text style={[styles.tabText, active ? styles.tabTextActive : null]}>{item.label}</Text>
                </Pressable>
              );
            })}
          </View>

          {tab === 'overview' ? (
            <>
              {/* Hero summary */}
              <View style={styles.heroRow}>
                <HeroStat
                  icon="people-outline"
                  tint={colors.primary}
                  bg={colors.primarySoft}
                  label={t('admin.usersTotal')}
                  value={stats.users.total}
                  hint={`+${stats.users.new7d} · 7g`}
                />
                <HeroStat
                  icon="chatbubbles-outline"
                  tint={colors.greenStrong}
                  bg={colors.greenSoft}
                  label={t('admin.accepted')}
                  value={stats.chats.accepted}
                  hint={`${stats.chats.acceptanceRate}%`}
                />
                <HeroStat
                  icon="chatbubble-ellipses-outline"
                  tint={colors.beakDeep}
                  bg={colors.beakSoft}
                  label={t('admin.messagesTotal')}
                  value={stats.messages.total}
                  hint={`+${stats.messages.last24h} · 24h`}
                />
                <HeroStat
                  icon="paw-outline"
                  tint={colors.woodStrong}
                  bg={colors.woodPale}
                  label={t('admin.pigeonsTotal')}
                  value={stats.pigeons.total}
                  hint={`+${stats.pigeons.new7d} · 7g`}
                />
              </View>

              {/* Trends */}
              <Card icon="trending-up-outline" title={t('admin.trends')} style={styles.cardFull}>
                <Text style={styles.subLabel}>{t('admin.trendMessages')}</Text>
                <StackedBars points={stats.trends.messages} />
                <View style={styles.legendRow}>
                  <LegendDot color={colors.primary} label={t('admin.legendHuman')} />
                  <LegendDot color={colors.beak} label={t('admin.legendPigeon')} />
                </View>
                <View style={[styles.trendSplit, twoColumns ? styles.trendSplitRow : null]}>
                  <View style={styles.trendHalf}>
                    <Text style={styles.subLabel}>{t('admin.trendPigeons')}</Text>
                    <SimpleBars points={stats.trends.pigeons} color={colors.wood} height={92} />
                  </View>
                  <View style={styles.trendHalf}>
                    <Text style={styles.subLabel}>{t('admin.trendUsers')}</Text>
                    <SimpleBars points={stats.trends.users} color={colors.neck} height={92} />
                  </View>
                </View>
              </Card>

              {/* Pigeon registry quick summary */}
              <Card icon="paw-outline" title={t('admin.pigeonsTrackedTitle')} style={styles.cardFull}>
                <View style={styles.pigeonBanner}>
                  <View style={styles.pigeonBannerMain}>
                    <View style={styles.pigeonBannerIcon}>
                      <Text style={styles.pigeonBannerEmoji}>🕊️</Text>
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.pigeonBannerValue}>{stats.pigeons.total}</Text>
                      <Text style={styles.pigeonBannerLabel}>{t('admin.pigeonsTotal')}</Text>
                    </View>
                  </View>
                  <View style={styles.pigeonBannerSide}>
                    <Text style={styles.pigeonBannerPct}>{stats.pigeons.adoptionRate}%</Text>
                    <Text style={styles.pigeonBannerLabel}>{t('admin.adoptionRate')}</Text>
                  </View>
                </View>
                <StatGrid
                  columns={fourColumns ? 4 : 2}
                  items={[
                    { label: t('admin.pigeonsActive'), value: stats.pigeons.active },
                    { label: t('admin.pigeonsAdopted'), value: stats.pigeons.adopted },
                    { label: t('admin.pigeonsInDovecote'), value: stats.pigeons.dovecote },
                    { label: t('admin.pigeonsReserved'), value: stats.pigeons.reserved },
                  ]}
                />
                <Text style={styles.mutedSmall}>{t('admin.pigeonsTrackedBody')}</Text>
              </Card>
            </>
          ) : null}

          {tab === 'pigeons' ? (
            <>
              {/* Registry summary */}
              <Card icon="paw-outline" title={t('admin.pigeonsTrackedTitle')} style={styles.cardFull}>
                <View style={styles.pigeonBanner}>
                  <View style={styles.pigeonBannerMain}>
                    <View style={styles.pigeonBannerIcon}>
                      <Text style={styles.pigeonBannerEmoji}>🕊️</Text>
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.pigeonBannerValue}>{stats.pigeons.total}</Text>
                      <Text style={styles.pigeonBannerLabel}>{t('admin.pigeonsTotal')}</Text>
                    </View>
                  </View>
                  <View style={styles.pigeonBannerSide}>
                    <Text style={styles.pigeonBannerPct}>{stats.pigeons.adoptionRate}%</Text>
                    <Text style={styles.pigeonBannerLabel}>{t('admin.adoptionRate')}</Text>
                  </View>
                </View>
                <Text style={styles.mutedSmall}>{t('admin.pigeonsTrackedBody')}</Text>
                <StatGrid
                  columns={fourColumns ? 4 : 2}
                  items={[
                    { label: t('admin.pigeonsActive'), value: stats.pigeons.active },
                    { label: t('admin.pigeonsAdopted'), value: stats.pigeons.adopted },
                    { label: t('admin.pigeonsInDovecote'), value: stats.pigeons.dovecote },
                    { label: t('admin.pigeonsReserved'), value: stats.pigeons.reserved },
                    { label: t('admin.pigeonsReturned'), value: stats.pigeons.returned },
                    { label: t('admin.pigeonsAdoptions'), value: stats.pigeons.adoptions },
                    { label: t('admin.pigeonsPending'), value: stats.pigeons.pending },
                    { label: t('admin.pigeonsNew7d'), value: stats.pigeons.new7d },
                    { label: t('admin.pigeonsNew30d'), value: stats.pigeons.new30d },
                    { label: t('admin.pigeonsAvgAge'), value: stats.pigeons.avgAgeDays },
                    { label: t('admin.pigeonsWithoutPigeon'), value: stats.pigeons.withoutPigeon },
                    { label: t('admin.pigeonsCoverage'), value: `${stats.pigeons.accessories.coverageRate}%` },
                  ]}
                />
              </Card>

              {/* Hunger */}
              <Card icon="flame-outline" title={t('admin.hunger')} style={cardStyle}>
                <View style={styles.gauge}>
                  <View style={styles.gaugeHead}>
                    <Text style={styles.gaugeValue}>{stats.pigeons.hunger.avgHunger}%</Text>
                    <Text style={styles.mutedSmall}>
                      {t('admin.hungerAvg', { percent: stats.pigeons.hunger.avgHunger })}
                    </Text>
                  </View>
                  <View style={styles.gaugeTrack}>
                    <View
                      style={[
                        styles.gaugeFill,
                        {
                          width: `${stats.pigeons.hunger.avgHunger}%`,
                          backgroundColor:
                            stats.pigeons.hunger.avgHunger >= 80
                              ? colors.red
                              : stats.pigeons.hunger.avgHunger >= 40
                                ? '#d08a3a'
                                : colors.green,
                        },
                      ]}
                    />
                  </View>
                </View>
                <StatGrid
                  columns={2}
                  items={[
                    { label: t('admin.hungerMin'), value: `${stats.pigeons.hunger.minHunger}%` },
                    { label: t('admin.hungerMax'), value: `${stats.pigeons.hunger.maxHunger}%` },
                  ]}
                />
                <Text style={styles.subLabel}>{t('admin.hunger')}</Text>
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
                <Text style={styles.subLabel}>{t('admin.hungerDistribution')}</Text>
                <BarList
                  items={stats.pigeons.hunger.histogram.map((bucket, index) => ({
                    key: bucket.key,
                    label: `${bucket.key.replace('-', '–')}%`,
                    count: bucket.count,
                    color: HUNGER_COLORS[index] ?? colors.green,
                  }))}
                />
              </Card>

              {/* Activity */}
              <Card icon="fitness-outline" title={t('admin.pigeonsActivity')} style={cardStyle}>
                <StatGrid
                  columns={2}
                  items={[
                    { label: t('admin.pigeonsSpoke24h'), value: stats.pigeons.activity.spoke24h },
                    { label: t('admin.pigeonsSpoke7d'), value: stats.pigeons.activity.spoke7d },
                    { label: t('admin.pigeonsNeverSpoke'), value: stats.pigeons.activity.neverSpoke },
                    { label: t('admin.pigeonsMessages'), value: stats.pigeons.activity.messages },
                    { label: t('admin.pigeonsMessagesPerPigeon'), value: stats.pigeons.activity.avgMessagesPerPigeon },
                  ]}
                />
                <Text style={styles.subLabel}>{t('admin.messages')}</Text>
                <StatRow label={t('admin.pigeon')} value={stats.messages.pigeon} />
                <StatRow label={t('admin.stickersCount')} value={stats.messages.stickers} />
              </Card>

              {/* Life stages */}
              <Card icon="git-branch-outline" title={t('admin.pigeonsStages')} style={cardStyle}>
                <BarList
                  items={stats.pigeons.stages.map((item) => ({
                    key: item.key,
                    label: t(`pigeon.stage.${item.key}`),
                    count: item.count,
                    color: STAGE_COLORS[item.key] ?? colors.primary,
                    leading: (
                      <View style={[styles.swatch, { backgroundColor: STAGE_COLORS[item.key] ?? colors.primary }]} />
                    ),
                  }))}
                  emptyText={t('admin.pigeonsNoData')}
                />
              </Card>

              {/* Personality */}
              <Card icon="happy-outline" title={t('admin.pigeonsPersonalities')} style={cardStyle}>
                <BarList
                  items={stats.personalities.map((item) => ({
                    key: item.key,
                    label: t(`pigeon.personality.${item.key}`),
                    count: item.count,
                    color: colors.violet,
                  }))}
                  emptyText={t('admin.pigeonsNoData')}
                />
              </Card>

              {/* Plumage */}
              <Card icon="color-palette-outline" title={t('admin.pigeonsColors')} style={cardStyle}>
                <BarList
                  items={stats.pigeons.colors.map((item) => ({
                    key: item.key,
                    label: t(`pip.color.${item.key}`),
                    count: item.count,
                    color: PIGEON_COLOR_SWATCH[item.key] ?? colors.primary,
                    leading: (
                      <View
                        style={[
                          styles.swatch,
                          { backgroundColor: PIGEON_COLOR_SWATCH[item.key] ?? colors.surface3 },
                        ]}
                      />
                    ),
                  }))}
                  emptyText={t('admin.pigeonsNoData')}
                />
              </Card>

              {/* Eyes */}
              <Card icon="eye-outline" title={t('admin.pigeonsEyes')} style={cardStyle}>
                <BarList
                  items={stats.pigeons.eyes.map((item) => ({
                    key: item.key,
                    label: item.key === 'default' ? t('pigeon.styleEyesDefault') : t(`pip.eye.${item.key}`),
                    count: item.count,
                    color: item.key === 'default' ? colors.primary : PIGEON_EYE_SWATCH[item.key] ?? colors.primary,
                    leading: (
                      <View
                        style={[
                          styles.swatch,
                          {
                            backgroundColor:
                              item.key === 'default' ? colors.surface3 : PIGEON_EYE_SWATCH[item.key] ?? colors.surface3,
                          },
                        ]}
                      />
                    ),
                  }))}
                  emptyText={t('admin.pigeonsNoData')}
                />
              </Card>

              {/* Food */}
              <Card icon="restaurant-outline" title={t('admin.pigeonsFoods')} style={cardStyle}>
                <BarList
                  items={stats.pigeons.foods.map((item) => ({
                    key: item.key,
                    label: t(`pip.food.${item.key}`),
                    count: item.count,
                    color: colors.beak,
                    leading: <Text style={styles.barEmoji}>{FOOD_EMOJI[item.key] ?? '🍽️'}</Text>,
                  }))}
                  emptyText={t('admin.pigeonsNoData')}
                />
              </Card>

              {/* Accessories */}
              <Card icon="shirt-outline" title={t('admin.pigeonsAccessories')} style={cardStyle}>
                <StatGrid
                  columns={2}
                  items={[
                    { label: t('admin.pigeonsCoverage'), value: `${stats.pigeons.accessories.coverageRate}%` },
                    { label: t('admin.pigeonsAccessoriesAvg'), value: stats.pigeons.accessories.avgPerPigeon },
                  ]}
                />
                <Text style={styles.subLabel}>{t('admin.pigeonsAccessoriesPopular')}</Text>
                <BarList
                  items={stats.pigeons.accessories.popular.map((item) => ({
                    key: item.key,
                    label: t(`pip.acc.${item.key}`),
                    count: item.count,
                    color: colors.violet,
                  }))}
                  emptyText={t('admin.pigeonsNoAccessories')}
                />
              </Card>

              {/* Pigeon names */}
              <Card icon="sparkles-outline" title={t('admin.names')} style={styles.cardFull}>
                {stats.pigeons.names.length === 0 ? (
                  <Text style={styles.mutedSmall}>{t('admin.noNames')}</Text>
                ) : (
                  <>
                    <Text style={styles.mutedSmall}>
                      {t('admin.pigeonsNamesCount', { count: stats.pigeons.names.length })}
                    </Text>
                    <View style={styles.namesWrap}>
                      {stats.pigeons.names.map((name) => (
                        <View key={name} style={styles.nameChip}>
                          <Text style={styles.nameChipText}>{name}</Text>
                        </View>
                      ))}
                    </View>
                  </>
                )}
              </Card>
            </>
          ) : null}

          {tab === 'people' ? (
            <>
              {/* Users */}
              <Card icon="people-outline" title={t('admin.users')} style={cardStyle}>
                <StatGrid
                  columns={2}
                  items={[
                    { label: t('admin.usersTotal'), value: stats.users.total },
                    { label: t('admin.new24h'), value: stats.users.new24h },
                    { label: t('admin.new7d'), value: stats.users.new7d },
                    { label: t('admin.new30d'), value: stats.users.new30d },
                    { label: t('admin.active7d'), value: stats.activeUsers.d7 },
                    { label: t('admin.active30d'), value: stats.activeUsers.d30 },
                    { label: t('admin.receiptsOff'), value: stats.users.receiptsOff },
                  ]}
                />
              </Card>

              {/* Chats */}
              <Card icon="chatbubbles-outline" title={t('admin.chats')} style={cardStyle}>
                <StatGrid
                  columns={2}
                  items={[
                    { label: t('admin.chatsTotal'), value: stats.chats.total },
                    { label: t('admin.accepted'), value: stats.chats.accepted },
                    { label: t('admin.pending'), value: stats.chats.pending },
                    { label: t('admin.declined'), value: stats.chats.declined },
                    { label: t('admin.activeChats7d'), value: stats.chats.active7d },
                    { label: t('admin.activeChats30d'), value: stats.chats.active30d },
                    { label: t('admin.acceptanceRate'), value: `${stats.chats.acceptanceRate}%` },
                    { label: t('admin.avgMessages'), value: stats.chats.avgMessages },
                  ]}
                />
              </Card>

              {/* Messages */}
              <Card icon="chatbubble-ellipses-outline" title={t('admin.messages')} style={styles.cardFull}>
                <StatGrid
                  columns={fourColumns ? 4 : 2}
                  items={[
                    { label: t('admin.messagesTotal'), value: stats.messages.total },
                    { label: t('admin.human'), value: stats.messages.human },
                    { label: t('admin.pigeon'), value: stats.messages.pigeon },
                    { label: t('admin.stickersCount'), value: stats.messages.stickers },
                    { label: t('admin.replies'), value: stats.messages.replies },
                    { label: t('admin.edited'), value: stats.messages.edited },
                    { label: t('admin.ephemeral'), value: stats.messages.ephemeral },
                    { label: t('admin.removed'), value: stats.messages.removed },
                    { label: t('admin.last24h'), value: stats.messages.last24h },
                    { label: t('admin.last7d'), value: stats.messages.last7d },
                    { label: t('admin.last30d'), value: stats.messages.last30d },
                    { label: t('admin.avgLength'), value: stats.messages.avgLength },
                  ]}
                />
              </Card>
            </>
          ) : null}

          {tab === 'safety' ? (
            <>
              {/* Stickers */}
              <Card icon="sparkles-outline" title={t('admin.stickers')} style={cardStyle}>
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
              </Card>

              {/* Interactions */}
              <Card icon="heart-outline" title={t('admin.interactions')} style={cardStyle}>
                <StatGrid
                  columns={2}
                  items={[
                    { label: t('admin.reactions'), value: stats.interactions.reactions },
                    { label: t('admin.pins'), value: stats.interactions.pins },
                    { label: t('admin.bookmarks'), value: stats.interactions.bookmarks },
                  ]}
                />
              </Card>

              {/* Safety */}
              <Card icon="shield-checkmark-outline" title={t('admin.safety')} style={styles.cardFull}>
                <StatGrid
                  columns={fourColumns ? 5 : 2}
                  items={[
                    { label: t('admin.blocks'), value: stats.safety.blocks },
                    { label: t('admin.reportsTotal'), value: stats.safety.reportsTotal },
                    { label: t('admin.reportsOpen'), value: stats.safety.reportsOpen },
                    { label: t('admin.reportsReviewed'), value: stats.safety.reportsReviewed },
                    { label: t('admin.reportsDismissed'), value: stats.safety.reportsDismissed },
                  ]}
                />
                <Text style={styles.subLabel}>{t('admin.reportReasons')}</Text>
                <BarList
                  items={stats.reportReasons.map((item) => ({
                    key: item.key,
                    label: t(`report.reason.${item.key}`),
                    count: item.count,
                    color: colors.red,
                  }))}
                />
              </Card>
            </>
          ) : null}
        </ScrollView>
      )}
    </Screen>
  );
}

function HeroStat({
  icon,
  label,
  value,
  hint,
  tint,
  bg,
}: {
  icon: IconName;
  label: string;
  value: number;
  hint: string;
  tint: string;
  bg: string;
}) {
  return (
    <View style={[styles.heroStat, { backgroundColor: bg, borderColor: `${tint}33` }]}>
      <View style={styles.heroTop}>
        <View style={[styles.heroIcon, { backgroundColor: `${tint}1f` }]}>
          <Ionicons name={icon} size={16} color={tint} />
        </View>
        <Text style={[styles.heroHint, { color: tint }]} numberOfLines={1}>
          {hint}
        </Text>
      </View>
      <Text style={styles.heroValue}>{value}</Text>
      <Text style={styles.heroLabel} numberOfLines={1}>
        {label}
      </Text>
    </View>
  );
}

function SectionHeader({ icon, title }: { icon: IconName; title: string }) {
  return (
    <View style={styles.sectionHeader}>
      <View style={styles.sectionIcon}>
        <Ionicons name={icon} size={15} color={colors.primaryDeep} />
      </View>
      <Text style={styles.sectionTitle}>{title}</Text>
      <View style={styles.sectionLine} />
    </View>
  );
}

function Card({
  title,
  icon,
  style,
  children,
}: {
  title: string;
  icon?: IconName;
  style?: StyleProp<ViewStyle>;
  children: ReactNode;
}) {
  return (
    <View style={[styles.card, style]}>
      <View style={styles.cardHead}>
        {icon ? (
          <View style={styles.cardIcon}>
            <Ionicons name={icon} size={14} color={colors.primaryDeep} />
          </View>
        ) : null}
        <Text style={styles.cardTitle}>{title}</Text>
      </View>
      {children}
    </View>
  );
}

function StatGrid({
  items,
  columns = 2,
}: {
  items: { label: string; value: number | string }[];
  columns?: number;
}) {
  const basis = columns >= 5 ? '17%' : columns === 4 ? '22%' : columns === 3 ? '30%' : '46%';
  return (
    <View style={styles.statGrid}>
      {items.map((item) => (
        <View key={item.label} style={[styles.tile, { flexBasis: basis }]}>
          <Text style={styles.tileValue} numberOfLines={1} adjustsFontSizeToFit>
            {item.value}
          </Text>
          <Text style={styles.tileLabel} numberOfLines={2}>
            {item.label}
          </Text>
        </View>
      ))}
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
  emptyText,
}: {
  items: { key: string; label: string; count: number; color: string; leading?: ReactNode }[];
  emptyText?: string;
}) {
  const visible = items.filter((item) => item.count > 0);
  if (visible.length === 0) {
    return emptyText ? <Text style={styles.mutedSmall}>{emptyText}</Text> : null;
  }
  const max = Math.max(1, ...visible.map((item) => item.count));
  return (
    <View style={{ gap: 6 }}>
      {visible.map((item) => (
        <View key={item.key} style={styles.barRow}>
          {item.leading}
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

function SimpleBars({
  points,
  color = colors.neck,
  height = 120,
}: {
  points: { date: string; count: number }[];
  color?: string;
  height?: number;
}) {
  const max = Math.max(1, ...points.map((p) => p.count));
  return (
    <View style={[styles.chart, { height }]}>
      {points.map((point) => (
        <View key={point.date} style={styles.chartCol}>
          <View style={styles.chartBarArea}>
            {point.count > 0 ? (
              <View
                style={[
                  styles.chartSegment,
                  {
                    height: `${(point.count / max) * 100}%`,
                    backgroundColor: color,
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
  scroll: { padding: 14, paddingBottom: 44, flexDirection: 'row', flexWrap: 'wrap', gap: 12, alignItems: 'flex-start' },
  intro: { width: '100%', flexDirection: 'row', alignItems: 'flex-start', gap: 10 },
  subtitle: { fontFamily: fonts.regular, fontSize: 12.5, color: colors.muted, lineHeight: 18 },
  updated: { fontFamily: fonts.mono, fontSize: 10.5, color: colors.faint },
  anonymousBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: colors.greenSoft,
    borderRadius: radius.full,
    borderWidth: 1,
    borderColor: `${colors.green}33`,
    paddingHorizontal: 9,
    paddingVertical: 5,
  },
  anonymousBadgeText: { fontFamily: fonts.semibold, fontSize: 11, color: colors.greenStrong },
  inlineError: { width: '100%', fontFamily: fonts.medium, fontSize: 12.5, color: colors.red },
  tabs: { width: '100%', flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 2 },
  tab: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.full,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  tabActive: { backgroundColor: colors.primary, borderColor: colors.primary },
  tabText: { fontFamily: fonts.semibold, fontSize: 12.5, color: colors.text },
  tabTextActive: { color: colors.white },
  heroRow: { width: '100%', flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  heroStat: {
    flexGrow: 1,
    flexBasis: '45%',
    borderRadius: radius.lg,
    borderWidth: 1,
    paddingVertical: 12,
    paddingHorizontal: 13,
    gap: 4,
  },
  heroTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 6 },
  heroIcon: {
    width: 28,
    height: 28,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  heroValue: { fontFamily: fonts.displayBold, fontSize: 27, color: colors.textStrong, letterSpacing: -0.4 },
  heroLabel: { fontFamily: fonts.medium, fontSize: 12.5, color: colors.textStrong },
  heroHint: { fontFamily: fonts.mono, fontSize: 10.5 },
  sectionHeader: {
    width: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 8,
  },
  sectionIcon: {
    width: 26,
    height: 26,
    borderRadius: 13,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.primarySoft,
  },
  sectionTitle: {
    fontFamily: fonts.display,
    fontSize: 16,
    color: colors.textStrong,
    letterSpacing: -0.2,
  },
  sectionLine: { flex: 1, height: 1, backgroundColor: colors.border },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.xl,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 14,
    gap: 8,
    ...shadow.sm,
  },
  cardHalf: { flexGrow: 1, flexBasis: '47%' },
  cardFull: { width: '100%' },
  cardHead: { flexDirection: 'row', alignItems: 'center', gap: 7, marginBottom: 2 },
  cardIcon: {
    width: 24,
    height: 24,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.primarySoft,
  },
  cardTitle: { fontFamily: fonts.display, fontSize: 15.5, color: colors.textStrong, letterSpacing: -0.2 },
  subLabel: {
    fontFamily: fonts.mono,
    fontSize: 10,
    color: colors.muted,
    textTransform: 'uppercase',
    letterSpacing: 0.6,
    marginTop: 6,
  },
  statGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  tile: {
    flexGrow: 1,
    backgroundColor: colors.surface2,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    paddingVertical: 9,
    paddingHorizontal: 10,
    gap: 2,
  },
  tileValue: { fontFamily: fonts.displayBold, fontSize: 19, color: colors.textStrong, letterSpacing: -0.3 },
  tileLabel: { fontFamily: fonts.regular, fontSize: 11, color: colors.muted, lineHeight: 15 },
  statRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  statLabel: { fontFamily: fonts.regular, fontSize: 13.5, color: colors.text, flex: 1 },
  statValue: { fontFamily: fonts.semibold, fontSize: 13.5, color: colors.textStrong },
  pigeonBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: colors.woodPale,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.woodSoft,
    padding: 12,
  },
  pigeonBannerMain: { flexDirection: 'row', alignItems: 'center', gap: 10, flex: 1 },
  pigeonBannerIcon: {
    width: 42,
    height: 42,
    borderRadius: 21,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.woodSoft,
  },
  pigeonBannerEmoji: { fontSize: 22 },
  pigeonBannerValue: { fontFamily: fonts.displayBold, fontSize: 26, color: colors.woodStrong, letterSpacing: -0.4 },
  pigeonBannerSide: {
    alignItems: 'flex-end',
    paddingLeft: 12,
    borderLeftWidth: 1,
    borderLeftColor: colors.woodSoft,
  },
  pigeonBannerPct: { fontFamily: fonts.displayBold, fontSize: 20, color: colors.woodStrong },
  pigeonBannerLabel: { fontFamily: fonts.mono, fontSize: 10, color: colors.wood, textTransform: 'uppercase', letterSpacing: 0.5 },
  gauge: { gap: 6 },
  gaugeHead: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', gap: 8 },
  gaugeValue: { fontFamily: fonts.displayBold, fontSize: 24, color: colors.textStrong, letterSpacing: -0.3 },
  gaugeTrack: { height: 10, borderRadius: 999, backgroundColor: colors.surface3, overflow: 'hidden' },
  gaugeFill: { height: '100%', borderRadius: 999, minWidth: 3 },
  legendRow: { flexDirection: 'row', gap: 14, marginTop: 4, flexWrap: 'wrap' },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  legendDot: { width: 9, height: 9, borderRadius: 5 },
  legendText: { fontFamily: fonts.medium, fontSize: 12, color: colors.muted },
  trendSplit: { flexDirection: 'column', gap: 4, marginTop: 4 },
  trendSplitRow: { flexDirection: 'row', gap: 14 },
  trendHalf: { flex: 1, minWidth: 0 },
  barRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  swatch: { width: 10, height: 10, borderRadius: 5, borderWidth: 1, borderColor: colors.border },
  barEmoji: { fontSize: 13, width: 17 },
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
