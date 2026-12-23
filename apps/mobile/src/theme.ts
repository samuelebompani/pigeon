// Modern Pigeon design tokens: cool airy canvas, crisp white cards, ocean-teal
// brand and a warm coral accent that keeps the pigeon/wood personality.
export const colors = {
  bg: '#F2F5F9',
  bgDeep: '#E4EAF2',
  surface: '#FFFFFF',
  surface2: '#F7F9FC',
  surface3: '#EDF1F6',
  border: '#E6ECF3',
  borderStrong: '#D4DDE8',
  text: '#334155',
  textStrong: '#0F1B2D',
  muted: '#64748B',
  faint: '#8492A5',
  primary: '#0E7490',
  primaryDeep: '#155E75',
  primarySoft: '#E0F2F8',
  neck: '#0F9D8A',
  neckDeep: '#0B7A6B',
  neckSoft: '#E2F7F3',
  violet: '#6D5BD0',
  violetSoft: '#EFECFF',
  beak: '#F97355',
  beakDeep: '#B43E23',
  beakSoft: '#FFF0EA',
  green: '#12805C',
  greenStrong: '#0E6B4D',
  greenSoft: '#E2F6EE',
  red: '#D6455D',
  redSoft: '#FFE9ED',
  wood: '#A1622F',
  woodStrong: '#7A4414',
  woodSoft: '#FBEBD8',
  woodPale: '#FFF7EE',
  ink: '#0F2233',
  inkSoft: '#1B3448',
  white: '#ffffff',
  overlay: 'rgba(8, 20, 32, 0.5)',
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

export const radius = { sm: 12, md: 16, lg: 22, xl: 28, full: 999 };

export const shadow = {
  sm: {
    shadowColor: '#0F2233',
    shadowOpacity: 0.06,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 4 },
    elevation: 2,
  },
  md: {
    shadowColor: '#0F2233',
    shadowOpacity: 0.1,
    shadowRadius: 24,
    shadowOffset: { width: 0, height: 12 },
    elevation: 6,
  },
  lg: {
    shadowColor: '#0F2233',
    shadowOpacity: 0.16,
    shadowRadius: 44,
    shadowOffset: { width: 0, height: 22 },
    elevation: 12,
  },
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
