import React from 'react';
import { Image, Platform, View } from 'react-native';
import { useI18n } from '../i18n';
import { getUpdates } from '../native-modules';
import { useTheme } from '../theme';
import { Button } from './Button';
import { Txt } from './Txt';

type Props = {
  children: React.ReactNode;
  fallback: (retry: () => void, error: Error) => React.ReactNode;
  /** A new value clears the error, e.g. message.updatedAt. */
  resetKey?: unknown;
  onError?: (error: Error) => void;
};

export class ErrorBoundary extends React.Component<Props, { error: Error | null }> {
  state: { error: Error | null } = { error: null };
  static getDerivedStateFromError(error: Error) {
    return { error };
  }
  componentDidCatch(error: Error) {
    console.warn('[boundary]', error?.message);
    this.props.onError?.(error);
  }
  componentDidUpdate(previous: Props) {
    if (this.state.error && previous.resetKey !== this.props.resetKey) this.setState({ error: null });
  }
  retry = () => this.setState({ error: null });
  render() {
    const { error } = this.state;
    return error ? this.props.fallback(this.retry, error) : this.props.children;
  }
}

const RELOADED_KEY = 'pigeon.chunkReload';

/** After a deploy an open tab may ask for a script that is gone. Reloading once gets the new version. */
function reloadForMissingChunk(error: Error): void {
  if (Platform.OS !== 'web' || !/chunk|dynamically imported|import(ed|ing)? module|Unexpected token '<'|bundle/i.test(error?.message ?? '')) return;
  try {
    if (Date.now() - Number(window.sessionStorage.getItem(RELOADED_KEY) ?? 0) < 60_000) return;
    window.sessionStorage.setItem(RELOADED_KEY, String(Date.now()));
    window.location.reload();
  } catch {
    // the button is still there
  }
}

/** When "restart" was last pressed. Outside the component, and on the web outside the page: a restart must not forget it. */
const RETRIED_KEY = 'pigeon.crashRetry';
let lastRetry = 0;
function triedJustNow(): boolean {
  let last = lastRetry;
  lastRetry = Date.now();
  if (Platform.OS === 'web') {
    try {
      last = Number(window.sessionStorage.getItem(RETRIED_KEY) ?? 0);
      window.sessionStorage.setItem(RETRIED_KEY, String(lastRetry));
    } catch {
      // then only this page remembers
    }
  }
  return lastRetry - last < 30_000;
}

function CrashScreen({ retry, onStuck }: { retry: () => void; onStuck: () => Promise<void> }) {
  const { colors } = useTheme();
  const { t } = useI18n();
  const reload = () => {
    if (Platform.OS === 'web') window.location.reload();
    else (getUpdates()?.reloadAsync() ?? Promise.reject(new Error('no updates module'))).catch(retry);
  };
  // First the gentle way. If this screen is back at once, what is saved on the device may be the reason.
  const restart = () => {
    if (triedJustNow()) void Promise.race([onStuck(), new Promise((done) => setTimeout(done, 3000))]).catch(() => undefined).then(reload);
    else if (Platform.OS === 'web') reload();
    else retry();
  };
  return (
    <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: 12, padding: 28, backgroundColor: colors.bg }}>
      {/* A plain picture on purpose: an animation may be what broke. */}
      <Image source={require('../../assets/icon.png')} style={{ width: 96, height: 96, borderRadius: 24 }} />
      <Txt variant="title" center>{t('crash.title')}</Txt>
      <Txt color="muted" center style={{ maxWidth: 340 }}>{t('crash.body')}</Txt>
      <Button title={t('crash.restart')} onPress={restart} style={{ marginTop: 8 }} />
    </View>
  );
}

/** Around the whole app. Needs I18nProvider and ThemeProvider above it. */
export function RootErrorBoundary({ children, onStuck }: { children: React.ReactNode; onStuck: () => Promise<void> }) {
  return (
    <ErrorBoundary onError={reloadForMissingChunk} fallback={(retry) => <CrashScreen retry={retry} onStuck={onStuck} />}>{children}</ErrorBoundary>
  );
}

function BrokenBubble() {
  const { colors, radius } = useTheme();
  const { t } = useI18n();
  return (
    <View style={{ alignSelf: 'center', margin: 6, paddingHorizontal: 12, paddingVertical: 8, borderRadius: radius.sm, backgroundColor: colors.surface3 }}>
      <Txt variant="small">{t('crash.bubble')}</Txt>
    </View>
  );
}

/** Around each message bubble: one bad message must not take the conversation down. */
export function BubbleBoundary({ children, resetKey }: { children: React.ReactNode; resetKey?: unknown }) {
  return <ErrorBoundary resetKey={resetKey} fallback={() => <BrokenBubble />}>{children}</ErrorBoundary>;
}
