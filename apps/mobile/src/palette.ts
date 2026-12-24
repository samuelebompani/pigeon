// Design tokens without React Native imports, so tests can check them.
// Light: cool sky canvas, ocean teal, coral beak, iridescent green and violet, and the pink of the app icon.
// Dark: the same bird on the roof at night.

export const lightColors = {
  bg: '#F2F5F9',
  bgDeep: '#E4EAF2',
  surface: '#FFFFFF',
  surface2: '#F7F9FC',
  surface3: '#EDF1F6',
  border: '#E6ECF3',
  borderStrong: '#D4DDE8',
  text: '#334155',
  textStrong: '#0F1B2D',
  muted: '#56657A',
  /** Quietest text that is still readable: timestamps, placeholders. */
  faint: '#5F6E82',
  primary: '#0E7490',
  primaryDeep: '#155E75',
  primarySoft: '#E0F2F8',
  onPrimary: '#FFFFFF',
  neck: '#0F9D8A',
  neckDeep: '#0B7A6B',
  neckSoft: '#E2F7F3',
  violet: '#6D5BD0',
  violetDeep: '#5746B5',
  violetSoft: '#EFECFF',
  /** Fill only. For text use beakDeep. */
  beak: '#F97355',
  beakDeep: '#B43E23',
  beakSoft: '#FFF0EA',
  /** Pinks of the app icon. Fills only: put onPink on top of them. */
  pink: '#FFC9D6',
  pinkStrong: '#FF8FB0',
  onPink: '#5A1F33',
  pinkSoft: '#FFEFF3',
  pinkDeep: '#A8325A',
  green: '#107A57',
  greenStrong: '#0E6B4D',
  greenSoft: '#E2F6EE',
  red: '#BE2F49',
  redSoft: '#FFE9ED',
  onDanger: '#FFFFFF',
  wood: '#A1622F',
  woodStrong: '#7A4414',
  woodSoft: '#FBEBD8',
  woodPale: '#FFF7EE',
  ink: '#0F2233',
  inkSoft: '#1B3448',
  white: '#ffffff',
  overlay: 'rgba(8, 20, 32, 0.5)',
  /** Chat bubbles. */
  bubbleMine: '#0E7490',
  onBubbleMine: '#FFFFFF',
  onBubbleMineMuted: '#DDF1F7',
  bubbleTheirs: '#FFFFFF',
  onBubbleTheirs: '#1E2B3D',
  bubblePigeon: '#FFF0EA',
  onBubblePigeon: '#5E2A1B',
  /** Card for toasts: the opposite of the current scheme. */
  toast: '#0F2233',
  onToast: '#FFFFFF',
  focus: '#0E7490',
  /** Soft shapes behind the content. */
  decorSky: '#D9F1F9',
  decorViolet: '#EEEAFF',
  decorPink: '#FFE8EE',
};

export type ThemeColors = typeof lightColors;

export const darkColors: ThemeColors = {
  bg: '#0C1720',
  bgDeep: '#08111A',
  surface: '#13222E',
  surface2: '#1A2C3A',
  surface3: '#223747',
  border: '#22384A',
  borderStrong: '#35506A',
  text: '#CBD7E2',
  textStrong: '#F2F7FB',
  muted: '#A3B4C4',
  faint: '#93A6B8',
  primary: '#56C5DD',
  primaryDeep: '#92DEEE',
  primarySoft: '#153C4A',
  onPrimary: '#06222B',
  neck: '#35C9B3',
  neckDeep: '#7FE3D3',
  neckSoft: '#123B37',
  violet: '#A99BF5',
  violetDeep: '#C9C0FF',
  violetSoft: '#2B2750',
  beak: '#FF8A6E',
  beakDeep: '#FFB4A0',
  beakSoft: '#43251E',
  pink: '#FFC9D6',
  pinkStrong: '#FF8FB0',
  onPink: '#5A1F33',
  pinkSoft: '#3D2230',
  pinkDeep: '#FFB3C8',
  green: '#4CCB9B',
  greenStrong: '#7ADDB7',
  greenSoft: '#123A2D',
  red: '#FF93A5',
  redSoft: '#47212B',
  onDanger: '#3A0A15',
  wood: '#D79A63',
  woodStrong: '#F0C195',
  woodSoft: '#3D2C1C',
  woodPale: '#2B2118',
  ink: '#08111A',
  inkSoft: '#13222E',
  white: '#ffffff',
  overlay: 'rgba(2, 8, 14, 0.68)',
  bubbleMine: '#17596D',
  onBubbleMine: '#FFFFFF',
  onBubbleMineMuted: '#CBE7EF',
  bubbleTheirs: '#1D303F',
  onBubbleTheirs: '#EAF1F7',
  bubblePigeon: '#43251E',
  onBubblePigeon: '#FFDCD1',
  toast: '#E9F1F7',
  onToast: '#0F1B2D',
  focus: '#92DEEE',
  decorSky: '#12384A',
  decorViolet: '#2A2548',
  decorPink: '#3B2230',
};

type ColorName = keyof ThemeColors;

/** Every text/background pair the UI kit uses. The contrast test walks this list. */
export const TEXT_PAIRS: ReadonlyArray<readonly [ColorName, ColorName]> = [
  ...(['text', 'textStrong', 'muted', 'faint'] as const).flatMap((fg) =>
    (['bg', 'surface', 'surface2', 'surface3'] as const).map((bg) => [fg, bg] as const)),
  ...(['primary', 'primaryDeep', 'red', 'green', 'violet', 'beakDeep', 'neckDeep', 'pinkDeep'] as const).flatMap((fg) =>
    (['bg', 'surface', 'surface2'] as const).map((bg) => [fg, bg] as const)),
  // Links and small print also sit straight on the sky shapes behind the login pages. The shapes are drawn half
  // transparent over `bg`, so a colour that passes on both passes on every mix of the two.
  ...(['text', 'textStrong', 'muted', 'primary', 'red'] as const).flatMap((fg) =>
    (['decorSky', 'decorViolet', 'decorPink'] as const).map((bg) => [fg, bg] as const)),
  ['primaryDeep', 'primarySoft'], ['red', 'redSoft'], ['greenStrong', 'greenSoft'], ['violetDeep', 'violetSoft'],
  ['beakDeep', 'beakSoft'], ['neckDeep', 'neckSoft'], ['woodStrong', 'woodSoft'], ['woodStrong', 'woodPale'],
  ['pinkDeep', 'pinkSoft'], ['onPink', 'pink'], ['onPink', 'pinkStrong'],
  ['onPrimary', 'primary'], ['onPrimary', 'green'], ['onDanger', 'red'], ['onToast', 'toast'],
  ['onBubbleMine', 'bubbleMine'], ['onBubbleMineMuted', 'bubbleMine'],
  ['onBubbleTheirs', 'bubbleTheirs'], ['muted', 'bubbleTheirs'], ['faint', 'bubbleTheirs'], ['onBubblePigeon', 'bubblePigeon'],
];

function luminance(hex: string): number {
  const channel = (i: number) => {
    const v = parseInt(hex.slice(1 + i * 2, 3 + i * 2), 16) / 255;
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(0) + 0.7152 * channel(1) + 0.0722 * channel(2);
}

export function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

export const fonts = {
  regular: 'Inter_400Regular',
  medium: 'Inter_500Medium',
  semibold: 'Inter_600SemiBold',
  bold: 'Inter_700Bold',
  display: 'SpaceGrotesk_600SemiBold',
  displayBold: 'SpaceGrotesk_700Bold',
  mono: 'SpaceMono_400Regular',
};

export const radius = { sm: 12, md: 16, lg: 22, xl: 28, full: 999 };
export const space = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24, xxl: 32 };
/** Smallest touch target, in dp. */
export const HIT = 44;

function shadows(strength: number, shadowColor: string) {
  const make = (opacity: number, shadowRadius: number, height: number, elevation: number) => ({
    shadowColor, shadowOpacity: opacity * strength, shadowRadius, shadowOffset: { width: 0, height }, elevation,
  });
  return { sm: make(0.06, 12, 4, 2), md: make(0.1, 24, 12, 6), lg: make(0.16, 44, 22, 12) };
}

export type Scheme = 'light' | 'dark';
export type Theme = {
  scheme: Scheme;
  colors: ThemeColors;
  fonts: typeof fonts;
  radius: typeof radius;
  space: typeof space;
  shadow: ReturnType<typeof shadows>;
};

export const themes: Record<Scheme, Theme> = {
  light: { scheme: 'light', colors: lightColors, fonts, radius, space, shadow: shadows(1, '#0F2233') },
  dark: { scheme: 'dark', colors: darkColors, fonts, radius, space, shadow: shadows(3, '#000000') },
};
