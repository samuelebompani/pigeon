// Cards above the chats: at most one at a time, and every suggestion can be sent away for good.
import React, { useEffect, useState } from 'react';
import { View } from 'react-native';
import { useRouter } from 'expo-router';
import type { MeV2 } from '@pigeon/shared';
import { PipPoster, type PipPose } from '../components/PipPoster';
import { useSettings } from '../data';
import { useI18n } from '../i18n';
import { enablePushOnDevice, getPushStatus, type PushStatus } from '../push';
import { useAccount } from '../settings/account';
import { storage } from '../storage';
import { Button, IconButton, makeStyles, Txt } from '../ui';
import { useAction } from './useAction';

/** Chats somebody has before the app starts to suggest things. */
const SETTLED_IN = 3;
const KEYS = { push: 'pigeon.hint.push', lastSeen: 'pigeon.hint.lastSeen' } as const;
type Hint = keyof typeof KEYS;

function Card({ pose, title, body, children, onClose, tone }: {
  pose: PipPose; title: string; body: string; children: React.ReactNode; onClose?: () => void; tone: 'pink' | 'primary';
}) {
  const styles = useStyles();
  const { t } = useI18n();
  return (
    <View style={[styles.card, tone === 'pink' ? styles.pink : null]}>
      <PipPoster pose={pose} size={64} />
      <View style={{ flex: 1, gap: 4 }}>
        <Txt variant="heading" style={onClose ? { paddingRight: 32 } : null}>{title}</Txt>
        <Txt variant="small" color="text">{body}</Txt>
        <View style={styles.buttons}>{children}</View>
      </View>
      {onClose ? <IconButton icon="close" label={t('common.close')} size={36} iconSize={18} onPress={onClose} style={styles.close} /> : null}
    </View>
  );
}

export function Notices({ me, chatCount, quiet }: { me: MeV2; chatCount: number; /** Something more important waits below. */ quiet: boolean }) {
  const { t } = useI18n();
  const router = useRouter();
  const { update } = useSettings();
  const { acceptTerms } = useAccount();
  const { busy, run } = useAction();
  const [closed, setClosed] = useState<Record<Hint, boolean> | null>(null);
  const [answered, setAnswered] = useState(false);
  const [push, setPush] = useState<PushStatus | null>(null);
  useEffect(() => {
    let active = true;
    void Promise.all([storage.get(KEYS.push), storage.get(KEYS.lastSeen), getPushStatus().catch(() => null)]).then(([a, b, status]) => {
      if (!active) return;
      setClosed({ push: a === '1', lastSeen: b === '1' });
      setPush(status);
    });
    return () => {
      active = false;
    };
  }, []);
  const close = (hint: Hint) => {
    setAnswered(true);
    setClosed((now) => (now ? { ...now, [hint]: true } : now));
    void storage.set(KEYS[hint], '1');
  };

  if (me.needsTermsAcceptance) {
    return (
      <Card pose="read" tone="pink" title={t('home.terms.title')} body={t('home.terms.body')}>
        <Button title={t('home.terms.accept')} size="sm" loading={busy === 'terms'} onPress={() => void run('terms', acceptTerms, t('profile.termsAccepted'))} />
        <Button title={t('home.terms.read')} size="sm" variant="ghost" onPress={() => router.push('/legal' as never)} />
      </Card>
    );
  }
  // One suggestion per visit, and none before there is something to use it for.
  if (!closed || answered || quiet || chatCount < SETTLED_IN) return null;
  if (!closed.push && (push === 'off' || push === 'needsInstall')) {
    return (
      <Card pose="coo" tone="primary" title={t('home.push.title')} body={t(push === 'off' ? 'home.push.body' : 'home.push.install')} onClose={() => close('push')}>
        <Button
          title={t(push === 'off' ? 'home.push.on' : 'home.push.how')} size="sm" loading={busy === 'push'}
          onPress={() => {
            if (push === 'needsInstall') {
              router.push('/settings/notifications' as never);
              return;
            }
            void run('push', async () => {
              const result = await enablePushOnDevice();
              setPush(result === 'enabled' ? 'enabled' : 'denied');
              setAnswered(true);
              if (result !== 'enabled') router.push('/settings/notifications' as never);
            });
          }}
        />
      </Card>
    );
  }
  if (!closed.lastSeen && !me.showLastSeen) {
    return (
      <Card pose="peck" tone="primary" title={t('home.lastSeen.title')} body={t('home.lastSeen.body')} onClose={() => close('lastSeen')}>
        <Button title={t('home.lastSeen.on')} size="sm" loading={busy === 'seen'} onPress={() => void run('seen', () => update({ showLastSeen: true }), t('profile.prefsSaved')).then((ok) => ok && setAnswered(true))} />
        <Button title={t('home.lastSeen.no')} size="sm" variant="ghost" onPress={() => close('lastSeen')} />
      </Card>
    );
  }
  return null;
}

const useStyles = makeStyles(({ colors, radius }) => ({
  card: { flexDirection: 'row', gap: 10, alignItems: 'center', marginHorizontal: 12, marginBottom: 10, padding: 12, borderRadius: radius.lg, backgroundColor: colors.primarySoft },
  pink: { backgroundColor: colors.pinkSoft },
  buttons: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 4 },
  close: { position: 'absolute', top: 4, right: 4 },
}));
