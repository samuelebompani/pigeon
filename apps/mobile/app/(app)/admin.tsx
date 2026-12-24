import React, { useCallback, useState, type ReactNode } from 'react';
import {
  ActivityIndicator,
  Pressable,
  RefreshControl,
  ScrollView,
  Text,
  View,
  useWindowDimensions,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { goBack } from '../../src/navigation';
import { Ionicons } from '@expo/vector-icons';
import type { AdminStats } from '@pigeon/shared';
import { Button, Header, IconButton, Screen, Segmented } from '../../src/ui';
import { account, type AdminStatsV2 } from '../../src/settings/account';
import { formatBytes } from '../../src/settings/logic';
import { ServerBanner, ServerPanel, useServerStatus } from '../../src/settings/ServerPanel';
import { useAuth } from '../../src/auth';
import { useErrorText, useI18n } from '../../src/i18n';
import { fonts, makeStyles, useTheme, PIGEON_COLOR_SWATCH, PIGEON_EYE_SWATCH, type ThemeColors } from '../../src/theme';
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

const stageColors = (c: ThemeColors): Record<string, string> => ({ baby: c.beak, young: c.neck, adult: c.primary, elder: c.violet });

const peakOf = (values: number[]) => Math.max(0, ...values);

type AdminTab = 'overview' | 'server' | 'people' | 'pigeons';

export default function AdminScreen() {
  const router = useRouter();
  const { colors } = useTheme();
  const styles = useStyles();
  const STAGE_COLORS = stageColors(colors);
  const { session } = useAuth();
  const { t } = useI18n();
  const errorText = useErrorText();
  const { width } = useWindowDimensions();
  const isAdmin = Boolean(session?.user.isAdmin);
  const twoColumns = width >= 700;
  const fourColumns = width >= 640;

  const [stats, setStats] = useState<AdminStatsV2 | null>(null);
  const [tab, setTab] = useState<AdminTab>('overview');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(
    async () => {
      if (!isAdmin) {
        setLoading(false);
        return;
      }
      try {
        const data = await account.adminStats();
        setStats(data);
        setError(null);
      } catch (err) {
        setError(errorText(err)); // the previous numbers stay on screen
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [errorText, isAdmin],
  );

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  const server = useServerStatus(isAdmin);
  const refresh = () => {
    setRefreshing(true);
    void load();
    void server.reload();
  };

  const cardStyle = twoColumns ? styles.cardHalf : styles.cardFull;
  const tabs: { value: AdminTab; label: string; icon?: IconName }[] = [
    { value: 'overview', label: t('admin.tabOverview'), icon: twoColumns ? 'stats-chart-outline' : undefined },
    { value: 'server', label: t('admin.server'), icon: twoColumns ? 'server-outline' : undefined },
    { value: 'people', label: t('admin.tabPeople'), icon: twoColumns ? 'people-outline' : undefined },
    { value: 'pigeons', label: t('admin.tabPigeons'), icon: twoColumns ? 'paw-outline' : undefined },
  ];

  return (
    <Screen maxWidth={960} tone="clear" edges={['top', 'left', 'right']}>
      <View style={{ backgroundColor: colors.surface }}>
        <Header
          title={t('admin.title')}
          right={(
            <IconButton
              icon="refresh" label={t('admin.refresh')} disabled={!isAdmin}
              onPress={refresh}
            />
          )}
        />
      </View>

      {!isAdmin ? (
        <View style={styles.centered}>
          <Ionicons name="lock-closed-outline" size={40} color={colors.muted} />
          <Text style={styles.errorTitle}>{t('admin.denied')}</Text>
          <Text style={styles.mutedText}>{t('admin.deniedBody')}</Text>
          <Button title={t('common.back')} variant="secondary" onPress={() => goBack(router, '/profile')} />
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
              void load();
            }}
          />
        </View>
      ) : (
        <>
        <View style={styles.tabs}>
          <Segmented<AdminTab> label={t('admin.title')} value={tab} onChange={setTab} options={tabs} />
        </View>
        <ScrollView
          key={tab}
          contentContainerStyle={styles.scroll}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={refresh}
              tintColor={colors.primary}
            />
          }
        >
          <View style={styles.intro}>
            <Ionicons name="shield-checkmark-outline" size={14} color={colors.greenStrong} />
            <Text style={styles.subtitle}>{t('admin.subtitle')} {t('admin.updatedAt', { time: formatTime(tab === 'server' && server.data ? server.data.generatedAt : stats.generatedAt) })}</Text>
          </View>
          {error ? <Text style={styles.inlineError}>{error}</Text> : null}

          {tab === 'overview' ? (
            <>
              <ServerBanner state={server} onPress={() => setTab('server')} />

              {/* Hero summary */}
              <View style={styles.heroRow}>
                <HeroStat
                  icon="people-outline"
                  tint={colors.primary}
                  bg={colors.primarySoft}
                  label={t('admin.kpiUsers')}
                  value={stats.users.total}
                  hint={t('admin.weekHint', { count: stats.users.new7d })}
                />
                <HeroStat
                  icon="chatbubbles-outline"
                  tint={colors.greenStrong}
                  bg={colors.greenSoft}
                  label={t('admin.kpiChats')}
                  value={stats.chats.accepted}
                  hint={t('admin.pendingHint', { count: stats.chats.pending })}
                />
                <HeroStat
                  icon="chatbubble-ellipses-outline"
                  tint={colors.beakDeep}
                  bg={colors.beakSoft}
                  label={t('admin.kpiMessages')}
                  value={stats.messages.total}
                  hint={t('admin.weekHint', { count: stats.messages.last7d })}
                />
                <HeroStat
                  icon="paw-outline"
                  tint={colors.woodStrong}
                  bg={colors.woodPale}
                  label={t('admin.kpiPigeons')}
                  value={stats.pigeons.total}
                  hint={t('admin.weekHint', { count: stats.pigeons.new7d })}
                />
              </View>

              {/* Trends */}
              <Card icon="trending-up-outline" title={t('admin.trends')} style={styles.cardFull}>
                <Text style={styles.subLabel}>{t('admin.trendMessages')} · {t('admin.peak', { count: peakOf(stats.trends.messages.map((p) => p.total)) })}</Text>
                <StackedBars points={stats.trends.messages} />
                <View style={styles.legendRow}>
                  <LegendDot color={colors.primary} label={t('admin.legendHuman')} />
                  <LegendDot color={colors.beak} label={t('admin.legendPigeon')} />
                </View>
                <View style={[styles.trendSplit, twoColumns ? styles.trendSplitRow : null]}>
                  <View style={styles.trendHalf}>
                    <Text style={styles.subLabel}>{t('admin.trendPigeons')} · {t('admin.peak', { count: peakOf(stats.trends.pigeons.map((p) => p.count)) })}</Text>
                    <SimpleBars points={stats.trends.pigeons} color={colors.wood} height={92} />
                  </View>
                  <View style={styles.trendHalf}>
                    <Text style={styles.subLabel}>{t('admin.trendUsers')} · {t('admin.peak', { count: peakOf(stats.trends.users.map((p) => p.count)) })}</Text>
                    <SimpleBars points={stats.trends.users} color={colors.neck} height={92} />
                  </View>
                </View>
              </Card>

              <Card icon="calendar-outline" title={t('admin.periods')} style={cardStyle}>
                <PeriodTable
                  rows={[
                    { label: t('admin.newUsers'), values: [stats.users.new24h, stats.users.new7d, stats.users.new30d] },
                    { label: t('admin.activeUsers'), values: [null, stats.activeUsers.d7, stats.activeUsers.d30] },
                    { label: t('admin.activeChats'), values: [null, stats.chats.active7d, stats.chats.active30d] },
                    { label: t('admin.messages'), values: [stats.messages.last24h, stats.messages.last7d, stats.messages.last30d] },
                    { label: t('admin.newPigeons'), values: [null, stats.pigeons.new7d, stats.pigeons.new30d] },
                  ]}
                />
              </Card>

              <Card icon="folder-open-outline" title={t('admin.stored')} style={cardStyle}>
                <StatRow label={t('admin.v2.files')} value={stats.media ? `${stats.media.files} · ${formatBytes(stats.media.bytes)}` : '–'} />
                <StatRow label={t('admin.v2.webPush')} value={stats.webPush ?? 0} />
              </Card>

              <Card icon="shield-checkmark-outline" title={t('admin.safety')} style={styles.cardFull}>
                <StatGrid
                  columns={2}
                  items={[
                    { label: t('admin.reportsTotal'), value: stats.safety.reportsTotal },
                    { label: t('admin.blocks'), value: stats.safety.blocks },
                  ]}
                />
                <BarList
                  items={stats.reportReasons.map((item) => ({
                    key: item.key, label: t(`report.reason.${item.key}`), count: item.count, color: colors.red,
                  }))}
                  emptyText={t('admin.noReports')}
                />
              </Card>
            </>
          ) : null}

          {tab === 'server' ? <ServerPanel state={server} half={twoColumns} /> : null}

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
                    { label: t('admin.pigeonsInDovecote'), value: stats.pigeons.dovecote },
                    { label: t('admin.pigeonsReserved'), value: stats.pigeons.reserved },
                    { label: t('admin.pigeonsReturned'), value: stats.pigeons.returned },
                    { label: t('admin.pigeonsAdoptions'), value: stats.pigeons.adoptions },
                    { label: t('admin.pigeonsPending'), value: stats.pigeons.pending },
                    { label: t('admin.pigeonsAvgAge'), value: stats.pigeons.avgAgeDays },
                    { label: t('admin.pigeonsWithoutPigeon'), value: stats.pigeons.withoutPigeon },
                  ]}
                />
              </Card>

              {/* Hunger */}
              <Card icon="flame-outline" title={t('admin.hunger')} style={cardStyle}>
                <View style={styles.gauge}>
                  <View style={styles.gaugeHead}>
                    <Text style={styles.gaugeValue}>{stats.pigeons.hunger.avgHunger}%</Text>
                    <Text style={styles.mutedSmall}>
                      {t('admin.hungerAvg')}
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
                                ? colors.wood
                                : colors.green,
                        },
                      ]}
                    />
                  </View>
                </View>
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
                    color: band.key === 'content' ? colors.green : band.key === 'hungry' ? colors.wood : colors.red,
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

            </>
          ) : null}

          {tab === 'people' ? (
            <>
              <Card icon="people-outline" title={t('admin.users')} style={styles.cardFull}>
                <StatGrid
                  columns={fourColumns ? 4 : 2}
                  items={[
                    { label: t('admin.usersTotal'), value: stats.users.total },
                    { label: t('admin.receiptsOff'), value: stats.users.receiptsOff },
                    { label: t('admin.v2.groups'), value: stats.groups?.total ?? 0 },
                    { label: t('admin.v2.groupMembers'), value: stats.groups?.members ?? 0 },
                  ]}
                />
              </Card>

              <Card icon="chatbubbles-outline" title={t('admin.chats')} style={styles.cardFull}>
                <StatGrid
                  columns={fourColumns ? 3 : 2}
                  items={[
                    { label: t('admin.accepted'), value: stats.chats.accepted },
                    { label: t('admin.pending'), value: stats.chats.pending },
                    { label: t('admin.declined'), value: stats.chats.declined },
                    { label: t('admin.acceptanceRate'), value: `${stats.chats.acceptanceRate}%` },
                    { label: t('admin.avgMessages'), value: stats.chats.avgMessages },
                    { label: t('admin.v2.secret'), value: stats.secretChats ?? 0 },
                  ]}
                />
              </Card>

              <Card icon="chatbubble-ellipses-outline" title={t('admin.messages')} style={styles.cardFull}>
                <StatGrid
                  columns={fourColumns ? 4 : 2}
                  items={[
                    { label: t('admin.human'), value: stats.messages.human },
                    { label: t('admin.pigeon'), value: stats.messages.pigeon },
                    { label: t('admin.replies'), value: stats.messages.replies },
                    { label: t('admin.edited'), value: stats.messages.edited },
                    { label: t('admin.ephemeral'), value: stats.messages.ephemeral },
                    { label: t('admin.removed'), value: stats.messages.removed },
                    { label: t('admin.avgLength'), value: stats.messages.avgLength },
                    { label: t('admin.stickersCount'), value: stats.messages.stickers },
                  ]}
                />
              </Card>

              <Card icon="heart-outline" title={t('admin.interactions')} style={cardStyle}>
                <BarList
                  items={[
                    { key: 'reactions', label: t('admin.reactions'), count: stats.interactions.reactions, color: colors.beak },
                    { key: 'bookmarks', label: t('admin.bookmarks'), count: stats.interactions.bookmarks, color: colors.wood },
                    { key: 'pins', label: t('admin.pins'), count: stats.interactions.pins, color: colors.primary },
                    { key: 'postcards', label: t('admin.v2.postcards'), count: stats.postcards ?? 0, color: colors.violet },
                    { key: 'polls', label: t('admin.v2.polls'), count: stats.polls ?? 0, color: colors.neck },
                  ]}
                  emptyText={t('admin.noInteractions')}
                />
              </Card>

              <Card icon="happy-outline" title={t('admin.stickers')} style={cardStyle}>
                <BarList
                  items={stats.stickers.map((item) => ({
                    key: item.key, label: t(`sticker.${item.key}`), count: item.count, color: colors.beak,
                  }))}
                  emptyText={t('admin.noStickers')}
                />
              </Card>
            </>
          ) : null}
        </ScrollView>
        </>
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
  const styles = useStyles();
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
  const styles = useStyles();
  const { colors } = useTheme();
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
  const styles = useStyles();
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
      {/* Keeps a last row that is not full aligned with the others. */}
      {Array.from({ length: (columns - (items.length % columns)) % columns }, (_, i) => (
        <View key={`gap-${i}`} style={{ flexGrow: 1, flexBasis: basis, paddingHorizontal: 11 }} />
      ))}
    </View>
  );
}

/** One row per number, one column per period. A dash where the server does not count that period. */
function PeriodTable({ rows }: { rows: { label: string; values: (number | null)[] }[] }) {
  const styles = useStyles();
  const { t } = useI18n();
  return (
    <View>
      <View style={styles.periodRow}>
        <Text style={styles.periodLabel} />
        {['24 h', t('admin.days', { count: 7 }), t('admin.days', { count: 30 })].map((title) => <Text key={title} style={styles.periodHead}>{title}</Text>)}
      </View>
      {rows.map((row) => (
        <View key={row.label} style={[styles.periodRow, styles.periodLine]}>
          <Text style={styles.periodLabel}>{row.label}</Text>
          {row.values.map((value, i) => <Text key={i} style={styles.periodValue}>{value ?? '–'}</Text>)}
        </View>
      ))}
    </View>
  );
}

function StatRow({ label, value }: { label: string; value: number | string }) {
  const styles = useStyles();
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
  const styles = useStyles();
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
          <Text style={styles.barLabel} numberOfLines={2}>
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
  const styles = useStyles();
  const { colors } = useTheme();
  const max = Math.max(1, ...points.map((p) => p.total));
  return (
    <View style={styles.chart}>
      {points.map((point) => {
        const humanHeight = (point.human / max) * 100;
        const pigeonHeight = (point.pigeon / max) * 100;
        return (
          <View key={point.date} style={styles.chartCol} accessible accessibilityLabel={`${point.date.slice(8)}: ${point.total}`}>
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
  color,
  height = 120,
}: {
  points: { date: string; count: number }[];
  color: string;
  height?: number;
}) {
  const styles = useStyles();
  const max = Math.max(1, ...points.map((p) => p.count));
  return (
    <View style={[styles.chart, { height }]}>
      {points.map((point) => (
        <View key={point.date} style={styles.chartCol} accessible accessibilityLabel={`${point.date.slice(8)}: ${point.count}`}>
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
  const styles = useStyles();
  return (
    <View style={styles.legendItem}>
      <View style={[styles.legendDot, { backgroundColor: color }]} />
      <Text style={styles.legendText}>{label}</Text>
    </View>
  );
}

const useStyles = makeStyles(({ colors, radius, shadow }) => ({
  centered: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 12, padding: 24 },
  errorTitle: { fontFamily: fonts.semibold, fontSize: 17, color: colors.textStrong, textAlign: 'center' },
  mutedText: { fontFamily: fonts.regular, fontSize: 14, color: colors.muted, textAlign: 'center', lineHeight: 20, maxWidth: 340 },
  mutedSmall: { fontFamily: fonts.regular, fontSize: 12.5, color: colors.muted, lineHeight: 18 },
  tabs: { paddingHorizontal: 14, paddingTop: 12, paddingBottom: 2 },
  scroll: { padding: 14, paddingBottom: 44, flexDirection: 'row', flexWrap: 'wrap', gap: 12, alignItems: 'flex-start' },
  intro: { width: '100%', flexDirection: 'row', alignItems: 'center', gap: 6 },
  subtitle: { flex: 1, fontFamily: fonts.regular, fontSize: 12.5, color: colors.muted, lineHeight: 18 },
  inlineError: { width: '100%', fontFamily: fonts.medium, fontSize: 12.5, color: colors.red },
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
  periodRow: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 7 },
  periodLine: { borderTopWidth: 1, borderTopColor: colors.border },
  periodLabel: { flex: 1, fontFamily: fonts.regular, fontSize: 13.5, color: colors.text },
  periodHead: { width: 58, textAlign: 'right', fontFamily: fonts.medium, fontSize: 11.5, color: colors.muted },
  periodValue: { width: 58, textAlign: 'right', fontFamily: fonts.semibold, fontSize: 13.5, color: colors.textStrong },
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
}));
