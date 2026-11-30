// Centralized Core UI Color Tokens.
// Semantic & functional colors stay consistent across all events.

export const CORE_UI_COLORS = {
  // Text
  textPrimary: '#ffffff',
  textSecondary: '#dbe4f0',
  textMuted: '#888888',

  // Semantic / Status
  success: 0x00f5d4,
  successHex: '#00f5d4',
  gold: 0xffd166,
  goldHex: '#ffd166',
  info: 0x00bbf9,
  infoHex: '#00bbf9',
  warning: 0xff5400,
  warningHex: '#ff5400',
  danger: 0xe63946,
  dangerHex: '#e63946',

  // Functional Action Buttons (Undo, Hint, +Tube)
  btnUndoBg: 0x212529,
  btnHintBg: 0x0077b6,
  btnHintBorder: 0x00b4d8,
  btnExtraTubeBg: 0x2b9348,
  btnExtraTubeBorder: 0x55a630,

  // Overlays & Cards
  backdropAlpha: 0.8,
  cardBg: 0x222938,
  lockBadgeBg: 0x1b202c
} as const;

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
