// Centralized Core UI Color Tokens.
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
