export interface StreakFlameTierInfo {
  tier: 0 | 1 | 2 | 3 | 4;
  minStreak: number;
  nextThreshold: number | null;
  name: string;
  shortLabel: string;
  description: string;
  colorHex: string;
  colorInt: number;
  innerColorInt: number;
  glowInt: number;
  flameScale: number;
  emberCount: number;
}

export const STREAK_FLAME_TIERS: readonly StreakFlameTierInfo[] = [
  {
    tier: 0,
    minStreak: 0,
    nextThreshold: 1,
    name: 'Unlit Hearth',
    shortLabel: 'Unlit',
    description: 'Win 1 level to spark a warm fire for Capybara.',
    colorHex: '#8c6244',
    colorInt: 0x64748b,
    innerColorInt: 0x94a3b8,
    glowInt: 0x475569,
    flameScale: 0,
    emberCount: 0
  },
  {
    tier: 1,
    minStreak: 1,
    nextThreshold: 3,
    name: 'Warm Embers',
    shortLabel: 'Warm',
    description: 'A gentle flicker of embers keeps Capybara cozy.',
    colorHex: '#ea580c',
    colorInt: 0xf97316,
    innerColorInt: 0xfde047,
    glowInt: 0xfb923c,
    flameScale: 0.72,
    emberCount: 0
  },
  {
    tier: 2,
    minStreak: 3,
    nextThreshold: 5,
    name: 'Cozy Flame',
    shortLabel: 'Cozy',
    description: 'Steady crackling flames send bright sparks upward.',
    colorHex: '#d97706',
    colorInt: 0xea580c,
    innerColorInt: 0xfef08a,
    glowInt: 0xf97316,
    flameScale: 0.96,
    emberCount: 3
  },
  {
    tier: 3,
    minStreak: 5,
    nextThreshold: 10,
    name: 'Blazing Hearth',
    shortLabel: 'Blazing',
    description: 'A roaring golden campfire warms the whole meadow.',
    colorHex: '#d97706',
    colorInt: 0xf59e0b,
    innerColorInt: 0xffffff,
    glowInt: 0xfbbf24,
    flameScale: 1.2,
    emberCount: 6
  },
  {
    tier: 4,
    minStreak: 10,
    nextThreshold: null,
    name: 'Mythic Blue Flame',
    shortLabel: 'Mythic',
    description: 'An eternal cerulean flame shining with unstoppable streak power!',
    colorHex: '#0284c7',
    colorInt: 0x0284c7,
    innerColorInt: 0xe0f2fe,
    glowInt: 0x38bdf8,
    flameScale: 1.38,
    emberCount: 9
  }
] as const;

export function getStreakFlameTier(streak: number): StreakFlameTierInfo {
  const s = Math.max(0, Math.floor(streak || 0));
  if (s >= 10) return STREAK_FLAME_TIERS[4];
  if (s >= 5) return STREAK_FLAME_TIERS[3];
  if (s >= 3) return STREAK_FLAME_TIERS[2];
  if (s >= 1) return STREAK_FLAME_TIERS[1];
  return STREAK_FLAME_TIERS[0];
}

export function didLevelUpStreakFlame(prevStreak: number, nextStreak: number): boolean {
  return getStreakFlameTier(nextStreak).tier > getStreakFlameTier(prevStreak).tier;
}

export function getStreakRescueCost(streak: number): number {
  const tier = getStreakFlameTier(streak).tier;
  if (tier <= 0) return 0;
  return 30 + (tier - 1) * 20;
}
