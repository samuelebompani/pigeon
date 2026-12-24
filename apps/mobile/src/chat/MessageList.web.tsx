import React, { useCallback, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useI18n } from '../i18n';
import { useTheme } from '../theme';
import type { MessageListProps } from './list-types';

/** Rows drawn at first, added at each end, and kept at most. */
const FIRST = 45;
const CHUNK = 30;
const MOST = 170;
/** Distance from an edge at which more rows are drawn. */
const EDGE = 900;
const NEAR_END = 90;

/** What must not move on screen: the end of the conversation, or a row at a distance from the top of the window. */
type Hold = { key: string; top: number } | 'end';
type Span = { from: string | null; to: string | null };

/**
 * Browsers: a plain scrolling column in reading order, so selecting text, the wheel, the keyboard and screen readers
 * work as on any page. Only a window of rows exists. Whatever changes (older messages, a photo, a new reaction), the
 * row being read stays where it is: after each change the scroll position is worked out again from it.
 */
export function MessageList({ rows, renderRow, hasMore, onLoadOlder, onAtEnd, head, tail, ref }: MessageListProps) {
  const { t } = useI18n();
  const { colors } = useTheme();
  const box = useRef<HTMLDivElement>(null);
  const inner = useRef<HTMLDivElement>(null);
  const hold = useRef<Hold>('end');
  const atEnd = useRef(true);
  // Keys rather than positions: older rows arriving in front must not shift the window. Null: up to that end.
  const [span, setSpan] = useState<Span>({ from: null, to: null });

  const index = useMemo(() => new Map(rows.map((row, i) => [row.key, i])), [rows]);
  const end = span.to === null ? rows.length : (index.get(span.to) ?? rows.length - 1) + 1;
  const start = Math.min(Math.max(0, end - 1), span.from === null ? Math.max(0, end - FIRST) : index.get(span.from) ?? Math.max(0, end - FIRST));
  const latest = useRef({ rows, start, end, hasMore, onLoadOlder, onAtEnd });
  latest.current = { rows, start, end, hasMore, onLoadOlder, onAtEnd };

  const nodeOf = (key: string) => inner.current?.querySelector<HTMLElement>(`[data-row="${CSS.escape(key)}"]`) ?? null;

  /** Puts the held row back in its place. */
  const settle = useCallback(() => {
    const el = box.current;
    if (!el) return;
    if (hold.current === 'end') {
      if (latest.current.end === latest.current.rows.length) el.scrollTop = el.scrollHeight;
      return;
    }
    const node = nodeOf(hold.current.key);
    if (!node) return;
    const moved = node.offsetTop - el.scrollTop - hold.current.top;
    if (Math.abs(moved) >= 1) el.scrollTop += moved;
  }, []);

  const look = useCallback(() => {
    const el = box.current;
    if (!el || el.clientHeight === 0) return;
    // On the way to a row that is not drawn yet: this position means nothing.
    if (hold.current !== 'end' && !nodeOf(hold.current.key) && latest.current.rows.some((r) => r.key === (hold.current as { key: string }).key)) return;
    const { rows: all, start: from, end: to, hasMore: more, onLoadOlder: older, onAtEnd: tell } = latest.current;
    const below = el.scrollHeight - el.scrollTop - el.clientHeight;
    const end_ = to === all.length && below < NEAR_END;
    if (to === all.length && below < 4) hold.current = 'end';
    else {
      const children = inner.current?.querySelectorAll<HTMLElement>('[data-row]') ?? [];
      let low = 0;
      let high = children.length - 1;
      while (low < high) {
        const middle = (low + high) >> 1;
        if (children[middle].offsetTop + children[middle].offsetHeight > el.scrollTop) high = middle;
        else low = middle + 1;
      }
      const first = children[low];
      if (first) hold.current = { key: first.dataset.row as string, top: first.offsetTop - el.scrollTop };
    }
    if (atEnd.current !== end_) {
      atEnd.current = end_;
      tell(end_);
    }
    if (el.scrollTop < EDGE) {
      if (from > 0) {
        const nextFrom = Math.max(0, from - CHUNK);
        const nextTo = Math.min(to, nextFrom + MOST);
        setSpan({ from: all[nextFrom].key, to: nextTo >= all.length ? null : all[nextTo - 1].key });
      } else if (more) older();
    } else if (below < EDGE && to < all.length) {
      const nextTo = Math.min(all.length, to + CHUNK);
      setSpan({ from: all[Math.max(from, nextTo - MOST)].key, to: nextTo >= all.length ? null : all[nextTo - 1].key });
    }
  }, []);

  useLayoutEffect(() => {
    settle();
    // A short window may need more rows straight away.
    const frame = requestAnimationFrame(look);
    return () => cancelAnimationFrame(frame);
  }, [rows, start, end, hasMore, settle, look]);

  useEffect(() => {
    const observer = new ResizeObserver(() => settle());
    if (inner.current) observer.observe(inner.current);
    if (box.current) observer.observe(box.current);
    return () => observer.disconnect();
  }, [settle]);

  useImperativeHandle(ref, () => ({
    scrollToRow: (key) => {
      const { rows: all } = latest.current;
      const at = all.findIndex((row) => row.key === key);
      if (at < 0) return;
      hold.current = { key, top: Math.round((box.current?.clientHeight ?? 600) * 0.3) };
      const to = Math.min(all.length, at + CHUNK);
      setSpan({ from: all[Math.max(0, at - CHUNK)].key, to: to >= all.length ? null : all[to - 1].key });
      settle();
    },
    scrollToEnd: (animated) => {
      const el = box.current;
      const smooth = animated && latest.current.end === latest.current.rows.length && el !== null
        && el.scrollHeight - el.scrollTop - el.clientHeight < 1600 && !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      if (smooth) {
        el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' });
        return;
      }
      hold.current = 'end';
      setSpan({ from: null, to: null });
      settle();
    },
  }), [settle]);

  // --- Keyboard: the list is one tab stop, arrows go from message to message, Enter opens the menu of a right click.
  const isRow = (target: EventTarget) => (target as HTMLElement).dataset?.row !== undefined;
  const openMenu = (row: HTMLElement) => {
    const area = row.querySelector<HTMLElement>('[data-menu]');
    if (!area) return;
    const { left, top, height } = area.getBoundingClientRect();
    area.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: left + 20, clientY: top + Math.min(height, 40) }));
  };
  const onKeyDown = (event: React.KeyboardEvent) => {
    const el = box.current;
    if (!el || event.ctrlKey || event.altKey || event.metaKey || (event.target !== el && !isRow(event.target))) return;
    if (event.key === 'Enter' && event.target !== el) {
      event.preventDefault();
      openMenu(event.target as HTMLElement);
    } else if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
      const all = [...el.querySelectorAll<HTMLElement>('[data-row]')];
      const at = all.indexOf(event.target as HTMLElement);
      const next = at >= 0 ? all[at + (event.key === 'ArrowUp' ? -1 : 1)]
        : all.filter((row) => row.offsetTop < el.scrollTop + el.clientHeight - 20).at(-1); // the last one in sight
      event.preventDefault();
      next?.focus({ preventScroll: true });
      next?.scrollIntoView({ block: 'nearest' });
    }
  };
  const ring = (event: React.FocusEvent, on: boolean) => {
    const target = event.target as HTMLElement;
    if (target !== box.current && !isRow(target)) return;
    target.style.outline = on && target.matches(':focus-visible') ? `2px solid ${colors.focus}` : 'none';
    target.style.outlineOffset = '-2px';
    target.style.borderRadius = '14px';
  };

  return (
    <div
      ref={box}
      onScroll={look}
      onKeyDown={onKeyDown}
      onFocus={(event) => ring(event, true)}
      onBlur={(event) => ring(event, false)}
      onContextMenu={(event) => {
        // The menu key of the keyboard points at the row itself, a mouse at something inside it.
        if (!isRow(event.target)) return;
        event.preventDefault();
        if (event.target === document.activeElement) openMenu(event.target as HTMLElement);
      }}
      aria-label={t('chat.messageList')}
      tabIndex={0}
      role="log"
      data-testid="message-list"
      style={{ flex: 1, minHeight: 0, overflowY: 'auto', overflowX: 'hidden', overflowAnchor: 'none', overscrollBehavior: 'contain', position: 'relative', outline: 'none' }}
    >
      <div ref={inner} style={{ minHeight: '100%', display: 'flex', flexDirection: 'column', justifyContent: 'flex-end', paddingBottom: 8, boxSizing: 'border-box' }}>
        {start === 0 ? head : null}
        {rows.slice(start, end).map((row) => <div key={row.key} data-row={row.key} tabIndex={-1}>{renderRow(row)}</div>)}
        {end === rows.length ? tail : null}
      </div>
    </div>
  );
}
