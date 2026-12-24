import type { StyleProp, ViewStyle } from 'react-native';
import type { ReactNode, Ref } from 'react';

export type SpriteHandle = { move: (x: number, y: number, rotate?: number, scaleX?: number) => void };
export type SpriteProps = { ref?: Ref<SpriteHandle>; style?: StyleProp<ViewStyle>; children?: ReactNode };
