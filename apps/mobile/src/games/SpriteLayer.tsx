import React, { memo, useCallback, useImperativeHandle, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Sprite, type SpriteHandle } from './Sprite';

export type LayerHandle<T> = {
  add: (id: number, item: T) => void;
  remove: (id: number) => void;
  move: (id: number, x: number, y: number, rotate?: number) => void;
};
type Entry<T> = { id: number; item: T };

/** Sprites that come and go. React works only when one appears or leaves; moving them does not involve it. */
export function SpriteLayer<T>({ ref, draw }: { ref: React.Ref<LayerHandle<T>>; draw: (item: T) => React.ReactNode }) {
  const [entries, setEntries] = useState<Entry<T>[]>([]);
  const handles = useRef(new Map<number, SpriteHandle>()).current;
  const latest = useRef(draw);
  latest.current = draw;
  const render = useCallback((item: T) => latest.current(item), []);
  const register = useCallback((id: number, handle: SpriteHandle | null) => {
    if (handle) handles.set(id, handle);
    else handles.delete(id);
  }, [handles]);
  useImperativeHandle(ref, () => ({
    add: (id, item) => setEntries((now) => [...now, { id, item }]),
    remove: (id) => setEntries((now) => now.filter((entry) => entry.id !== id)),
    move: (id, x, y, rotate) => handles.get(id)?.move(x, y, rotate),
  }), [handles]);
  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      {entries.map((entry) => <One key={entry.id} entry={entry as Entry<unknown>} register={register} render={render as (item: unknown) => React.ReactNode} />)}
    </View>
  );
}

const One = memo(function One({ entry, register, render }: {
  entry: Entry<unknown>; register: (id: number, handle: SpriteHandle | null) => void; render: (item: unknown) => React.ReactNode;
}) {
  const ref = useCallback((handle: SpriteHandle | null) => register(entry.id, handle), [entry.id, register]);
  return <Sprite ref={ref}>{render(entry.item)}</Sprite>;
});
