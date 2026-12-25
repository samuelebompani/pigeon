// The cards under the scene.
import React, { memo, useCallback, useEffect, useMemo, useState } from 'react';
import { FlatList, StyleSheet, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import {
  diaryText, PIGEON_MAX_LEVEL, SOUVENIRS, souvenirName, unlocksAtLevel, type DiaryEntry, type ErrandKind, type PigeonProgress, type PigeonState, type Souvenir,
} from '@pigeon/shared';
import { PigeonIcon, type PigeonIconName } from '../art/icons';
import { SouvenirArt } from '../art/souvenirs';
import { nest as nestActions } from '../data';
import { formatDay } from '../format';
import { useErrorText, useI18n } from '../i18n';
import { makeStyles, useTheme, type ThemeColors } from '../theme';
import { Button, Press, ProgressRing, Sheet, SkeletonRows, Txt, useToast, ListRow } from '../ui';
import { levelFraction } from './life';
import { unlockNames } from './names';

// --- Actions -----------------------------------------------------------------------------------------
export type NestAction = { key: string; icon: PigeonIconName | 'shirt'; label: string; disabled?: boolean; onPress: () => void };

export function ActionTiles({ actions }: { actions: NestAction[] }) {
  const { colors } = useTheme();
  const styles = useStyles();
  return (
    <View style={styles.tiles}>
      {actions.map(({ key, icon, label, disabled, onPress }) => (
        <Press key={key} onPress={onPress} effect="scale" feedback="tap" disabled={disabled} accessibilityLabel={label} style={[styles.tile, disabled ? { opacity: 0.45 } : null]} testID={`nest-${key}`}>
          <View style={styles.tileIcon}>
            {icon === 'shirt' ? <Ionicons name="shirt" size={24} color={colors.primaryDeep} /> : <PigeonIcon name={icon} size={27} color={colors.primaryDeep} accent={colors.pink} />}
          </View>
          <Txt variant="label" numberOfLines={1} maxFontSizeMultiplier={1.2} style={{ fontSize: 12.5 }}>{label}</Txt>
        </Press>
      ))}
    </View>
  );
}

// --- Errand ----------------------------------------------------------------------------------------------
const GO: Partial<Record<ErrandKind, 'chat' | 'game' | 'postcard'>> = {
  both_write: 'chat', send_photo: 'chat', send_voice: 'chat', play_game: 'game', send_postcard: 'postcard',
};

export function ErrandCard({ progress, name, onGo }: {
  progress: PigeonProgress; name: string; onGo: (where: 'chat' | 'game' | 'postcard') => void;
}) {
  const { t } = useI18n();
  const { colors } = useTheme();
  const styles = useStyles();
  const { errand } = progress;
  if (!errand) return null;
  const go = GO[errand.kind];
  return (
    <View style={[styles.card, { backgroundColor: errand.completed ? colors.greenSoft : colors.pinkSoft, borderColor: 'transparent' }]}>
      <View style={styles.row}>
        <ProgressRing
          value={errand.completed ? 1 : errand.progress / errand.target} size={52} stroke={5} color={errand.completed ? 'green' : 'pinkDeep'}
          label={t('nest.errandProgress', { done: errand.progress, target: errand.target })}
        >
          {errand.completed ? <Ionicons name="checkmark" size={26} color={colors.greenStrong} />
            : <PigeonIcon name="errand" size={25} color={colors.pinkDeep} accent={colors.surface} />}
        </ProgressRing>
        <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
          <Txt variant="caption" color={errand.completed ? 'greenStrong' : 'pinkDeep'}>{t('nest.errand')}</Txt>
          <Txt variant="heading">{t(`nest.errand.${errand.kind}`, { name })}</Txt>
          <Txt variant="small" color={errand.completed ? 'greenStrong' : 'pinkDeep'}>
            {errand.completed ? t('nest.errandDone')
              : `${t('nest.errandProgress', { done: errand.progress, target: errand.target })} · ${t('nest.errandReward')}`}
          </Txt>
        </View>
        {go && !errand.completed ? <Button title={t(`nest.errandGo.${go}`)} size="sm" variant="pink" onPress={() => onGo(go)} /> : null}
      </View>
    </View>
  );
}

// --- Souvenirs ----------------------------------------------------------------------------------------------
export const SouvenirShelf = memo(function SouvenirShelf({ souvenirs, name, perRow = 4, onAlbum }: {
  souvenirs: PigeonProgress['souvenirs']; name: string; perRow?: number; onAlbum: () => void;
}) {
  const { t, locale } = useI18n();
  const styles = useStyles();
  const { showToast } = useToast();
  const counts = useMemo(() => new Map(souvenirs.map((s) => [s.kind, s.count])), [souvenirs]);
  const shelves: Souvenir[][] = [];
  for (let i = 0; i < SOUVENIRS.length; i += perRow) shelves.push(SOUVENIRS.slice(i, i + perRow));
  const show = (kind: Souvenir) => {
    const count = counts.get(kind) ?? 0;
    const what = souvenirName(kind, locale);
    showToast(count > 0 ? `${what[0].toUpperCase()}${what.slice(1)} · ${t('nest.souvenirTimes', { count })}` : `${t('nest.souvenirMissing')}. ${t('nest.souvenirHint')}`);
  };
  return (
    <View style={styles.card}>
      <View style={styles.between}>
        <Txt variant="heading" accessibilityRole="header">{t('nest.souvenirs')}</Txt>
        <Txt variant="small">{t('nest.souvenirsCount', { found: counts.size, total: SOUVENIRS.length })}</Txt>
      </View>
      {counts.size === 0 ? <Txt variant="small">{t('nest.souvenirsEmpty', { name })}</Txt> : null}
      <View style={{ marginTop: 4 }}>
        {shelves.map((row) => (
          <View key={row[0]}>
            <View style={styles.shelfRow}>
              {row.map((kind) => {
                const count = counts.get(kind) ?? 0;
                return (
                  <Press
                    key={kind} effect="scale" onPress={() => show(kind)} style={styles.shelfItem}
                    accessibilityLabel={count > 0 ? `${souvenirName(kind, locale)}, ${t('nest.souvenirTimes', { count })}` : t('nest.souvenirMissing')}
                  >
                    <SouvenirArt kind={kind} size={46} locked={count === 0} />
                    {count > 1 ? <View style={styles.count}><Txt variant="caption" color="onPink" maxFontSizeMultiplier={1}>{count}</Txt></View> : null}
                  </Press>
                );
              })}
            </View>
            <View style={styles.plank} />
          </View>
        ))}
      </View>
      <ListRow icon="mail-open-outline" title={t('postcard.album')} chevron onPress={onAlbum} />
    </View>
  );
});

// --- Diary --------------------------------------------------------------------------------------------------------
type Pages = { entries: DiaryEntry[]; hasMore: boolean; loading: boolean; failed: boolean };

/** The diary changes when something happens in the nest, so it is read again when `stamp` changes. */
export function useDiary(chatId: number, stamp: unknown): Pages & { loadMore: () => void } {
  const [pages, setPages] = useState<Pages>({ entries: [], hasMore: false, loading: true, failed: false });
  useEffect(() => {
    let active = true;
    nestActions.diary(chatId).then(
      (page) => active && setPages((now) => {
        // Older pages that were already open stay.
        const oldest = page.entries.at(-1)?.id ?? 0;
        const older = now.entries.filter((e) => e.id < oldest);
        return { entries: [...page.entries, ...older], hasMore: older.length > 0 ? now.hasMore : page.hasMore, loading: false, failed: false };
      }),
      () => active && setPages((now) => ({ ...now, loading: false, failed: now.entries.length === 0 })),
    );
    return () => { active = false; };
  }, [chatId, stamp]);
  const loadMore = useCallback(() => {
    if (pages.loading || !pages.hasMore) return;
    const before = pages.entries.at(-1)?.id;
    setPages((now) => ({ ...now, loading: true }));
    nestActions.diary(chatId, before).then(
      (page) => setPages((now) => ({ entries: [...now.entries, ...page.entries], hasMore: page.hasMore, loading: false, failed: false })),
      () => setPages((now) => ({ ...now, loading: false })),
    );
  }, [chatId, pages]);
  return { ...pages, loadMore };
}

const MARKS: Record<string, React.ComponentProps<typeof Ionicons>['name']> = {
  adopted: 'home', swapped: 'swap-horizontal', renamed: 'pencil', level_up: 'star', postcard: 'mail', collection: 'trophy', errands: 'checkmark-done',
  game_record: 'game-controller', days: 'heart', moment: 'sunny', weekly_recap: 'newspaper',
};

function DiaryLine({ entry, last }: { entry: DiaryEntry; last: boolean }) {
  const { locale } = useI18n();
  const { colors } = useTheme();
  const styles = useStyles();
  const text = diaryText(entry, locale);
  if (!text) return null;
  const recap = entry.kind === 'weekly_recap';
  return (
    <View style={[styles.diaryRow, recap ? styles.recap : null]}>
      <View style={styles.diaryMark}><Ionicons name={MARKS[entry.kind] ?? 'ellipse'} size={15} color={colors.woodStrong} /></View>
      {last ? null : <View style={styles.thread} />}
      <View style={{ flex: 1, gap: 1 }}>
        <Txt variant="body" color="textStrong">{text}</Txt>
        <Txt variant="caption" color="muted">{formatDay(entry.createdAt, locale)}</Txt>
      </View>
    </View>
  );
}

export function DiaryCard({ diary, onOpen }: { diary: Pages; onOpen: () => void }) {
  const { t, locale } = useI18n();
  const styles = useStyles();
  const latest = diary.entries.filter((e) => diaryText(e, locale)).slice(0, 3);
  return (
    <View style={styles.paper}>
      <View style={styles.between}>
        <Txt variant="heading" accessibilityRole="header">{t('nest.diary')}</Txt>
        {diary.entries.length > 3 ? <Button title={t('nest.diaryAll')} size="sm" variant="ghost" onPress={onOpen} style={{ marginRight: -10 }} /> : null}
      </View>
      {latest.length === 0 ? <Txt variant="small" color="woodStrong">{diary.loading ? t('common.loading') : diary.failed ? t('common.error') : t('nest.diaryEmpty')}</Txt> : null}
      {latest.map((entry, i) => <DiaryLine key={entry.id} entry={entry} last={i === latest.length - 1} />)}
    </View>
  );
}

export function DiarySheet({ visible, onClose, name, diary }: { visible: boolean; onClose: () => void; name: string; diary: ReturnType<typeof useDiary> }) {
  const { t } = useI18n();
  return (
    <Sheet visible={visible} onClose={onClose} title={t('nest.diaryTitle', { name })} scroll={false}>
      <FlatList
        data={diary.entries}
        keyExtractor={(entry) => String(entry.id)}
        renderItem={({ item, index }) => <DiaryLine entry={item} last={index === diary.entries.length - 1} />}
        contentContainerStyle={{ paddingTop: 6, paddingBottom: 12, gap: 4 }}
        onEndReached={diary.loadMore}
        onEndReachedThreshold={0.5}
        ListEmptyComponent={diary.loading ? <SkeletonRows count={3} /> : <Txt variant="small">{t('nest.diaryEmpty')}</Txt>}
        ListFooterComponent={diary.hasMore ? <Button title={t('nest.diaryMore')} variant="ghost" loading={diary.loading} onPress={diary.loadMore} /> : undefined}
      />
    </Sheet>
  );
}

// --- Level ------------------------------------------------------------------------------------------------------------
export function LevelRing({ progress, onPress }: { progress: PigeonProgress; onPress: () => void }) {
  const { t } = useI18n();
  const { colors } = useTheme();
  const fraction = levelFraction(progress);
  return (
    <Press onPress={onPress} effect="scale" accessibilityLabel={t('nest.levelLabel', { level: progress.level, percent: Math.round(fraction * 100) })}
      style={{ width: 50, height: 50, borderRadius: 25, ...overScene(colors), alignItems: 'center', justifyContent: 'center' }}>
      <ProgressRing value={fraction} size={44} stroke={5} color="pinkStrong" label={t('nest.level', { level: progress.level })}>
        <Txt variant="heading" style={{ fontSize: 17 }} maxFontSizeMultiplier={1}>{progress.level}</Txt>
      </ProgressRing>
    </Press>
  );
}

export function LevelSheet({ visible, onClose, progress }: { visible: boolean; onClose: () => void; progress: PigeonProgress }) {
  const { t } = useI18n();
  const { colors } = useTheme();
  const styles = useStyles();
  const { level, nextLevelXp, xp } = progress;
  const coming = [];
  for (let next = level + 1; next <= PIGEON_MAX_LEVEL && coming.length < 4; next += 1) {
    const things = unlockNames(unlocksAtLevel(next), t);
    if (things) coming.push({ next, things });
  }
  return (
    <Sheet visible={visible} onClose={onClose} title={t('nest.level', { level })}>
      <View style={styles.track}><View style={[styles.fill, { width: `${Math.max(4, levelFraction(progress) * 100)}%`, backgroundColor: colors.pinkStrong }]} /></View>
      <Txt variant="label">{nextLevelXp === null ? t('nest.levelTop') : t('nest.xpLeft', { xp: nextLevelXp - xp, level: level + 1 })}</Txt>
      <Txt color="muted">{t('nest.levelInfo')}</Txt>
      {coming.map(({ next, things }) => (
        <View key={next} style={styles.row}>
          <View style={styles.levelDot}><Txt variant="label" color="onPink">{next}</Txt></View>
          <Txt style={{ flex: 1 }}>{things}</Txt>
        </View>
      ))}
    </Sheet>
  );
}

// --- About ---------------------------------------------------------------------------------------------------------------
export function AboutCard({ pigeon, name, onRename, onSwap, canSwap }: {
  pigeon: PigeonState; name: string; onRename: () => void; onSwap: () => void; canSwap: boolean;
}) {
  const { t } = useI18n();
  const styles = useStyles();
  const personality = pigeon.personality ?? 'chaotic';
  return (
    <View style={styles.card}>
      <Txt variant="heading" accessibilityRole="header">{t('nest.about', { name })}</Txt>
      <View style={styles.wrap}>
        {[t(`pigeon.personality.${personality}`), t(`pigeon.stage.${pigeon.stage}`), ...[1, 2, 3].map((i) => t(`pigeon.trait.${personality}.${i}`))].map((label, i) => (
          <View key={label} style={[styles.chip, i > 1 ? styles.chipQuiet : null]}><Txt variant="label" color={i > 1 ? 'text' : 'primaryDeep'} style={{ fontSize: 12.5 }}>{label}</Txt></View>
        ))}
      </View>
      <Txt color="muted">{t(`pigeon.personalityDesc.${personality}` as 'pigeon.personalityDesc.lazy')}</Txt>
      <View style={[styles.wrap, { marginTop: 4 }]}>
        <Button title={t('nest.rename')} icon="pencil" size="sm" variant="soft" onPress={onRename} />
        {canSwap ? <Button title={t('pigeon.swap')} icon="swap-horizontal" size="sm" variant="ghost" onPress={onSwap} /> : null}
      </View>
    </View>
  );
}

/** Shows an error from an action, in words. */
export function useShowError() {
  const { showToast } = useToast();
  const errorText = useErrorText();
  return useCallback((error: unknown) => showToast(errorText(error), { tone: 'error' }), [showToast, errorText]);
}

/** Buttons that float on the scene. In the dark theme the page colour would vanish in the night sky. */
export const overScene = (colors: ThemeColors) => ({ backgroundColor: colors.surface3, borderWidth: 1.5, borderColor: colors.borderStrong });

export const useStyles = makeStyles(({ colors, radius, shadow }) => ({
  card: { backgroundColor: colors.surface, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border, padding: 16, gap: 10 },
  paper: { backgroundColor: colors.woodPale, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.woodSoft, padding: 16, gap: 8 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  between: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 7, alignItems: 'center' },
  tiles: { flexDirection: 'row', gap: 10 },
  tile: {
    flex: 1, minWidth: 0, minHeight: 88, borderRadius: radius.lg, backgroundColor: colors.surface, alignItems: 'center', justifyContent: 'center', gap: 6,
    borderWidth: 1, borderColor: colors.border, ...shadow.sm,
  },
  tileIcon: { width: 44, height: 44, borderRadius: 22, backgroundColor: colors.primarySoft, alignItems: 'center', justifyContent: 'center' },
  track: { height: 10, borderRadius: 5, backgroundColor: colors.surface3, overflow: 'hidden' },
  fill: { height: '100%', borderRadius: 5 },
  shelfRow: { flexDirection: 'row', justifyContent: 'space-around', alignItems: 'flex-end' },
  shelfItem: { width: 62, height: 60, alignItems: 'center', justifyContent: 'flex-end' },
  plank: { height: 9, borderRadius: 4, backgroundColor: colors.wood, marginBottom: 8, borderBottomWidth: 3, borderBottomColor: colors.woodStrong },
  count: { position: 'absolute', top: 2, right: 2, minWidth: 20, height: 20, borderRadius: 10, backgroundColor: colors.pink, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 5 },
  diaryRow: { flexDirection: 'row', gap: 12, paddingVertical: 7 },
  recap: { backgroundColor: colors.woodSoft, borderRadius: radius.md, paddingHorizontal: 10, marginHorizontal: -10, paddingVertical: 10 },
  diaryMark: { width: 30, height: 30, borderRadius: 15, backgroundColor: colors.woodSoft, alignItems: 'center', justifyContent: 'center' },
  thread: { position: 'absolute', left: 14, top: 40, bottom: -6, width: StyleSheet.hairlineWidth * 2, backgroundColor: colors.woodSoft },
  chip: { backgroundColor: colors.primarySoft, borderRadius: radius.full, paddingHorizontal: 12, paddingVertical: 5 },
  chipQuiet: { backgroundColor: colors.surface3 },
  levelDot: { width: 34, height: 34, borderRadius: 17, backgroundColor: colors.pink, alignItems: 'center', justifyContent: 'center' },
}));
