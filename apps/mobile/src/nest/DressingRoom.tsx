import React, { memo, useState } from 'react';
import { Platform, ScrollView, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import {
  CHRISTMAS, isChristmas, isChristmasThing, lookLock, NEST_SCENERIES, PIGEON_COLORS, PIGEON_EYE_COLORS, PIGEON_FOODS, pigeonAccessoryZones, sceneryLevel,
  type LookKind, type PigeonLifeStage, type PigeonStyle,
} from '@pigeon/shared';
import { PipPoster } from '../components/PipPoster';
import { useI18n } from '../i18n';
import { fonts, makeStyles, PIGEON_COLOR_SWATCH, PIGEON_EYE_SWATCH, useTheme } from '../theme';
import { haptic, IconButton, Press, Txt, useToast } from '../ui';
import { PartArt } from './PartArt';
import { SceneryThumb } from './SceneryThumb';

const ZONES = pigeonAccessoryZones();
const TABS = ['christmas', 'color', 'head', 'face', 'neck', 'feet', 'bag', 'eyes', 'food', 'scenery'] as const;
type Tab = (typeof TABS)[number];
/** The level it needs, or 'christmas' when it is out of season. */
type Lock = number | 'christmas';

export type DressingRoomProps = {
  style: PigeonStyle; stage: PigeonLifeStage; scenery: string; level: number; kept: readonly string[];
  onStyle: (patch: Partial<PigeonStyle>) => void;
  onScenery: (scenery: string) => void;
  onClose: () => void;
};

/** Under the scene, so every choice shows at once on the real pigeon. */
export function DressingRoom({ style, stage, scenery, level, kept, onStyle, onScenery, onClose }: DressingRoomProps) {
  const { t } = useI18n();
  const styles = useStyles();
  const { colors } = useTheme();
  const { showToast } = useToast();
  const christmas = isChristmas();
  const [tab, setTab] = useState<Tab>(christmas ? 'christmas' : 'color');
  const label = (id: Tab) => (id in ZONES ? t(`pigeon.styleZone.${id}`) : t(`nest.tab.${id as 'color'}`));

  const locked = (thing: string, needed: Lock) => {
    haptic('warning');
    showToast(needed === 'christmas' ? t('nest.christmasToast', { thing }) : t('nest.lockedToast', { thing, level: needed }));
  };
  const lockOf = (kind: LookKind, id: string): Lock | null => {
    const lock = lookLock(kind, id, level, kept);
    return lock === null || lock === 'christmas' ? lock : lock.level;
  };
  const foodTile = (id: string) => {
    const name = t(`pip.food.${id}` as 'pip.food.pizza');
    const lock = lockOf('foods', id);
    return (
      <Tile key={id} label={name} active={style.food === id} lockedAt={lock} festive={isChristmasThing('foods', id)}
        onPress={() => (lock ? locked(name, lock) : onStyle({ food: id }))}><PartArt part={`food_${id}`} size={48} /></Tile>
    );
  };
  const sceneryTile = (id: string) => {
    const name = t(`nest.scenery.${id}` as 'nest.scenery.park');
    const needed = sceneryLevel(id) ?? 1;
    const lock = needed > level ? needed : null;
    return (
      <Tile key={id} wide label={name} active={scenery === id} lockedAt={lock} festive={christmas && isChristmasThing('sceneries', id)}
        onPress={() => (lock ? locked(name, lock) : onScenery(id))}>
        <SceneryThumb scenery={id} width={134} height={74} />
      </Tile>
    );
  };
  const accessoryTile = (id: string) => {
    const zone = Object.values(ZONES).find((ids) => ids.includes(id)) ?? [];
    const others = style.accessories.filter((other) => !zone.includes(other));
    const worn = style.accessories.includes(id);
    const name = t(`pip.acc.${id}` as 'pip.acc.crown');
    const lock = lockOf('accessories', id);
    return (
      <Tile key={id} label={name} active={worn} lockedAt={lock} festive={isChristmasThing('accessories', id)}
        onPress={() => (lock ? locked(name, lock) : onStyle({ accessories: worn ? others : [...others, id] }))}>
        <View style={styles.pale}><PartArt part={`acc_${id}`} size={48} /></View>
      </Tile>
    );
  };

  const tiles = (() => {
    if (tab === 'christmas') return [...CHRISTMAS.accessories.map(accessoryTile), ...CHRISTMAS.foods.map(foodTile), ...CHRISTMAS.sceneries.map(sceneryTile)];
    if (tab === 'color') {
      return PIGEON_COLORS.map((id) => {
        const name = t(`pip.color.${id}`);
        const lock = lockOf('colors', id);
        return (
          <Tile key={id} label={name} active={style.color === id} lockedAt={lock} onPress={() => (lock ? locked(name, lock) : onStyle({ color: id }))}>
            <View style={[styles.dot, { backgroundColor: PIGEON_COLOR_SWATCH[id] }]} />
          </Tile>
        );
      });
    }
    if (tab === 'eyes') {
      return [null, ...PIGEON_EYE_COLORS].map((id) => (
        <Tile key={id ?? 'own'} label={id ? t(`pip.eye.${id}`) : t('pigeon.styleEyesDefault')} active={style.eyes === id} onPress={() => onStyle({ eyes: id })}>
          {id ? <View style={[styles.eye, { backgroundColor: PIGEON_EYE_SWATCH[id] }]}><View style={styles.pupil}><View style={styles.shine} /></View></View>
            : <Ionicons name="refresh" size={26} color={colors.muted} />}
        </Tile>
      ));
    }
    if (tab === 'food') return PIGEON_FOODS.map(foodTile);
    if (tab === 'scenery') return Object.keys(NEST_SCENERIES).map(sceneryTile);
    const options = ZONES[tab];
    const bare = !style.accessories.some((id) => options.includes(id));
    return [
      <Tile key="none" label={t('pigeon.styleNone')} active={bare} onPress={() => onStyle({ accessories: style.accessories.filter((id) => !options.includes(id)) })}>
        <Ionicons name="close" size={28} color={colors.muted} />
      </Tile>,
      ...options.map(accessoryTile),
    ];
  })();

  return (
    <View style={styles.room}>
      <View style={styles.head}>
        {/* A mirror: the scene shows one side, this shows the face. */}
        <View style={styles.mirror}><PipPoster pose="front" size={78} style={style} stage={stage} /></View>
        <View style={{ flex: 1 }}>
          <Txt variant="title">{t('nest.dress')}</Txt>
          <Txt variant="small">{t('nest.dressIntro')}</Txt>
        </View>
        <IconButton icon="checkmark" tone="primary" label={t('common.close')} onPress={onClose} />
      </View>
      <View>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.tabRow} contentContainerStyle={styles.tabs} accessibilityRole="tablist">
          {TABS.filter((id) => christmas || id !== 'christmas').map((id) => (
            <Press key={id} accessibilityRole="tab" accessibilityState={{ selected: tab === id }} aria-selected={tab === id} accessibilityLabel={label(id)}
              feedback="select" onPress={() => setTab(id)} style={[styles.tab, tab === id ? styles.tabOn : null]}>
              <Txt variant="label" color={tab === id ? 'onPink' : 'muted'} maxFontSizeMultiplier={1.3}>{label(id)}</Txt>
            </Press>
          ))}
        </ScrollView>
      </View>
      {tab === 'christmas' ? <Txt variant="small">{t('nest.christmasNote')}</Txt> : null}
      <View style={styles.grid}>{tiles}</View>
    </View>
  );
}

/** react-native-web drops accessibilityState, so the choice is said again in its own words. */
const pressedOnWeb = (on: boolean) => (Platform.OS === 'web' ? ({ 'aria-pressed': on } as object) : null);

const Tile = memo(function Tile({ label, active, lockedAt = null, festive = false, onPress, wide, children }: {
  label: string; active: boolean; lockedAt?: Lock | null; festive?: boolean; onPress: () => void; wide?: boolean; children: React.ReactNode;
}) {
  const styles = useStyles();
  const { colors } = useTheme();
  const { t } = useI18n();
  return (
    <Press
      onPress={onPress} effect="scale" feedback={lockedAt ? null : 'select'} accessibilityState={{ selected: active }} {...pressedOnWeb(active)}
      accessibilityLabel={lockedAt ? `${label}, ${lockedAt === 'christmas' ? t('nest.lockedChristmas') : t('nest.locked', { level: lockedAt })}` : label}
      style={[styles.tile, wide ? styles.tileWide : null, festive ? styles.festive : null, active ? styles.tileOn : null]}
    >
      <View style={[styles.picture, wide ? { height: 74 } : null, lockedAt ? { opacity: 0.38 } : null]}>{children}</View>
      <Txt variant="caption" color={active ? 'primaryDeep' : 'text'} center numberOfLines={2} maxFontSizeMultiplier={1.2}>{label}</Txt>
      {lockedAt ? (
        <View style={styles.lock}>
          <Ionicons name={lockedAt === 'christmas' ? 'snow' : 'lock-closed'} size={11} color={colors.violetDeep} />
          {lockedAt === 'christmas' ? null
            : <Txt variant="caption" color="violetDeep" maxFontSizeMultiplier={1.1} style={{ fontFamily: fonts.bold }}>{lockedAt}</Txt>}
        </View>
      ) : null}
      {active ? <View style={styles.check}><Ionicons name="checkmark" size={13} color={colors.onPrimary} /></View> : null}
    </Press>
  );
});

const useStyles = makeStyles(({ colors, radius }) => ({
  room: { gap: 12 },
  head: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  mirror: { width: 84, height: 84, borderRadius: 42, overflow: 'hidden', alignItems: 'center', justifyContent: 'center', backgroundColor: colors.pinkSoft, borderWidth: 3, borderColor: colors.wood },
  // Out to the edges of the page (its padding is 16), so the row slides under them instead of being cut short.
  tabRow: { marginHorizontal: -16 },
  tabs: { gap: 6, paddingHorizontal: 16 },
  tab: { minHeight: 44, paddingHorizontal: 16, borderRadius: radius.full, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.surface3 },
  tabOn: { backgroundColor: colors.pink },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  tile: {
    width: 82, minHeight: 98, borderRadius: radius.md, borderWidth: 2, borderColor: colors.border, backgroundColor: colors.surface, alignItems: 'center',
    justifyContent: 'flex-start', gap: 4, paddingTop: 8, paddingBottom: 6, paddingHorizontal: 4,
  },
  tileWide: { width: 'auto', flexGrow: 1, flexBasis: 146, maxWidth: 210, minHeight: 112 },
  festive: { borderColor: colors.pink, backgroundColor: colors.pinkSoft },
  tileOn: { borderColor: colors.primary, backgroundColor: colors.primarySoft },
  picture: { height: 56, alignItems: 'center', justifyContent: 'center' },
  // Dark things (glasses, boots) must also show in the dark theme.
  pale: { width: 62, height: 54, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: '#E6EEF6' },
  dot: { width: 46, height: 46, borderRadius: 23, borderWidth: 3, borderColor: colors.borderStrong },
  eye: { width: 46, height: 46, borderRadius: 23, alignItems: 'center', justifyContent: 'center', borderWidth: 2, borderColor: colors.borderStrong },
  pupil: { width: 28, height: 28, borderRadius: 14, backgroundColor: '#1E1F2B' },
  shine: { position: 'absolute', right: 4, top: 4, width: 9, height: 9, borderRadius: 5, backgroundColor: '#FFFFFF' },
  lock: { position: 'absolute', top: 4, right: 4, flexDirection: 'row', alignItems: 'center', gap: 2, backgroundColor: colors.violetSoft, borderRadius: 10, paddingHorizontal: 6, paddingVertical: 2 },
  check: { position: 'absolute', top: 5, right: 5, width: 20, height: 20, borderRadius: 10, backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center' },
}));
