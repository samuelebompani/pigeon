// The "Server" tab of the admin page: is the machine well, how full it is, who comes in. Numbers only.
import React, { useCallback, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, View } from 'react-native';
import { useFocusEffect } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import type { AdminServer, ServerHistorySlot, ServerLevel } from '@pigeon/shared';
import { ApiRequestError } from '../data/http';
import { formatTime } from '../format';
import { useErrorText, useI18n } from '../i18n';
import { isAppVisible, onAppVisible } from '../lifecycle';
import { makeStyles, useTheme } from '../theme';
import { Button, Txt } from '../ui';
import { account } from './account';
import { formatBytes, formatUptime } from './logic';

/** Often enough to watch a problem, rare enough to weigh nothing. */
const REFRESH_MS = 30_000;

export type ServerState = { data: AdminServer | null; error: string | null; missing: boolean; reload: () => Promise<void> };

/** Loads the numbers, and again every half a minute while the page is in sight. */
export function useServerStatus(enabled: boolean): ServerState {
  const errorText = useErrorText();
  const [state, setState] = useState<Omit<ServerState, 'reload'>>({ data: null, error: null, missing: false });
  const latest = useRef(0);
  const reload = useCallback(async () => {
    const mine = ++latest.current;
    try {
      const data = await account.adminServer();
      if (mine === latest.current) setState({ data, error: null, missing: false });
    } catch (err) {
      if (mine !== latest.current) return;
      // A server from before this page existed.
      const missing = err instanceof ApiRequestError && err.status === 404;
      setState((now) => ({ data: now.data, error: missing ? null : errorText(err), missing }));
    }
  }, [errorText]);
  useFocusEffect(useCallback(() => {
    if (!enabled) return undefined;
    void reload();
    const timer = setInterval(() => { if (isAppVisible()) void reload(); }, REFRESH_MS);
    const stop = onAppVisible((visible) => { if (visible) void reload(); });
    return () => { clearInterval(timer); stop(); };
  }, [enabled, reload]));
  return { ...state, reload };
}

function useLevelLook() {
  const { colors } = useTheme();
  return (level: ServerLevel) => ({
    ok: { icon: 'checkmark-circle' as const, ink: colors.greenStrong, soft: colors.greenSoft },
    warn: { icon: 'alert-circle' as const, ink: colors.beakDeep, soft: colors.beakSoft },
    bad: { icon: 'warning' as const, ink: colors.red, soft: colors.redSoft },
  })[level];
}

/** All in one look: well, or what needs attention. */
export function ServerBanner({ state, onPress }: { state: ServerState; onPress?: () => void }) {
  const { t } = useI18n();
  const styles = useStyles();
  const { colors } = useTheme();
  const look = useLevelLook();
  const { data } = state;
  if (!data) return null;
  const { icon, ink, soft } = look(data.level);
  const content = (
    <>
      <Ionicons name={icon} size={26} color={ink} />
      <View style={{ flex: 1, gap: 2 }}>
        <Txt variant="label" style={{ fontSize: 15 }}>{t(`admin.server.${data.level}`)}</Txt>
        {data.problems.length === 0
          ? <Txt variant="caption" color="muted">{t('admin.server.okHint', { time: formatUptime(data.app.uptimeS) })}</Txt>
          : data.problems.map((p) => <Txt key={p.code} variant="caption">{t(`admin.server.problem.${p.code}`)}</Txt>)}
      </View>
      {onPress ? <Ionicons name="chevron-forward" size={18} color={colors.muted} /> : null}
    </>
  );
  const box = [styles.banner, { backgroundColor: soft }];
  return onPress
    ? <Pressable testID="server-banner" onPress={onPress} accessibilityRole="button" style={box}>{content}</Pressable>
    : <View testID="server-banner" style={box}>{content}</View>;
}

function Card({ title, note, half, children }: { title: string; note?: string; half: boolean; children: React.ReactNode }) {
  const styles = useStyles();
  return (
    <View style={[styles.card, half ? styles.half : styles.full]}>
      <View style={styles.between}>
        <Txt variant="heading" style={{ fontSize: 15.5, flexShrink: 1 }}>{title}</Txt>
        {note ? <Txt variant="caption" color="muted">{note}</Txt> : null}
      </View>
      {children}
    </View>
  );
}

/** How full something is. The colour changes only with a problem, and the banner then says it in words. */
function Meter({ label, percent, text, level }: { label: string; percent: number; text: string; level: ServerLevel }) {
  const styles = useStyles();
  const { colors } = useTheme();
  const look = useLevelLook();
  const { icon, ink } = look(level);
  const width = Math.min(100, Math.max(0, Math.round(percent)));
  return (
    <View style={{ gap: 5 }} accessible accessibilityLabel={`${label}: ${width}%, ${text}`}>
      <View style={styles.between}>
        <View style={styles.row}>
          {level === 'ok' ? null : <Ionicons name={icon} size={15} color={ink} />}
          <Txt variant="label">{label}</Txt>
        </View>
        <Txt variant="caption" color="muted">{text}</Txt>
      </View>
      <View style={styles.track}><View style={[styles.fill, { width: `${width}%`, backgroundColor: level === 'ok' ? colors.primary : ink }]} /></View>
    </View>
  );
}

function Row({ label, value }: { label: string; value: string | number }) {
  const styles = useStyles();
  return (
    <View style={styles.between}>
      <Txt variant="caption" style={{ flex: 1 }}>{label}</Txt>
      <Txt variant="label">{value}</Txt>
    </View>
  );
}

/** The last day in half hours. Touching or pointing at a bar tells its time and value. */
function DayBars({ history, pick, unit = '', floor, title }: {
  history: AdminServer['history']; pick: (slot: ServerHistorySlot) => number; unit?: string; floor: number; title: string;
}) {
  const { t } = useI18n();
  const styles = useStyles();
  const { colors } = useTheme();
  const [at, setAt] = useState<number | null>(null);
  const values = history.map((slot) => (slot ? pick(slot) : null));
  const peak = Math.max(0, ...values.map((v) => v ?? 0));
  const scale = Math.max(floor, peak);
  const shown = at === null ? null : history[at];
  const known = history.filter((slot) => slot !== null);
  const reading = shown ? `${formatTime(shown.at)} · ${pick(shown)}${unit}` : t('admin.peak', { count: `${peak}${unit}` });
  return (
    <View style={{ gap: 6 }} accessible accessibilityLabel={`${title}, ${t('admin.peak', { count: `${peak}${unit}` })}`}>
      <View style={styles.between}>
        <Txt variant="label">{title}</Txt>
        <Txt variant="caption" color="muted">{reading}</Txt>
      </View>
      <View style={styles.bars}>
        {values.map((value, i) => (
          <Pressable
            key={i} focusable={false} style={styles.slot}
            onPress={() => setAt(at === i ? null : i)} onHoverIn={() => setAt(i)} onHoverOut={() => setAt(null)}
          >
            {/* Nothing where the server was off, a thin line where the number was zero. */}
            {value === null ? null : (
              <View style={[styles.bar, { height: `${Math.max(3, (value / scale) * 100)}%`, backgroundColor: value === 0 ? colors.border : at === i ? colors.primaryDeep : colors.primary }]} />
            )}
          </Pressable>
        ))}
      </View>
      <View style={styles.between}>
        <Txt variant="caption" color="muted">{t('admin.server.dayAgo')}</Txt>
        <Txt variant="caption" color="muted">{known.length === 0 ? t('admin.server.collecting') : t('admin.server.now')}</Txt>
      </View>
    </View>
  );
}

export function ServerPanel({ state, half }: { state: ServerState; half: boolean }) {
  const { t } = useI18n();
  const styles = useStyles();
  const { colors } = useTheme();
  const { data, error, missing } = state;
  if (!data) {
    return (
      <View style={styles.empty}>
        {missing ? <Txt center color="muted">{t('admin.server.missing')}</Txt>
          : error ? <><Txt center>{error}</Txt><Button title={t('common.retry')} onPress={() => void state.reload()} /></>
            : <ActivityIndicator color={colors.primary} />}
      </View>
    );
  }
  const { machine, app, database, access, history } = data;
  const levelOf = (...codes: string[]): ServerLevel => data.problems.find((p) => codes.includes(p.code))?.level ?? 'ok';
  const share = (part: number, whole: number) => (whole > 0 ? (part / whole) * 100 : 0);
  const of = (part: number, whole: number) => t('admin.server.of', { used: formatBytes(part), total: formatBytes(whole) });
  const ms = (value: number) => `${value} ms`;
  const diskUsed = machine.diskTotal - machine.diskFree;
  return (
    <>
      <View style={styles.full}><ServerBanner state={state} /></View>
      {error ? <Txt variant="caption" color="red" style={styles.full}>{error}</Txt> : null}

      <Card half={half} title={t('admin.server.machine')}>
        <Meter label={t('admin.server.memory')} percent={share(machine.memoryUsed, machine.memoryTotal)} text={of(machine.memoryUsed, machine.memoryTotal)} level={levelOf('memory')} />
        <Meter label={t('admin.server.cpu')} percent={machine.cpuPercent} text={`${machine.cpuPercent}% · ${t('admin.server.cores', { count: machine.cores })}`} level={levelOf('cpu')} />
        <Meter label={t('admin.server.disk')} percent={share(diskUsed, machine.diskTotal)} text={t('admin.server.free', { size: formatBytes(machine.diskFree) })} level={levelOf('disk')} />
        <Row label={t('admin.server.machineUptime')} value={formatUptime(machine.uptimeS)} />
      </Card>

      <Card half={half} title={t('admin.server.access')} note="24 h">
        <Row label={t('admin.server.online')} value={access.online} />
        <Row label={t('admin.server.devices')} value={`${access.devices24h} · ${t('admin.server.inWeek', { count: access.devices7d })}`} />
        <Row label={t('admin.server.logins')} value={access.logins24h} />
        <Row label={t('admin.server.failedLogins')} value={access.failedLogins24h} />
        <Row label={t('admin.newUsers')} value={access.signups24h} />
      </Card>

      <Card half={false} title={t('admin.server.day')}>
        <View style={[styles.charts, half ? { flexDirection: 'row', flexWrap: 'wrap' } : null]}>
          {([
            ['memory', (s) => s.memory, '%', 100], ['cpu', (s) => s.cpu, '%', 100],
            ['online', (s) => s.online, '', 4], ['failedLogins', (s) => s.failedLogins, '', 4],
          ] as Array<['memory' | 'cpu' | 'online' | 'failedLogins', (s: ServerHistorySlot) => number, string, number]>).map(([key, pick, unit, floor]) => (
            <View key={key} style={half ? styles.half : null}>
              <DayBars title={t(`admin.server.${key}`)} history={history} pick={pick} unit={unit} floor={floor} />
            </View>
          ))}
        </View>
      </Card>

      <Card half={half} title={t('admin.server.program')}>
        <Row label={t('admin.server.memory')} value={app.memoryLimit ? of(app.memory, app.memoryLimit) : formatBytes(app.memory)} />
        <Row label={t('admin.server.response')} value={ms(app.responseMs)} />
        <Row label={t('admin.server.requests')} value={access.requests24h} />
        <Row label={t('admin.server.errors')} value={access.errors24h} />
        <Row label={t('admin.server.programUptime')} value={formatUptime(app.uptimeS)} />
      </Card>

      <Card half={half} title={t('admin.server.database')}>
        <Row label={t('admin.server.size')} value={formatBytes(database.bytes)} />
        <Row label={t('admin.server.answer')} value={ms(database.answerMs)} />
        <Row label={t('admin.server.connections')} value={database.connections} />
      </Card>
    </>
  );
}

const useStyles = makeStyles(({ colors, radius, shadow }) => ({
  full: { width: '100%' },
  half: { flexGrow: 1, flexBasis: '47%' },
  empty: { width: '100%', alignItems: 'center', gap: 14, paddingVertical: 48, paddingHorizontal: 20 },
  banner: { width: '100%', flexDirection: 'row', alignItems: 'center', gap: 12, borderRadius: radius.lg, padding: 14 },
  card: {
    backgroundColor: colors.surface, borderRadius: radius.xl, borderWidth: 1, borderColor: colors.border, padding: 14, gap: 12, ...shadow.sm,
  },
  row: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  between: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  track: { height: 8, borderRadius: 4, backgroundColor: colors.surface3, overflow: 'hidden' },
  fill: { height: '100%', borderRadius: 4, minWidth: 3 },
  charts: { gap: 20 },
  bars: { height: 72, flexDirection: 'row', alignItems: 'flex-end', borderBottomWidth: 1, borderBottomColor: colors.border },
  slot: { flex: 1, height: '100%', justifyContent: 'flex-end', paddingHorizontal: 0.75 },
  bar: { width: '100%', borderTopLeftRadius: 3, borderTopRightRadius: 3 },
}));
