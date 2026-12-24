import React, { useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react';
import { FlatList, Platform, View, type NativeScrollEvent, type NativeSyntheticEvent } from 'react-native';
import { KEYBOARD_DISMISS } from '../ui';
import type { MessageListProps } from './list-types';
import type { Row } from './rows';

const NEAR_END = 90;
const CHUNK = 40;

/**
 * Phones: an inverted FlatList, so the newest message needs no scrolling and only visible rows exist.
 * A jump far back starts the list next to its target ("skip" hides the newer rows, which come back on the way
 * down): FlatList cannot measure rows it has never drawn. `MessageList.web.tsx` is the browser's version.
 */
export function MessageList({ rows, renderRow, hasMore, onLoadOlder, onAtEnd, head, tail, ref }: MessageListProps) {
  const list = useRef<React.ComponentRef<typeof FlatList<Row>>>(null);
  // The key of the newest row shown while looking at the past; null means "follow the conversation".
  const [until, setUntil] = useState<string | null>(null);
  const newestFirst = useMemo(() => [...rows].reverse(), [rows]);
  const skip = until === null ? 0 : Math.max(0, newestFirst.findIndex((r) => r.key === until));
  const data = useMemo(() => (skip > 0 ? newestFirst.slice(skip) : newestFirst), [newestFirst, skip]);
  const target = useRef<string | null>(null);
  const atEnd = useRef(true);

  const tellEnd = useCallback((value: boolean) => {
    if (atEnd.current === value) return;
    atEnd.current = value;
    onAtEnd(value);
  }, [onAtEnd]);

  const settle = useCallback(() => {
    const key = target.current;
    const index = key ? data.findIndex((r) => r.key === key) : -1;
    if (index < 0) return;
    target.current = null;
    requestAnimationFrame(() => {
      try {
        list.current?.scrollToIndex({ index, viewPosition: 0.6, animated: false });
      } catch {
        // onScrollToIndexFailed takes over
      }
    });
  }, [data]);

  useImperativeHandle(ref, () => ({
    scrollToRow: (key) => {
      const index = newestFirst.findIndex((r) => r.key === key);
      if (index < 0) return;
      target.current = key;
      // A few newer rows below the target give it something to stand on.
      setUntil(index > 12 ? newestFirst[index - 8].key : null);
      tellEnd(index <= 2);
      setTimeout(() => settleRef.current(), 60);
    },
    scrollToEnd: (animated) => {
      const jump = until !== null;
      setUntil(null);
      requestAnimationFrame(() => list.current?.scrollToOffset({ offset: 0, animated: animated && !jump }));
      tellEnd(true);
    },
  }), [newestFirst, tellEnd, until]);
  const size = useRef(data.length);
  size.current = data.length;
  const retry = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => {
    if (retry.current) clearTimeout(retry.current);
  }, []);
  const settleRef = useRef(settle);
  settleRef.current = settle;

  const showNewer = useCallback(() => {
    if (skip === 0) return;
    const next = skip - CHUNK;
    setUntil(next > 0 ? newestFirst[next].key : null);
  }, [newestFirst, skip]);

  const onScroll = useCallback((event: NativeSyntheticEvent<NativeScrollEvent>) => {
    tellEnd(skip === 0 && event.nativeEvent.contentOffset.y < NEAR_END);
  }, [skip, tellEnd]);

  return (
    <FlatList
      ref={list}
      data={data}
      inverted
      keyExtractor={keyOf}
      renderItem={({ item }) => <>{renderRow(item)}</>}
      onScroll={onScroll}
      scrollEventThrottle={64}
      onStartReached={showNewer}
      onStartReachedThreshold={0.6}
      onEndReached={hasMore ? onLoadOlder : undefined}
      onEndReachedThreshold={1.2}
      maintainVisibleContentPosition={{ minIndexForVisible: 1, autoscrollToTopThreshold: skip === 0 ? NEAR_END : undefined }}
      initialNumToRender={16}
      maxToRenderPerBatch={12}
      windowSize={9}
      removeClippedSubviews={Platform.OS === 'android'}
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode={KEYBOARD_DISMISS}
      contentContainerStyle={{ paddingVertical: 8, flexGrow: 1 }}
      ListHeaderComponent={<View>{skip === 0 ? tail : null}</View>}
      ListFooterComponent={<View>{head}</View>}
      onScrollToIndexFailed={({ index, averageItemLength }) => {
        list.current?.scrollToOffset({ offset: index * averageItemLength, animated: false });
        if (retry.current) clearTimeout(retry.current);
        retry.current = setTimeout(() => {
          // The list may have become shorter meanwhile, and an index past its end throws.
          if (index < size.current) list.current?.scrollToIndex({ index, viewPosition: 0.6, animated: false });
        }, 120);
      }}
    />
  );
}
const keyOf = (row: Row) => row.key;
