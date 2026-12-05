// Centralized Core UI Color Tokens & Cozy 2.5D Asset Manifest.
// Semantic & functional colors stay consistent across all events.

export const CORE_UI_COLORS = {
  // Text
  textPrimary: '#5c3a21',
  textSecondary: '#8c6244',
  textMuted: '#a68b76',

  // Semantic / Status
  success: 0x16a34a,
  successHex: '#16a34a',
  gold: 0xf59e0b,
  goldHex: '#f59e0b',
  info: 0x3b8df2,
  infoHex: '#3b8df2',
  warning: 0xf27d24,
  warningHex: '#f27d24',
  danger: 0xe85d3f,
  dangerHex: '#e85d3f',

  // Functional Action Buttons (Undo, Hint, +Tube) - Warm Cream & Green Badge style
  btnUndoBg: 0xfffdf8,
  btnHintBg: 0xfffdf8,
  btnHintBorder: 0xe8d8c3,
  btnExtraTubeBg: 0xfffdf8,
  btnExtraTubeBorder: 0xe8d8c3,

  // Overlays & Cards
  backdropAlpha: 0.72,
  cardBg: 0xfffaf2,
  lockBadgeBg: 0xf3e8d8
} as const;

export const COZY_PALETTE = {
  // Warm 2.5D Toy-Box Surfaces & Outlines
  outline: 0x4f1e0e,
  outlineHex: '#4f1e0e',
  shadow: 0x6b4226,
  backdrop: 0x1c120b,
  backdropAlpha: 0.68,

  creamCard: 0xfffaf2,
  creamCardLight: 0xfffdf8,
  creamWell: 0xf4e8d6,
  creamWellDark: 0xe9d8c0,
  creamBorder: 0xdec7aa,
  creamHighlight: 0xffffff,

  // Text Hierarchy
  inkPrimary: '#4f1e0e',
  inkBody: '#6e472b',
  inkMuted: '#9a7b62',
  inkOnAccent: '#ffffff',
  inkOnGold: '#4a2504',

  // Accents
  emeraldFace: 0x22c55e,
  emeraldLip: 0x15803d,
  emeraldRim: 0x86efac,

  goldFace: 0xf6c445,
  goldLip: 0xc98a14,
  goldRim: 0xfef08a,

  coralFace: 0xe85d3f,
  coralLip: 0xb5341c,
  coralRim: 0xfca5a5,

  skyFace: 0x3b9ae1,
  skyLip: 0x1d68a8,
  skyRim: 0x93c5fd,

  tealFace: 0x14b8a6,
  tealLip: 0x0f766e,
  tealRim: 0x5eead4,

  lavenderFace: 0x8b5cf6,
  lavenderLip: 0x6d28d9,
  lavenderRim: 0xc4b5fd,

  neutralFace: 0xfffdf8,
  neutralLip: 0xdcc5a9,
  neutralRim: 0xffffff,

  disabledFace: 0xdfd3c3,
  disabledLip: 0xbda991,
  disabledText: '#8c7560'
} as const;

export type CozyButtonTone = 'emerald' | 'gold' | 'coral' | 'sky' | 'teal' | 'lavender' | 'neutral' | 'disabled';

export interface ButtonToneColors {
  face: number;
  lip: number;
  rim: number;
  text: string;
}

export const BUTTON_TONE_MAP: Record<CozyButtonTone, ButtonToneColors> = {
  emerald: {
    face: COZY_PALETTE.emeraldFace,
    lip: COZY_PALETTE.emeraldLip,
    rim: COZY_PALETTE.emeraldRim,
    text: COZY_PALETTE.inkOnAccent
  },
  gold: {
    face: COZY_PALETTE.goldFace,
    lip: COZY_PALETTE.goldLip,
    rim: COZY_PALETTE.goldRim,
    text: COZY_PALETTE.inkOnGold
  },
  coral: {
    face: COZY_PALETTE.coralFace,
    lip: COZY_PALETTE.coralLip,
    rim: COZY_PALETTE.coralRim,
    text: COZY_PALETTE.inkOnAccent
  },
  sky: {
    face: COZY_PALETTE.skyFace,
    lip: COZY_PALETTE.skyLip,
    rim: COZY_PALETTE.skyRim,
    text: COZY_PALETTE.inkOnAccent
  },
  teal: {
    face: COZY_PALETTE.tealFace,
    lip: COZY_PALETTE.tealLip,
    rim: COZY_PALETTE.tealRim,
    text: COZY_PALETTE.inkOnAccent
  },
  lavender: {
    face: COZY_PALETTE.lavenderFace,
    lip: COZY_PALETTE.lavenderLip,
    rim: COZY_PALETTE.lavenderRim,
    text: COZY_PALETTE.inkOnAccent
  },
  neutral: {
    face: COZY_PALETTE.neutralFace,
    lip: COZY_PALETTE.neutralLip,
    rim: COZY_PALETTE.neutralRim,
    text: COZY_PALETTE.inkPrimary
  },
  disabled: {
    face: COZY_PALETTE.disabledFace,
    lip: COZY_PALETTE.disabledLip,
    rim: COZY_PALETTE.creamHighlight,
    text: COZY_PALETTE.disabledText
  }
};

export interface UiAssetEntry {
  key: string;
  path: string;
}

export const UI_TEXTURE_MANIFEST: readonly UiAssetEntry[] = [
  { key: 'ui_banner_coral', path: 'assets/ui/banner_coral.png' },
  { key: 'ui_banner_gold', path: 'assets/ui/banner_gold.png' },
  { key: 'ui_banner_teal', path: 'assets/ui/banner_teal.png' },
  { key: 'ui_badge_laurel', path: 'assets/ui/badge_laurel.png' },
  { key: 'ui_hero_emblem', path: 'assets/ui/hero_emblem.png' },
  { key: 'ui_icon_calendar', path: 'assets/ui/icon_calendar.png' },
  { key: 'ui_icon_check', path: 'assets/ui/icon_check.png' },
  { key: 'ui_icon_coin', path: 'assets/ui/icon_coin.png' },
  { key: 'ui_icon_compass', path: 'assets/ui/icon_compass.png' },
  { key: 'ui_icon_energy', path: 'assets/ui/icon_energy.png' },
  { key: 'ui_icon_eye', path: 'assets/ui/icon_eye.png' },
  { key: 'ui_icon_flame', path: 'assets/ui/icon_flame.png' },
  { key: 'ui_icon_gift', path: 'assets/ui/icon_gift.png' },
  { key: 'ui_icon_guide', path: 'assets/ui/icon_guide.png' },
  { key: 'ui_icon_haptic', path: 'assets/ui/icon_haptic.png' },
  { key: 'ui_icon_heart_cracked', path: 'assets/ui/icon_heart_cracked.png' },
  { key: 'ui_icon_hint', path: 'assets/ui/icon_hint.png' },
  { key: 'ui_icon_home', path: 'assets/ui/icon_home.png' },
  { key: 'ui_icon_lock', path: 'assets/ui/icon_lock.png' },
  { key: 'ui_icon_music', path: 'assets/ui/icon_music.png' },
  { key: 'ui_icon_play', path: 'assets/ui/icon_play.png' },
  { key: 'ui_icon_quests', path: 'assets/ui/icon_quests.png' },
  { key: 'ui_icon_retry', path: 'assets/ui/icon_retry.png' },
  { key: 'ui_icon_scarf', path: 'assets/ui/icon_scarf.png' },
  { key: 'ui_icon_settings', path: 'assets/ui/icon_settings.png' },
  { key: 'ui_icon_shuffle', path: 'assets/ui/icon_shuffle.png' },
  { key: 'ui_icon_skins', path: 'assets/ui/icon_skins.png' },
  { key: 'ui_icon_snowflake', path: 'assets/ui/icon_snowflake.png' },
  { key: 'ui_icon_sound', path: 'assets/ui/icon_sound.png' },
  { key: 'ui_icon_spin', path: 'assets/ui/icon_spin.png' },
  { key: 'ui_icon_star', path: 'assets/ui/icon_star.png' },
  { key: 'ui_icon_target', path: 'assets/ui/icon_target.png' },
  { key: 'ui_icon_trophy', path: 'assets/ui/icon_trophy.png' },
  { key: 'ui_icon_tube', path: 'assets/ui/icon_tube.png' },
  { key: 'ui_icon_undo', path: 'assets/ui/icon_undo.png' },
  { key: 'ui_icon_yuzu', path: 'assets/ui/icon_yuzu.png' }
] as const;

export function isLightHex(hex: string): boolean {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return false;
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  // Relative luminance check
  return (0.299 * r + 0.587 * g + 0.114 * b) > 150;
}

// Tube visual skin variants (add new event styles here without touching gameplay)
export type TubeStyle = 'glass' | 'chimney' | 'bamboo';

// Per-Event Theme Palette (Each event overrides these decorative colors)
export interface EventThemePalette {
  bg: string;          // Board background
  hudBg: number;       // Top HUD bar background
  modalBg: number;     // Popup/modal background
  accent: number;      // Event primary accent/border color
  tubeGlass: number;   // Tube glass fill color
  tubeGlassAlpha: number;
  tubeBorder: number;  // Tube border color
  tubeBorderAlpha: number;
  tubeStyle?: TubeStyle; // Tube visual style (default 'glass')
  ballColors: string[]; // 9 representative ball colors (0..8)
}
