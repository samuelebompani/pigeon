// Where Back lands: the real expo-router, layouts, src/navigation.ts and src/notifications.tsx for Android, with empty
// screens. It checks the stack of pages only: no gestures, no real keyboard, none of Android's own code.
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, sep } from 'node:path';
import { after, test } from 'node:test';

type Any = any; // eslint-disable-line @typescript-eslint/no-explicit-any
const G = globalThis as Any;
const APP = dirname(__dirname);
const pause = (ms: number) => new Promise((done) => { setTimeout(done, ms); });

// --- Stubs ------------------------------------------------------------------------------------------
const backs: Array<() => unknown> = [];
let exits = 0;
let link: string | null = null;
const links = new Set<(event: { url: string }) => void>();
let auth: Any = {};
const watchers = new Set<() => void>();
const setAuth = (next: Any) => { auth = { ...auth, ...next }; watchers.forEach((run) => run()); };
/** The tap that opened the app: how the phone answers when asked for it. */
let tap: () => Promise<Any> = async () => null;
const off = { remove: () => undefined };
const insets = { top: 0, right: 0, bottom: 0, left: 0 };
const known: Any = {
  __esModule: true, IS_DOM: false, addGlobalDomEventListener: () => () => undefined,
  Platform: { OS: 'android', select: (o: Any) => o.android ?? o.native ?? o.default },
  BackHandler: { addEventListener: (_: string, run: () => unknown) => {
    backs.push(run);
    return { remove: () => void (backs.includes(run) && backs.splice(backs.indexOf(run), 1)) };
  } },
  Keyboard: { isVisible: () => false, dismiss: () => undefined, addListener: () => off },
  Linking: { getInitialURL: async () => link, addEventListener: () => off },
  addEventListener: (_: string, run: Any) => { links.add(run); return { remove: () => links.delete(run) }; },
  createURL: (path: string) => `pigeon://${path}`, unwrapDevLaunchURL: (url: string) => url,
  StyleSheet: { create: (s: Any) => s, flatten: (s: Any) => Object.assign({}, ...[s].flat(9)), absoluteFill: {} },
  I18nManager: { getConstants: () => ({ isRTL: false }) }, UIManager: { getViewManagerConfig: () => null },
  NativeComponentRegistry: { get: () => () => null }, featureFlags: { experiment: {}, stable: {} },
  Appearance: { getColorScheme: () => 'light', addChangeListener: () => off }, AppState: { currentState: 'active', addEventListener: () => off },
  useColorScheme: () => 'light', useWindowDimensions: () => ({ width: 400, height: 800 }), useSafeAreaInsets: () => insets, useSafeAreaFrame: () => insets,
  Animated: { createAnimatedComponent: (kind: Any) => kind, add: () => 0, multiply: () => 0, event: () => () => undefined, get View() { return stub.Box; },
    Value: class { setValue() {} addListener() {} removeListener() {} interpolate() { return 0; } } },
  Easing: { bezier: () => 0, in: () => 0, out: () => 0 },
  Dimensions: { get: () => ({ width: 400, height: 800 }) },
  requireOptionalNativeModule: () => null, initialWindowMetrics: null, isLiquidGlassAvailable: () => false, processColor: () => 0,
  // The app's own
  useAuth: () => G.backStackReact.useSyncExternalStore((run: Any) => { watchers.add(run); return () => watchers.delete(run); }, () => auth),
  useTheme: () => ({ colors: {}, scheme: 'light' }), useI18n: () => ({ t: (key: string) => key }), useToast: () => ({}), useFonts: () => [true, null],
  useSecretChats: () => ({ chats: [] }), useRealtime: () => undefined, useReducedMotion: () => true, syncPushRegistration: async () => undefined,
  getNotifications: () => ({
    setNotificationHandler: () => undefined, addNotificationResponseReceivedListener: () => off,
    getLastNotificationResponseAsync: () => tap(), clearLastNotificationResponseAsync: async () => undefined,
  }),
};
/** Anything else is a component that only draws what is inside it. As a prototype, because an import copies the rest. */
const others: Any = {};
const stub = Object.setPrototypeOf(known, new Proxy(others, { get: (_, name) => {
  if (typeof name !== 'string' || name === 'then') return undefined;
  others[name] ??= name.endsWith('Context') ? G.backStackReact.createContext(insets)
    : Object.assign(({ children }: Any) => G.backStackReact.Children.toArray(children).filter(G.backStackReact.isValidElement), { expoConfig: {} });
  return others[name];
} }));

// --- The bundle: this app as Metro would build it for Android --------------------------------------------
const REAL = /^(\.|\/|react$|react\/|react-dom|scheduler$|expo-router|standard-navigation|react-fast-compare|use-latest-callback|color|nanoid|query-string)/;
const OURS = /\/(app\/(_layout|index|\(app\)\/_layout)|src\/(navigation|notifications|ui\/hardware-back))\.tsx?$/;
const ENTRY = `
  export * as React from 'react'; export { createRoot } from 'react-dom/client'; export { ExpoRoot } from 'expo-router/build/ExpoRoot';
  export { Tabs, router, usePreventRemove } from 'expo-router'; export { navigationRef } from 'expo-router/build/global-state/navigationRef';
  export * as nav from './src/navigation';
  export * as root from './app/_layout'; export * as index from './app/index'; export * as inner from './app/(app)/_layout';`;

async function load(): Promise<Any> {
  const dir = mkdtempSync(join(tmpdir(), 'back-stack-'));
  after(() => rmSync(dir, { recursive: true, force: true }));
  const outfile = join(dir, 'app.cjs');
  await require('esbuild').build({ // comes with tsx
    stdin: { contents: ENTRY, resolveDir: APP, sourcefile: 'entry.ts' }, outfile, bundle: true, platform: 'node', format: 'cjs', jsx: 'automatic', logLevel: 'error',
    mainFields: ['react-native', 'main'], resolveExtensions: ['.android.js', '.native.js', '.js', '.tsx', '.ts', '.json'], loader: { '.png': 'empty', '.xml': 'empty' },
    define: { __DEV__: 'false', 'process.env.NODE_ENV': '"production"', 'process.env.EXPO_OS': '"android"' },
    plugins: [{ name: 'stubs', setup(build: Any) {
      build.onResolve({ filter: /.*/ }, async ({ path, importer, resolveDir, kind, pluginData }: Any) => {
        if (pluginData || kind === 'entry-point') return undefined;
        const stubbed = { path, namespace: 'stub' };
        if (!REAL.test(path)) return stubbed;
        if (!path.startsWith('.') || !(resolveDir + sep).startsWith(APP + sep)) return undefined;
        const found = await build.resolve(path, { resolveDir, kind, importer, pluginData: true });
        return found.path.endsWith('.png') || OURS.test(found.path) ? found : stubbed;
      });
      build.onLoad({ filter: /.*/, namespace: 'stub' }, () => ({ contents: 'module.exports = globalThis.backStackStub;' }));
    } }],
  });
  Object.assign(G, { backStackStub: stub, window: G, HTMLIFrameElement: class {}, requestAnimationFrame: (run: () => void) => setTimeout(run, 0), cancelAnimationFrame: clearTimeout });
  // react-dom needs a page to draw on. Nothing is ever drawn.
  const node = { nodeType: 9, addEventListener: () => undefined, activeElement: null };
  G.document = node;
  G.backStackPage = () => ({ nodeType: 1, nodeName: 'DIV', tagName: 'DIV', addEventListener: () => undefined, ownerDocument: node, textContent: '' });
  const app = require(outfile);
  G.backStackReact = app.React;
  return app;
}

// --- Running it ---------------------------------------------------------------------------------------------
let app: Any;
let page: Any;
let dirty = false; // an unsaved form
let asked = 0;

function context(): Any {
  const { createElement } = app.React;
  const Empty = () => null;
  const Form = () => { app.usePreventRemove(dirty, () => { asked += 1; }); return null; };
  const files: Any = { './_layout.tsx': app.root, './index.tsx': app.index, './(app)/_layout.tsx': app.inner,
    './(app)/(tabs)/_layout.tsx': { default: () => createElement(app.Tabs, { tabBar: () => null }) }, './(app)/settings/profile.tsx': { default: Form } };
  for (const name of ['login', 'register', 'recover', 'recovery-kit', 'legal']) files[`./${name}.tsx`] = { default: Empty };
  for (const name of ['(tabs)/home', '(tabs)/profile', 'chat/[id]/index', 'chat/[id]/info', 'group/[id]', 'nest/[id]', 'games/[chatId]', 'postcard/[chatId]',
    'invite/[code]', 'secret/index', 'secret/[id]', 'settings/security', 'search', 'new-chat', 'new-group']) files[`./(app)/${name}.tsx`] = { default: Empty };
  return Object.assign((key: string) => files[key], { keys: () => Object.keys(files), resolve: (key: string) => key, id: 'app' });
}

/** The pages from the lowest to the one on screen, as addresses: "home > chat/5 > nest/5". */
function stack(state: Any = app.navigationRef.current?.getRootState()): string {
  if (!state) return '';
  const shown = state.type === 'tab' || state.routeNames.includes('home') ? [state.routes[state.index]] : state.routes.slice(0, state.index + 1);
  return shown.map((route: Any) => (route.state ? stack(route.state)
    : route.name.replace(/\/index$/, '').replace(/\[(\w+)\]/, (_: string, key: string) => route.params?.[key]) + (route.params?.msg ? `?msg=${route.params.msg}` : ''))).join(' > ');
}
const keys = (): string[] => JSON.stringify(app.navigationRef.current.getRootState()).match(/"key":"[^"]*chat\/\[id\]\/index[^"]*"/g) ?? [];
async function settle(): Promise<string> {
  for (let same = 0, last = ''; same < 6;) {
    await pause(2);
    const now = stack();
    same = now === last ? same + 1 : 0;
    last = now;
  }
  return stack();
}
async function start({ url = null, session = { user: { id: 1 } }, codes = null, answer = async () => null }: Any = {}): Promise<string> {
  page?.unmount();
  await pause(0);
  backs.length = 0;
  exits = asked = 0;
  dirty = false;
  link = url;
  tap = answer;
  app.nav.takePendingPath();
  app.nav.setCurrentPath('/');
  auth = { session: null, booting: true, pendingRecoveryCodes: null };
  page = app.createRoot(G.backStackPage());
  page.render(app.React.createElement(app.ExpoRoot, { context: context() }));
  for (let i = 0; i < 400 && !stack(); i += 1) await pause(5);
  setAuth({ session, booting: false, pendingRecoveryCodes: codes });
  return settle();
}
async function go(...paths: Array<string | ((router: Any) => void)>): Promise<string> {
  for (const path of paths) {
    if (typeof path === 'string') app.router.push(path);
    else path(app.router);
    await settle();
  }
  return stack();
}
/** Android's button: the listener added last is asked first. When nobody wants it, the app closes. */
async function back(): Promise<string> {
  if (![...backs].reverse().some((run) => run())) {
    exits += 1;
    return 'left the app';
  }
  return settle();
}
const openChat = (id: number) => (router: Any) => app.nav.openChat(router, id);
const returnToChat = (id: number, msg?: number) => (router: Any) => app.nav.returnToChat(router, id, msg);
const tapped = (chatId: number, ms: number, secret?: boolean) => async () => {
  if (ms) await pause(ms);
  return { notification: { request: { identifier: `tap-${chatId}-${ms}`, content: { data: { chatId: String(chatId), secret } } } } };
};

test('Back lands where a chat app should', async (t) => {
  app = await load();
  await t.test('a chat from anywhere opens over the list, once', async () => {
    await start();
    assert.equal(await go(openChat(5), '/nest/5', '/games/5', openChat(6), openChat(6)), 'home > chat/6');
    assert.equal(await back(), 'home');
    assert.equal(await back(), 'left the app');
  });
  await t.test('nest and games go back to the same chat', async () => {
    await start();
    await go(openChat(5));
    const before = keys();
    assert.equal(await go('/nest/5', '/games/5', returnToChat(5)), 'home > chat/5');
    assert.equal(await go('/chat/5/info', returnToChat(5, 9)), 'home > chat/5?msg=9');
    assert.deepEqual(keys(), before);
  });
  await t.test('a nest opened from the list leads to its chat, and Back to the list', async () => {
    await start();
    assert.equal(await go('/nest/5', '/games/5', returnToChat(5)), 'home > chat/5');
    assert.equal(await back(), 'home');
  });
  await t.test('another chat underneath is not turned into this one', async () => {
    await start();
    await go(openChat(6));
    const other = keys();
    assert.equal(await go('/nest/5', returnToChat(5)), 'home > chat/5');
    assert.notDeepEqual(keys(), other);
  });
  await t.test('a chat that is gone leaves only the list, even when every page says so', async () => {
    await start();
    const gone = (router: Any) => { for (let n = 0; n < 3; n += 1) app.nav.toChatList(router); };
    assert.equal(await go(openChat(7), '/chat/7/info', '/group/7', gone), 'home');
    assert.equal(await back(), 'left the app');
  });
  await t.test('the tap that opens the app opens its chat over the list', async () => {
    for (const ms of [0, 30]) {
      await start({ answer: tapped(5, ms) });
      await pause(ms + 20);
      assert.equal(await settle(), 'home > chat/5');
      assert.equal(await back(), 'home');
    }
  });
  await t.test('the same tap when signed out waits for the login', async () => {
    await start({ session: null, answer: tapped(5, 0) });
    assert.equal(stack(), 'login');
    setAuth({ session: { user: { id: 1 } } });
    assert.equal(await settle(), 'home > chat/5');
  });
  await t.test('a tap does not skip the recovery codes', async () => {
    await start({ codes: ['a'], answer: tapped(5, 0) });
    assert.equal(await go(openChat(6)), 'recovery-kit');
  });
  await t.test('login after a recovery leaves nothing underneath', async () => {
    await start({ session: null });
    assert.equal(await go('/recover', (router) => router.dismissTo('/login')), 'login');
    await go('/recover');
    setAuth({ session: { user: { id: 1 } } });
    assert.equal(await settle(), 'home');
    assert.equal(await back(), 'left the app');
  });
  await t.test('an unsaved form asks before Back, and an invite link goes back to the list', async () => {
    await start();
    dirty = true;
    await go('/settings/profile');
    assert.equal(await back(), 'home > settings/profile');
    assert.equal(asked, 1);
    assert.equal(await start({ url: 'https://pigeon.test/invite/ABC' }), 'home > invite/ABC');
    assert.equal(await go((router) => app.nav.goBack(router)), 'home');
  });
  page.unmount();
});
