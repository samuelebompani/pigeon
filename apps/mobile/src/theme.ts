// Palette and typography ported from the original Pigeon stylesheet.
export const colors = {
  bg: '#eef0f2',
  bgDeep: '#e2e7eb',
  surface: '#fffdf8',
  surface2: '#f8f5ef',
  surface3: '#efebe4',
  border: '#e3ddd3',
  borderStrong: '#cfc7ba',
  text: '#2e3843',
  textStrong: '#1d2731',
  muted: '#5f6a76',
  faint: '#68737e',
  primary: '#4a6b83',
  primaryDeep: '#355369',
  primarySoft: '#e8eff4',
  neck: '#3d887a',
  neckDeep: '#2d6c61',
  neckSoft: '#e5f2ef',
  violet: '#7a68a3',
  violetSoft: '#f0ebf7',
  beak: '#df8458',
  beakDeep: '#98502a',
  beakSoft: '#fdf1e7',
  green: '#377a6d',
  greenStrong: '#2b655b',
  greenSoft: '#e6f2ef',
  red: '#a94841',
  redSoft: '#fcebe8',
  wood: '#8a5c3a',
  woodStrong: '#5d3d24',
  woodSoft: '#f5e6d2',
  woodPale: '#fff7eb',
  white: '#ffffff',
  overlay: 'rgba(24, 32, 40, 0.42)',
};

export const fonts = {
  regular: 'Inter_400Regular',
  medium: 'Inter_500Medium',
  semibold: 'Inter_600SemiBold',
  bold: 'Inter_700Bold',
  display: 'SpaceGrotesk_600SemiBold',
  displayBold: 'SpaceGrotesk_700Bold',
  mono: 'SpaceMono_400Regular',
};

export const radius = { sm: 12, md: 16, lg: 20, xl: 24, full: 999 };

export const shadow = {
  sm: { shadowColor: '#2a323c', shadowOpacity: 0.08, shadowRadius: 10, shadowOffset: { width: 0, height: 4 }, elevation: 2 },
  md: { shadowColor: '#2a323c', shadowOpacity: 0.12, shadowRadius: 20, shadowOffset: { width: 0, height: 10 }, elevation: 5 },
};

// Representative swatch colours for Pip's plumage (see PIP_COLORS in @pigeon/shared).
export const PIGEON_COLOR_SWATCH: Record<string, string> = {
  grigio: '#8e99b4',
  bianco: '#e6e9f1',
  nero: '#3b3e50',
  marrone: '#94644e',
  crema: '#dfc8a5',
  rosa: '#e693af',
  azzurro: '#77adda',
  menta: '#7ac0a0',
  lilla: '#9f89cf',
};

export const PIGEON_EYE_SWATCH: Record<string, string> = {
  arancio: '#EE9C3C',
  giallo: '#FFD02E',
  verde: '#3FBF6B',
  azzurro: '#35A7F0',
  blu: '#3B5BDB',
  viola: '#9B5DE5',
  rosa: '#F0609E',
  rosso: '#E03E3E',
  nocciola: '#A5663A',
};

// Left-to-right layout helper so a single codebase feels native on iOS and Android.
export const isWeb = typeof window !== 'undefined';
