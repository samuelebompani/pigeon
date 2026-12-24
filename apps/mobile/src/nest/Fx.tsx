// Small things that fly up and vanish: hearts, crumbs, stars, "+10 XP". Each one animates on the native side.
import React, { useCallback, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { Animated, Easing, StyleSheet, Text, View } from 'react-native';
import Svg from 'react-native-svg';
import { ART, At, C, heart, P, Star } from '../art/kit';
import { fonts } from '../theme';
import { NATIVE_DRIVER } from '../ui/hooks';

export type FxKind = 'heart' | 'crumb' | 'star' | 'note' | 'confetti';
export type Burst = { x: number; y: number; kind?: FxKind; text?: string; count?: number; spread?: number };
export type FxHandle = { burst: (burst: Burst) => void };

type Piece = { id: number; x: number; y: number; dx: number; dy: number; spin: number; ms: number; delay: number; kind: FxKind; text?: string; tint: string };
const TINTS = [ART.pinkStrong, ART.yellow, ART.mint, ART.sky, ART.violet, ART.coral];
const MAX = 60;

/** Sits on top of a scene and never catches touches. */
export function Fx({ ref }: { ref: React.Ref<FxHandle> }) {
  const [pieces, setPieces] = useState<Piece[]>([]);
  const next = useRef(1);
  useImperativeHandle(ref, () => ({
    burst: ({ x, y, kind = 'heart', text, count = 1, spread = 26 }) => {
      const fresh = Array.from({ length: count }, (): Piece => {
        const id = next.current;
        next.current += 1;
        const wide = kind === 'confetti' ? 3.2 : 1;
        return {
          id, x, y, kind, text, delay: kind === 'confetti' ? Math.random() * 160 : 0,
          dx: text ? 0 : (Math.random() - 0.5) * 2 * spread * wide,
          dy: kind === 'crumb' ? 14 + Math.random() * 12 : kind === 'confetti' ? -40 - Math.random() * 120 : -46 - Math.random() * 34,
          spin: (Math.random() - 0.5) * (kind === 'confetti' ? 540 : 50), ms: text ? 1500 : kind === 'crumb' ? 620 : 950 + Math.random() * 450,
          tint: TINTS[Math.floor(Math.random() * TINTS.length)],
        };
      });
      setPieces((now) => [...now, ...fresh].slice(-MAX));
    },
  }), []);
  const done = useCallback((id: number) => setPieces((now) => now.filter((p) => p.id !== id)), []);
  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      {pieces.map((piece) => <FxPiece key={piece.id} piece={piece} onDone={done} />)}
    </View>
  );
}

const FxPiece = React.memo(function FxPiece({ piece, onDone }: { piece: Piece; onDone: (id: number) => void }) {
  const t = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const move = Animated.timing(t, {
      toValue: 1, duration: piece.ms, delay: piece.delay, easing: Easing.out(Easing.quad), useNativeDriver: NATIVE_DRIVER, isInteraction: false,
    });
    move.start(() => onDone(piece.id));
    return () => move.stop();
  }, [t, piece, onDone]);
  const falls = piece.kind === 'confetti';
  return (
    <Animated.View
      style={[styles.piece, {
        left: piece.x - 60, top: piece.y - 14,
        opacity: t.interpolate({ inputRange: [0, 0.12, 0.6, 1], outputRange: [0, 1, 1, 0] }),
        transform: [
          { translateX: t.interpolate({ inputRange: [0, 1], outputRange: [0, piece.dx] }) },
          { translateY: t.interpolate({ inputRange: [0, 0.45, 1], outputRange: falls ? [0, piece.dy, piece.dy + 210] : [0, piece.dy * 0.6, piece.dy] }) },
          { rotate: t.interpolate({ inputRange: [0, 1], outputRange: ['0deg', `${piece.spin}deg`] }) },
          { scale: t.interpolate({ inputRange: [0, 0.2, 1], outputRange: [0.4, 1.1, 1] }) },
        ],
      }]}
    >
      {piece.text ? <Text style={styles.text} maxFontSizeMultiplier={1.3}>{piece.text}</Text> : (
        <Svg width={26} height={26} viewBox="-13 -13 26 26">
          {piece.kind === 'heart' ? <P d={heart} f={ART.pinkStrong} s="#FFFFFF" w={1.4} /> : null}
          {piece.kind === 'crumb' ? <C x={0} y={0} r={3.2} f="#D9A05B" /> : null}
          {piece.kind === 'star' ? <Star x={0} y={0} r={10} color={ART.yellow} /> : null}
          {piece.kind === 'note' ? <At><P d="M-3 7V-7L6 -9V5" s={ART.violetDeep} w={2.2} /><C x={-5} y={7} r={3} f={ART.violetDeep} /><C x={4} y={5} r={3} f={ART.violetDeep} /></At> : null}
          {piece.kind === 'confetti' ? <P d="M-4 -6H4V6H-4Z" f={piece.tint} /> : null}
        </Svg>
      )}
    </Animated.View>
  );
});

const styles = StyleSheet.create({
  piece: { position: 'absolute', width: 120, height: 28, alignItems: 'center', justifyContent: 'center' },
  // On a picture, so the colours do not follow the theme.
  text: {
    fontFamily: fonts.bold, fontSize: 14, color: '#5A1F33', backgroundColor: ART.pink, borderRadius: 12, overflow: 'hidden',
    paddingHorizontal: 10, paddingVertical: 4,
  },
});
