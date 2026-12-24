import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Animated, Modal, PanResponder, Platform, StyleSheet, useWindowDimensions, View, type GestureResponderEvent } from 'react-native';
import { Image } from 'expo-image';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { MessageV2 } from '@pigeon/shared';
import { displayName, mediaUrl } from '../data';
import { formatDay, formatTime } from '../format';
import { useErrorText, useI18n } from '../i18n';
import { getVideo } from '../native-modules';
import { ModalToasts } from '../toast';
import { IconButton, Txt, useBackCloses, useToast } from '../ui';
import { NATIVE_DRIVER } from '../ui/hooks';
import { imageSource } from './MediaBody';
import { saveMedia } from './save-file';

const MAX_ZOOM = 5;
type View3 = { scale: number; x: number; y: number };
const REST: View3 = { scale: 1, x: 0, y: 0 };

const spread = (event: GestureResponderEvent) => {
  const [a, b] = event.nativeEvent.touches;
  return { gap: Math.hypot(a.pageX - b.pageX, a.pageY - b.pageY), x: (a.pageX + b.pageX) / 2, y: (a.pageY + b.pageY) / 2 };
};

/** Photos and videos full screen: pinch, wheel or double tap to zoom, swipe or arrows to move, down to close. */
export function Viewer({ items, startId, onClose, onNeedMore }: {
  /** Oldest first. */
  items: MessageV2[]; startId: number | null; onClose: () => void;
  /** Close to the oldest: load more. */
  onNeedMore?: () => void;
}) {
  const [id, setId] = useState(startId);
  useEffect(() => setId(startId), [startId]);
  const index = items.findIndex((m) => m.id === id);
  const message = items[index];
  useEffect(() => {
    if (index >= 0 && index < 2) onNeedMore?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [index]);
  // Deleted while it was open: the screen behind must know that nothing covers it any more.
  const lost = startId !== null && id !== null && index < 0;
  useEffect(() => {
    if (lost) onClose();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lost]);
  useBackCloses(startId !== null && Boolean(message), onClose);
  if (startId === null || !message) return null;
  return (
    <Modal visible animationType="fade" onRequestClose={onClose} statusBarTranslucent navigationBarTranslucent>
      <Stage
        key={message.id} message={message} onClose={onClose}
        previous={index > 0 ? () => setId(items[index - 1].id) : null}
        next={index < items.length - 1 ? () => setId(items[index + 1].id) : null}
      />
      <ModalToasts belowHeader />
    </Modal>
  );
}

function Stage({ message, onClose, previous, next }: { message: MessageV2; onClose: () => void; previous: (() => void) | null; next: (() => void) | null }) {
  const media = message.media;
  const window = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const { t, locale } = useI18n();
  const errorText = useErrorText();
  const { showToast } = useToast();
  const [chrome, setChrome] = useState(true);
  const [saving, setSaving] = useState(false);
  const at = useRef<View3>(REST);
  const scale = useRef(new Animated.Value(1)).current;
  const x = useRef(new Animated.Value(0)).current;
  const y = useRef(new Animated.Value(0)).current;
  const go = useRef({ previous, next, onClose, window });
  go.current = { previous, next, onClose, window };
  const video = media?.kind === 'video';

  const { pan, zoomAt } = useMemo(() => {
    const show = (view: View3, animated = false) => {
      at.current = view;
      if (!animated) {
        scale.setValue(view.scale);
        x.setValue(view.x);
        y.setValue(view.y);
        return;
      }
      Animated.parallel([[scale, view.scale], [x, view.x], [y, view.y]].map(([value, toValue]) =>
        Animated.spring(value as Animated.Value, { toValue: toValue as number, bounciness: 0, speed: 20, useNativeDriver: NATIVE_DRIVER }))).start();
    };
    const inside = ({ scale: s, x: px, y: py }: View3): View3 => {
      const z = Math.max(1, Math.min(MAX_ZOOM, s));
      const [w, h] = [(go.current.window.width * (z - 1)) / 2, (go.current.window.height * (z - 1)) / 2];
      return { scale: z, x: Math.max(-w, Math.min(w, px)), y: Math.max(-h, Math.min(h, py)) };
    };
    /** Zooms so that the point under the fingers or the pointer stays there. */
    const zoomed = (from: View3, factor: number, px: number, py: number): View3 => {
      const s = Math.max(1, Math.min(MAX_ZOOM, from.scale * factor));
      const k = s / from.scale;
      const [cx, cy] = [px - go.current.window.width / 2, py - go.current.window.height / 2];
      return inside({ scale: s, x: cx - (cx - from.x) * k, y: cy - (cy - from.y) * k });
    };
    let start = REST;
    let pinch: { gap: number; x: number; y: number } | null = null;
    let pinched = false;
    let lastTap = 0;
    let tapTimer: ReturnType<typeof setTimeout> | null = null;
    const responder = PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderGrant: () => {
        start = at.current;
        pinch = null;
        pinched = false;
      },
      onPanResponderMove: (event, g) => {
        if (event.nativeEvent.touches.length >= 2) {
          const now = spread(event);
          if (!pinch) {
            pinch = now;
            start = at.current;
          }
          pinched = true;
          show(zoomed(start, now.gap / Math.max(1, pinch.gap), pinch.x, pinch.y));
          return;
        }
        if (pinched) return;
        if (start.scale > 1) show(inside({ scale: start.scale, x: start.x + g.dx, y: start.y + g.dy }));
        else show({ scale: 1, x: g.dx, y: Math.max(0, g.dy) });
      },
      onPanResponderRelease: (event, g) => {
        if (!pinched && Math.hypot(g.dx, g.dy) < 8) {
          const { pageX, pageY } = event.nativeEvent;
          show(start);
          if (Date.now() - lastTap < 280) {
            if (tapTimer) clearTimeout(tapTimer);
            show(at.current.scale > 1 ? REST : zoomed(at.current, 2.5, pageX, pageY), true);
          } else tapTimer = setTimeout(() => setChrome((on) => !on), 290);
          lastTap = Date.now();
          return;
        }
        if (at.current.scale > 1.02 || pinched) {
          show(inside(at.current), true);
          return;
        }
        const width = go.current.window.width;
        if (Math.abs(g.dx) > Math.abs(g.dy) && (Math.abs(g.dx) > width * 0.22 || Math.abs(g.vx) > 0.5)) {
          const move = g.dx < 0 ? go.current.next : go.current.previous;
          if (move) {
            move();
            return;
          }
        }
        if (g.dy > 120 || (g.dy > 40 && g.vy > 0.8)) go.current.onClose();
        else show(REST, true);
      },
      onPanResponderTerminate: () => show(inside(at.current), true),
    });
    return { pan: responder, zoomAt: (factor: number, px: number, py: number) => show(zoomed(at.current, factor, px, py)) };
  }, [scale, x, y]);

  useEffect(() => {
    if (Platform.OS !== 'web') return undefined;
    const key = (event: KeyboardEvent) => {
      if (event.key === 'ArrowLeft') go.current.previous?.();
      else if (event.key === 'ArrowRight') go.current.next?.();
      else if (event.key === 'Escape') go.current.onClose();
    };
    const wheel = (event: WheelEvent) => {
      if (video) return;
      event.preventDefault();
      zoomAt(Math.exp(-event.deltaY * 0.0022), event.clientX, event.clientY);
    };
    globalThis.addEventListener('keydown', key);
    globalThis.addEventListener('wheel', wheel, { passive: false });
    return () => {
      globalThis.removeEventListener('keydown', key);
      globalThis.removeEventListener('wheel', wheel);
    };
  }, [video, zoomAt]);

  const save = async () => {
    if (!media || saving) return;
    setSaving(true);
    try {
      await saveMedia(media);
    } catch (err) {
      showToast(errorText(err), { tone: 'error' });
    } finally {
      setSaving(false);
    }
  };
  if (!media) return null;
  return (
    <View style={styles.black} testID="viewer">
      <Animated.View style={[StyleSheet.absoluteFill, { transform: [{ translateX: x }, { translateY: y }, { scale }] }]} {...(video ? null : pan.panHandlers)}>
        {video ? <Video uri={mediaUrl(media.url) ?? ''} top={insets.top + 64} bottom={insets.bottom + 24} /> : (
          <Image
            source={imageSource(media.url)} placeholder={imageSource(media.thumbUrl, true)} placeholderContentFit="contain" contentFit="contain"
            style={[StyleSheet.absoluteFill, noDrag]} accessibilityLabel={message.content || t('chat.preview.photo')}
          />
        )}
      </Animated.View>
      {chrome || video ? (
        <View style={[styles.top, { paddingTop: insets.top + 6 }]}>
          <IconButton icon="close" label={t('common.close')} onPress={onClose} style={styles.button} />
          <View style={{ flex: 1, minWidth: 0 }}>
            <Txt variant="label" numberOfLines={1} style={styles.white}>{message.author ? displayName(message.author) : ''}</Txt>
            <Txt variant="caption" style={styles.pale}>{`${formatDay(message.createdAt, locale)}, ${formatTime(message.createdAt)}`}</Txt>
          </View>
          <IconButton icon={Platform.OS === 'web' ? 'download-outline' : 'share-outline'} label={t('chat.viewer.save')} onPress={() => void save()} disabled={saving} style={styles.button} />
        </View>
      ) : null}
      {chrome && message.content && !video ? (
        <View style={[styles.caption, { paddingBottom: Math.max(18, insets.bottom) }]} pointerEvents="none"><Txt center style={styles.white}>{message.content}</Txt></View>
      ) : null}
      {Platform.OS === 'web' && chrome ? (
        <>
          {previous ? <View style={[styles.arrow, { left: 14 }]}><IconButton icon="chevron-back" label={t('chat.viewer.previous')} onPress={previous} style={styles.button} /></View> : null}
          {next ? <View style={[styles.arrow, { right: 14 }]}><IconButton icon="chevron-forward" label={t('chat.viewer.next')} onPress={next} style={styles.button} /></View> : null}
        </>
      ) : null}
    </View>
  );
}

function Video({ uri, top, bottom }: { uri: string; top: number; bottom: number }) {
  const { t } = useI18n();
  const Module = getVideo();
  if (!Module) return <View style={styles.missing}><Ionicons name="videocam-off-outline" size={40} color="#C9D6E2" /><Txt style={styles.white}>{t('error.chat.picker_unavailable')}</Txt></View>;
  return <VideoPlayer Module={Module} uri={uri} top={top} bottom={bottom} />;
}

function VideoPlayer({ Module, uri, top, bottom }: { Module: NonNullable<ReturnType<typeof getVideo>>; uri: string; top: number; bottom: number }) {
  const player = Module.useVideoPlayer(uri, (p) => {
    p.loop = false;
  });
  // Browsers only start a player that is already on the page.
  useEffect(() => player.play(), [player]);
  const { VideoView } = Module;
  return <VideoView player={player} style={{ position: 'absolute', left: 0, right: 0, top, bottom }} contentFit="contain" nativeControls />;
}

const noDrag = (Platform.OS === 'web' ? { pointerEvents: 'none', userSelect: 'none' } : null) as object | null;
const styles = StyleSheet.create({
  black: { flex: 1, backgroundColor: '#05090D', overflow: 'hidden', ...(Platform.OS === 'web' ? ({ touchAction: 'none' } as object) : null) },
  top: { position: 'absolute', top: 0, left: 0, right: 0, flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 10, paddingBottom: 10, backgroundColor: 'rgba(5,9,13,0.6)' },
  button: { backgroundColor: 'rgba(255,255,255,0.88)' },
  white: { color: '#FFFFFF' },
  pale: { color: '#C9D6E2' },
  caption: { position: 'absolute', left: 0, right: 0, bottom: 0, paddingTop: 14, paddingHorizontal: 20, backgroundColor: 'rgba(5,9,13,0.6)' },
  arrow: { position: 'absolute', top: '50%', marginTop: -22 },
  missing: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 10, padding: 30 },
});
