// SPEC-M3 / GDD §8: Meta state (Streak, Coins, Daily Challenge, Themes).
// Pure TypeScript — zero external dependencies.

import { EventThemePalette } from '../config/ui_colors';

export interface EventWindow {
  start: string; // 'YYYY-MM-DD' (local 00:00:00) or ISO datetime
  end: string;   // 'YYYY-MM-DD' (local 23:59:59.999) or ISO datetime
}

export interface ThemeDefinition extends EventThemePalette {
  id: string;
  name: string;
  cost: number;
  unlocked: boolean;
  useImageSkin?: boolean;
  eventWindow?: EventWindow;
}

function parseEventBound(value: string, isEnd: boolean): number {
  const dateOnly = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (dateOnly) {
    const year = Number(dateOnly[1]);
    const month = Number(dateOnly[2]) - 1;
    const day = Number(dateOnly[3]);
    return isEnd
      ? new Date(year, month, day, 23, 59, 59, 999).getTime()
      : new Date(year, month, day, 0, 0, 0, 0).getTime();
  }
  return new Date(value).getTime();
}

export function isThemeEventActive(theme: ThemeDefinition, now: Date = new Date()): boolean {
  if (!theme.eventWindow) return true;
  const nowMs = now.getTime();
  const startMs = parseEventBound(theme.eventWindow.start, false);
  const endMs = parseEventBound(theme.eventWindow.end, true);
  return nowMs >= startMs && nowMs <= endMs;
}

export function getAvailableThemes(now: Date = new Date()): ThemeDefinition[] {
  return THEMES.filter(t => isThemeEventActive(t, now));
}

export const THEMES: ThemeDefinition[] = [
  {
    id: 'classic_glass',
    name: 'Bamboo Forest',
    cost: 0,
    unlocked: true,
    bg: '#162621',
    hudBg: 0x0f1c18,
    modalBg: 0x15231e,
    accent: 0x74c69d,
    tubeGlass: 0xd8f3dc,
    tubeGlassAlpha: 0.1,
    tubeBorder: 0x74c69d,
    tubeBorderAlpha: 0.75,
    tubeStyle: 'bamboo',
    ballColors: [
      '#e63946', // 0: Red
      '#457b9d', // 1: Steel Blue
      '#2a9d8f', // 2: Teal
      '#e76f51', // 3: Orange
      '#e9c46a', // 4: Gold
      '#a8dadc', // 5: Light Cyan
      '#9b5de5', // 6: Purple
      '#00bbf9', // 7: Vivid Sky
      '#00f5d4'  // 8: Mint
    ]
  },
  {
    id: 'neon_dark',
    name: 'Neon Dark',
    cost: 50,
    unlocked: false,
    bg: '#0a0d14',
    hudBg: 0x05070b,
    modalBg: 0x0e131f,
    accent: 0x00f5d4,
    tubeGlass: 0x00f5d4,
    tubeGlassAlpha: 0.07,
    tubeBorder: 0x00f5d4,
    tubeBorderAlpha: 0.6,
    ballColors: [
      '#ff0055', // 0
      '#00e5ff', // 1
      '#39ff14', // 2
      '#ffaa00', // 3
      '#ffff00', // 4
      '#bf00ff', // 5
      '#ff00b7', // 6
      '#0077ff', // 7
      '#00ffaa'  // 8
    ]
  },
  {
    id: 'pastel_candy',
    name: 'Pastel Candy',
    cost: 100,
    unlocked: false,
    bg: '#2b213a',
    hudBg: 0x1e162a,
    modalBg: 0x261d34,
    accent: 0xffc8dd,
    tubeGlass: 0xffc8dd,
    tubeGlassAlpha: 0.12,
    tubeBorder: 0xffc8dd,
    tubeBorderAlpha: 0.5,
    ballColors: [
      '#ff9aa2', // 0
      '#ffb7b2', // 1
      '#ffdac1', // 2
      '#e2f0cb', // 3
      '#b5ead7', // 4
      '#c7ceea', // 5
      '#f3c4fb', // 6
      '#d0f4de', // 7
      '#fcf6bd'  // 8
    ]
  },
  {
    id: 'christmas',
    name: 'Christmas Holiday',
    cost: 0,
    unlocked: true,
    useImageSkin: true,
    tubeStyle: 'chimney',
    eventWindow: {
      start: '2026-11-25',
      end: '2027-01-05'
    },
    bg: '#102520',
    hudBg: 0x091714,
    modalBg: 0x132b24,
    accent: 0xffd166,
    tubeGlass: 0xffffff,
    tubeGlassAlpha: 0.1,
    tubeBorder: 0xffe6aa,
    tubeBorderAlpha: 0.55,
    ballColors: [
      '#e63946', // 0: Candy Cane Heart (Red)
      '#2b59c3', // 1: Blue Gift Box
      '#1b8a3a', // 2: Green Ornament
      '#f48c06', // 3: Gingerbread Man (Orange)
      '#ffd100', // 4: Gold Snowflake Coin
      '#7b2cbf', // 5: Purple Stocking
      '#00b4d8', // 6: Ice Holly Leaves (Cyan)
      '#ff70a6', // 7: Pink Lollipop
      '#2ec4b6'  // 8: Mint Candy
    ]
  }
];

export interface GiftShopItem {
  id: string;
  title: string;
  icon: string;
  currency: 'snowflake' | 'yuzu';
  cost: number;
  repeatable: boolean;
  rewardType: 'coins' | 'lives' | 'theme' | 'winter_outfit' | 'hint' | 'extra_tube';
  rewardValue: string | number;
}

export const GIFT_SHOP_ITEMS: GiftShopItem[] = [
  {
    id: 'gift_winter_outfit',
    title: 'Winter Capy Outfit',
    icon: '🧣',
    currency: 'snowflake',
    cost: 40,
    repeatable: false,
    rewardType: 'winter_outfit',
    rewardValue: 'winter'
  },
  {
    id: 'gift_christmas_theme',
    title: 'Christmas Chimney',
    icon: '🎄',
    currency: 'snowflake',
    cost: 60,
    repeatable: false,
    rewardType: 'theme',
    rewardValue: 'christmas'
  },
  {
    id: 'gift_winter_lives',
    title: 'Refill 5 Lives',
    icon: '⚡',
    currency: 'snowflake',
    cost: 25,
    repeatable: true,
    rewardType: 'lives',
    rewardValue: 5
  },
  {
    id: 'gift_winter_coins',
    title: '+100 Coins',
    icon: '🪙',
    currency: 'snowflake',
    cost: 20,
    repeatable: true,
    rewardType: 'coins',
    rewardValue: 100
  },
  {
    id: 'gift_yuzu_hint',
    title: '+2 Hints',
    icon: '💡',
    currency: 'yuzu',
    cost: 15,
    repeatable: true,
    rewardType: 'hint',
    rewardValue: 2
  },
  {
    id: 'gift_yuzu_tube',
    title: '+1 Extra Tube',
    icon: '🧪',
    currency: 'yuzu',
    cost: 25,
    repeatable: true,
    rewardType: 'extra_tube',
    rewardValue: 1
  },
  {
    id: 'gift_yuzu_lives',
    title: 'Refill 5 Lives',
    icon: '⚡',
    currency: 'yuzu',
    cost: 25,
    repeatable: true,
    rewardType: 'lives',
    rewardValue: 5
  },
  {
    id: 'gift_yuzu_coins',
    title: '+100 Coins',
    icon: '🪙',
    currency: 'yuzu',
    cost: 20,
    repeatable: true,
    rewardType: 'coins',
    rewardValue: 100
  }
];

export interface SpinWheelSlice {
  label: string;
  color: number;
  coins?: number;
  lives?: number;
  eventToken?: number;
  hints?: number;
  extraTubes?: number;
}

export function getWheelSlices(isWinterEvent: boolean): SpinWheelSlice[] {
  if (isWinterEvent) {
    return [
      { label: '+40 🪙', color: 0x264653, coins: 40 },
      { label: '+20 ❄️', color: 0x00bbf9, eventToken: 20 },
      { label: '+1 ⚡', color: 0x2a9d8f, lives: 1 },
      { label: '+100 🪙', color: 0xe76f51, coins: 100 },
      { label: '+35 ❄️', color: 0x3a86ff, eventToken: 35 },
      { label: '+2 ⚡', color: 0x9b5de5, lives: 2 },
      { label: '+150 🪙', color: 0xf4a261, coins: 150 },
      { label: '60❄️+120🪙', color: 0xe63946, eventToken: 60, coins: 120 }
    ];
  }
  return [
    { label: '+30 🪙', color: 0x264653, coins: 30 },
    { label: '+15 🍊', color: 0xf77f00, eventToken: 15 },
    { label: '+1 💡', color: 0x0077b6, hints: 1 },
    { label: '+80 🪙', color: 0xe76f51, coins: 80 },
    { label: '+1 🧪', color: 0x2a9d8f, extraTubes: 1 },
    { label: '+25 🍊', color: 0xfcba03, eventToken: 25 },
    { label: '+2 💡', color: 0x9b5de5, hints: 2 },
    { label: '1🧪 + 50🍊', color: 0xe63946, extraTubes: 1, eventToken: 50 }
  ];
}

export const SPIN_COOLDOWN_MS = 24 * 60 * 60 * 1000;

export class MetaState {
  coins: number = 0;
  stars: number = 0;
  snowflakes: number = 0;
  yuzu: number = 0;
  hints: number = 3;
  extraTubes: number = 2;
  shuffles: number = 2;
  claimedGifts: string[] = [];
  lastFreeSpinDate: string = '';
  lastFreeSpinAt: number = 0;
  extraSpinsDate: string = '';
  extraSpinsToday: number = 0;
  winStreak: number = 0;
  bestStreak: number = 0;
  activeTheme: string = 'classic_glass';
  unlockedThemes: string[] = ['classic_glass'];
  autoAppliedEvents: string[] = [];
  dailyCompletedDates: string[] = [];

  syncEventThemes(now: Date = new Date()): boolean {
    let changed = false;

    // 1. Revert to classic_glass if the currently active theme's event window has ended
    const current = THEMES.find(t => t.id === this.activeTheme);
    if (!current || !isThemeEventActive(current, now)) {
      if (this.activeTheme !== 'classic_glass') {
        this.activeTheme = 'classic_glass';
        changed = true;
      }
    }

    // 2. Auto-apply an active seasonal event theme once when entering its window
    const activeEvent = THEMES.find(
      t => t.eventWindow && isThemeEventActive(t, now) && !this.autoAppliedEvents.includes(t.id)
    );
    if (activeEvent) {
      this.autoAppliedEvents.push(activeEvent.id);
      if (activeEvent.unlocked && !this.unlockedThemes.includes(activeEvent.id)) {
        this.unlockedThemes.push(activeEvent.id);
      }
      this.activeTheme = activeEvent.id;
      changed = true;
    }

    return changed;
  }

  rewardWin(isPerfect: boolean = false): { coins: number; stars: number } {
    this.winStreak++;
    this.bestStreak = Math.max(this.bestStreak, this.winStreak);
    const coinsWon = 10 + Math.min(10, this.winStreak * 2);
    const starsWon = isPerfect ? 3 : 2;
    this.coins += coinsWon;
    this.stars += starsWon;
    return { coins: coinsWon, stars: starsWon };
  }

  rewardEventToken(isWinterEvent: boolean, isPerfect: boolean): { tokenType: 'snowflake' | 'yuzu'; amount: number } {
    const amount = isPerfect ? 15 : 10;
    if (isWinterEvent) {
      this.snowflakes += amount;
      return { tokenType: 'snowflake', amount };
    }
    this.yuzu += amount;
    return { tokenType: 'yuzu', amount };
  }

  getFreeSpinRemainingMs(now: number = Date.now()): number {
    if (!this.lastFreeSpinAt) return 0;
    return Math.max(0, SPIN_COOLDOWN_MS - (now - this.lastFreeSpinAt));
  }

  formatSpinCountdown(ms: number): string {
    const totalSec = Math.max(0, Math.ceil(ms / 1000));
    const h = Math.floor(totalSec / 3600).toString().padStart(2, '0');
    const m = Math.floor((totalSec % 3600) / 60).toString().padStart(2, '0');
    const s = (totalSec % 60).toString().padStart(2, '0');
    return `${h}:${m}:${s}`;
  }

  canClaimGift(item: GiftShopItem): boolean {
    if (!item.repeatable && this.claimedGifts.includes(item.id)) return false;
    const bal = item.currency === 'snowflake' ? this.snowflakes : this.yuzu;
    return bal >= item.cost;
  }

  claimGift(item: GiftShopItem): boolean {
    if (!this.canClaimGift(item)) return false;
    if (item.currency === 'snowflake') {
      this.snowflakes -= item.cost;
    } else {
      this.yuzu -= item.cost;
    }
    if (!item.repeatable && !this.claimedGifts.includes(item.id)) {
      this.claimedGifts.push(item.id);
    }
    if (item.rewardType === 'coins') {
      this.coins += Number(item.rewardValue);
    } else if (item.rewardType === 'hint') {
      this.hints += Number(item.rewardValue);
    } else if (item.rewardType === 'extra_tube') {
      this.extraTubes += Number(item.rewardValue);
    } else if (item.rewardType === 'theme') {
      const tId = String(item.rewardValue);
      if (!this.unlockedThemes.includes(tId)) {
        this.unlockedThemes.push(tId);
      }
      this.activeTheme = tId;
    }
    return true;
  }

  unlockTheme(id: string): boolean {
    const t = THEMES.find(x => x.id === id);
    if (!t || this.unlockedThemes.includes(id)) return false;
    if (this.coins >= t.cost) {
      this.coins -= t.cost;
      this.unlockedThemes.push(id);
      return true;
    }
    return false;
  }

  setTheme(id: string): boolean {
    if (this.unlockedThemes.includes(id)) {
      this.activeTheme = id;
      return true;
    }
    return false;
  }

  getTheme(now: Date = new Date()): ThemeDefinition {
    const found = THEMES.find(t => t.id === this.activeTheme);
    if (!found || !isThemeEventActive(found, now)) {
      return THEMES[0];
    }
    return found;
  }

  isDailyCompleted(dateStr: string): boolean {
    return this.dailyCompletedDates.includes(dateStr);
  }

  markDailyCompleted(dateStr: string): void {
    if (!this.dailyCompletedDates.includes(dateStr)) {
      this.dailyCompletedDates.push(dateStr);
      this.coins += 50;
      this.stars += 5;
    }
  }
}
