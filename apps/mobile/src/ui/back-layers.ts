/**
 * Browser Back for things that open over a screen (sheets, menus, dialogs, photos).
 *
 * While at least one is open, one spare history entry with the same address sits on top of the screen's entry. Back
 * lands on the screen's own entry again: the top layer closes, and the router never hears of it.
 *
 * expo-router counts its own entries, so it must not notice the spare one. Its calls go through here: a push takes the
 * place of the spare entry, a replace is repeated on the entry below, and a move back goes one step further.
 */
type Close = () => void;
type Op = { op: 'push' | 'replace'; state: unknown; url?: string | URL | null } | { op: 'go'; delta: number };
type Win = Pick<Window, 'history' | 'location' | 'addEventListener'>;

const MARK = 'pigeonLayer';
/** Browsers answer in a few milliseconds; this only avoids waiting forever. */
const GIVE_UP_MS = 1000;

export function createBackLayers(win: Win): { open: (close: Close) => () => void } {
  const { history } = win;
  const raw = {
    push: history.pushState.bind(history), replace: history.replaceState.bind(history), go: history.go.bind(history),
  };
  const layers: Close[] = [];
  /** We are on the spare entry. */
  let spare = false;
  let spareId: unknown;
  /** What the router wrote while the spare entry was on top: the entry below still needs it. */
  let below: Extract<Op, { op: 'push' | 'replace' }> | null = null;
  /** We are stepping off the spare entry; router calls wait, or the late step back would undo them. */
  let leaving: ReturnType<typeof setTimeout> | null = null;
  /** The router itself is moving back. */
  let routerMoves = false;
  const waiting: Op[] = [];
  let scheduled = false;

  const idNow = () => (history.state as { id?: unknown } | null)?.id;
  const marked = () => Boolean((history.state as Record<string, unknown> | null)?.[MARK]);

  // A moment later, so that "close this and open that" settles first.
  const settleSoon = () => {
    if (scheduled) return;
    scheduled = true;
    setTimeout(() => {
      scheduled = false;
      if (leaving || routerMoves) return;
      if (layers.length > 0 && !spare) {
        spareId = idNow();
        spare = true;
        raw.push({ ...(history.state as object | null), [MARK]: true }, '', win.location.href);
      } else if (layers.length === 0 && spare) leave();
    }, 0);
  };

  const leave = () => {
    leaving = setTimeout(left, GIVE_UP_MS);
    raw.go(-1);
  };
  const landedBelow = () => {
    spare = false;
    if (below) raw.replace(below.state, '', below.url);
    below = null;
  };
  const left = () => {
    if (leaving) clearTimeout(leaving);
    leaving = null;
    landedBelow();
    while (waiting.length > 0 && !leaving) run(waiting.shift() as Op);
    settleSoon();
  };

  const run = (op: Op): void => {
    if (leaving) {
      waiting.push(op);
      return;
    }
    if (op.op === 'go') {
      routerMoves = op.delta !== 0;
      raw.go(spare && op.delta < 0 ? op.delta - 1 : op.delta);
    } else if (!spare) {
      // A push that waited may be the repeat of one that has already been done.
      const repeat = op.op === 'push' && idNow() !== undefined && idNow() === (op.state as { id?: unknown } | null)?.id;
      raw[repeat ? 'replace' : op.op](op.state, '', op.url);
    } else if (op.op === 'replace') {
      below = op;
      raw.replace({ ...(op.state as object | null), [MARK]: true }, '', op.url);
    } else if (below) {
      leave();
      waiting.push(op);
    } else {
      spare = false;
      raw.replace(op.state, '', op.url);
    }
    settleSoon();
  };
  history.pushState = (state, _title, url) => run({ op: 'push', state, url });
  history.replaceState = (state, _title, url) => run({ op: 'replace', state, url });
  history.go = (delta = 0) => run({ op: 'go', delta });

  win.addEventListener('popstate', (event) => {
    const sameScreen = idNow() === spareId && !marked();
    if (leaving) {
      if (sameScreen) event.stopImmediatePropagation();
      else below = null;
      left();
      return;
    }
    if (marked()) {
      // Forward, onto a spare entry whose layer is long closed: step off again.
      spare = true;
      spareId = idNow();
    } else if (routerMoves) {
      spare = false;
      below = null;
    } else if (spare && sameScreen) {
      event.stopImmediatePropagation();
      landedBelow();
      layers[layers.length - 1]?.();
    } else if (spare) {
      // Several steps at once, from the browser's history list.
      spare = false;
      below = null;
      for (const close of [...layers].reverse()) close();
    }
    routerMoves = false;
    settleSoon();
  }, { capture: true });

  return {
    open: (close) => {
      layers.push(close);
      settleSoon();
      return () => {
        const at = layers.indexOf(close);
        if (at >= 0) layers.splice(at, 1);
        settleSoon();
      };
    },
  };
}
