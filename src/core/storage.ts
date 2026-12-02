// Local Storage Persistence for game progress & settings.
// Pure TypeScript.

import { ProgressionState } from './progression';
import { MetaState } from './meta';
import { EnergyState, MAX_LIVES } from './energy';
import { DailyQuestState } from './quests';
import { BoardState, Level, MAX_COLUMNS } from './engine';
import { LockSpec } from './codec';
import { GameSession } from './session';

export interface SavedSessionSnapshot {
  schemaVersion: number;
  levelNumber: number;
  isDailyMode: boolean;
  dailyDateStr: string;
  levelSpec: string;
  undosUsed: number;
  moves: number;
  elapsedMs: number;
  state: {
    cols: number[][];
    targets: number[];
    caps: number[];
    gone: boolean[];
    locks: ({ kind: 'count' | 'type'; count: number; color: number } | null)[];
    done: number;
    collected_colors: number[];
    extra_used: boolean;
  };
}

export interface GameSettings {
  soundEnabled: boolean;
  musicEnabled?: boolean;
  colorBlindSymbols: boolean;
  userToggledSymbols?: boolean;
  hapticsEnabled: boolean;
  dailyReminders?: boolean;
  language?: 'en' | 'vi';
  avatarId?: string;
}

export class StorageService {
  private static readonly SAVE_KEY = 'nozvi_ballsort_save_v1';
  private static readonly SESSION_KEY = 'nozvi_ballsort_session_v1';
  private static readonly DAILY_SESSION_KEY = 'nozvi_ballsort_daily_session_v1';

  private static getSessionKey(isDailyMode: boolean): string {
    return isDailyMode ? this.DAILY_SESSION_KEY : this.SESSION_KEY;
  }

  static load(): {
    progression: ProgressionState;
    meta: MetaState;
    settings: GameSettings;
    energy: EnergyState;
    quests: DailyQuestState;
  } {
    const defaultSettings: GameSettings = {
      soundEnabled: true,
      musicEnabled: true,
      colorBlindSymbols: false,
      userToggledSymbols: false,
      hapticsEnabled: true,
      dailyReminders: true,
      language: 'en',
      avatarId: 'animal_7'
    };

    const prog = new ProgressionState(1, 1);
    const meta = new MetaState();
    const energy = new EnergyState(MAX_LIVES, Date.now());
    const quests = new DailyQuestState();
    quests.syncDate();

    try {
      const raw = localStorage.getItem(this.SAVE_KEY);
      if (!raw) {
        return { progression: prog, meta, settings: defaultSettings, energy, quests };
      }
      const data = JSON.parse(raw);
      if (data.progression) {
        prog.current_level = data.progression.current_level || 1;
        prog.max_unlocked_level = data.progression.max_unlocked_level || 1;
        prog.tier = data.progression.tier || 2;
        prog.streak = data.progression.streak || 0;
        prog.consecutive_fails = data.progression.consecutive_fails || 0;
        prog.total_wins = data.progression.total_wins || 0;
        prog.total_fails = data.progression.total_fails || 0;
      }
      if (data.meta) {
        meta.coins = data.meta.coins || 0;
        meta.stars = data.meta.stars || 0;
        meta.snowflakes = data.meta.snowflakes || 0;
        meta.yuzu = data.meta.yuzu || 0;
        meta.hints = typeof data.meta.hints === 'number' ? data.meta.hints : 3;
        meta.extraTubes = typeof data.meta.extraTubes === 'number' ? data.meta.extraTubes : 2;
        meta.shuffles = typeof data.meta.shuffles === 'number' ? data.meta.shuffles : 2;
        meta.claimedGifts = data.meta.claimedGifts || [];
        meta.lastFreeSpinDate = data.meta.lastFreeSpinDate || '';
        meta.lastFreeSpinAt = typeof data.meta.lastFreeSpinAt === 'number' ? data.meta.lastFreeSpinAt : 0;
        meta.extraSpinsDate = data.meta.extraSpinsDate || '';
        meta.extraSpinsToday = data.meta.extraSpinsToday || 0;
        meta.winStreak = data.meta.winStreak || 0;
        meta.bestStreak = data.meta.bestStreak || 0;
        meta.activeTheme = data.meta.activeTheme || 'classic_glass';
        meta.unlockedThemes = data.meta.unlockedThemes || ['classic_glass'];
        meta.autoAppliedEvents = data.meta.autoAppliedEvents || [];
        meta.dailyCompletedDates = data.meta.dailyCompletedDates || [];
      }
      if (data.energy) {
        energy.lives = typeof data.energy.lives === 'number' ? data.energy.lives : MAX_LIVES;
        energy.lastRegenAt = data.energy.lastRegenAt || Date.now();
        energy.deadlockStrikes = data.energy.deadlockStrikes || 0;
        energy.sync();
      }
      if (data.quests) {
        quests.dateStr = data.quests.dateStr || '';
        if (data.quests.progress) {
          quests.progress = {
            win_levels: data.quests.progress.win_levels || 0,
            collect_tubes: data.quests.progress.collect_tubes || 0,
            perfect_win: data.quests.progress.perfect_win || 0
          };
        }
        quests.claimed = Array.isArray(data.quests.claimed) ? data.quests.claimed : [];
        quests.syncDate();
      }
      const settings: GameSettings = {
        ...defaultSettings,
        ...(data.settings || {})
      };
      if (!settings.userToggledSymbols) {
        settings.colorBlindSymbols = false;
      }
      if (meta.syncEventThemes()) {
        this.save(prog, meta, settings, energy, quests);
      }
      return { progression: prog, meta, settings, energy, quests };
    } catch {
      return { progression: prog, meta, settings: defaultSettings, energy, quests };
    }
  }

  static save(
    progression: ProgressionState,
    meta: MetaState,
    settings: GameSettings,
    energy?: EnergyState,
    quests?: DailyQuestState
  ): void {
    try {
      const payload: any = {
        progression: {
          current_level: progression.current_level,
          max_unlocked_level: progression.max_unlocked_level,
          tier: progression.tier,
          streak: progression.streak,
          consecutive_fails: progression.consecutive_fails,
          total_wins: progression.total_wins,
          total_fails: progression.total_fails
        },
        meta: {
          coins: meta.coins,
          stars: meta.stars,
          snowflakes: meta.snowflakes,
          yuzu: meta.yuzu,
          hints: meta.hints,
          extraTubes: meta.extraTubes,
          shuffles: meta.shuffles,
          claimedGifts: meta.claimedGifts,
          lastFreeSpinDate: meta.lastFreeSpinDate,
          lastFreeSpinAt: meta.lastFreeSpinAt,
          extraSpinsDate: meta.extraSpinsDate,
          extraSpinsToday: meta.extraSpinsToday,
          winStreak: meta.winStreak,
          bestStreak: meta.bestStreak,
          activeTheme: meta.activeTheme,
          unlockedThemes: meta.unlockedThemes,
          autoAppliedEvents: meta.autoAppliedEvents,
          dailyCompletedDates: meta.dailyCompletedDates
        },
        settings
      };
      if (energy) {
        payload.energy = {
          lives: energy.lives,
          lastRegenAt: energy.lastRegenAt,
          deadlockStrikes: energy.deadlockStrikes
        };
      } else {
        // Preserve existing energy if omitted by a caller
        const prevRaw = localStorage.getItem(this.SAVE_KEY);
        if (prevRaw) {
          const prev = JSON.parse(prevRaw);
          if (prev.energy) payload.energy = prev.energy;
        }
      }
      if (quests) {
        payload.quests = {
          dateStr: quests.dateStr,
          progress: { ...quests.progress },
          claimed: [...quests.claimed]
        };
      } else {
        const prevRaw = localStorage.getItem(this.SAVE_KEY);
        if (prevRaw) {
          const prev = JSON.parse(prevRaw);
          if (prev.quests) payload.quests = prev.quests;
        }
      }
      localStorage.setItem(this.SAVE_KEY, JSON.stringify(payload));
    } catch (e) {
      console.warn('Failed to save to localStorage', e);
    }
  }

  static reset(): void {
    try {
      localStorage.removeItem(this.SAVE_KEY);
      localStorage.removeItem(this.SESSION_KEY);
      localStorage.removeItem(this.DAILY_SESSION_KEY);
    } catch (e) {
      console.warn('Failed to reset localStorage', e);
    }
  }

  static serializeSession(
    session: GameSession,
    levelNumber: number,
    isDailyMode: boolean,
    dailyDateStr: string,
    elapsedMs: number = 0
  ): SavedSessionSnapshot {
    const st = session.state;
    return {
      schemaVersion: 1,
      levelNumber,
      isDailyMode,
      dailyDateStr,
      levelSpec: session.level.toStringSpec(),
      undosUsed: session.undos_used,
      moves: session.moves,
      elapsedMs,
      state: {
        cols: st.cols.map(c => [...c]),
        targets: [...st.targets],
        caps: [...st.caps],
        gone: [...st.gone],
        locks: st.locks.map(lk => (lk ? { kind: lk.kind, count: lk.count, color: lk.color } : null)),
        done: st.done,
        collected_colors: [...st.collected_colors],
        extra_used: st.extra_used
      }
    };
  }

  static deserializeSession(raw: string): {
    session: GameSession;
    levelNumber: number;
    isDailyMode: boolean;
    dailyDateStr: string;
    elapsedMs: number;
  } | null {
    try {
      if (!raw) return null;
      const snap = JSON.parse(raw) as SavedSessionSnapshot;
      if (!snap || snap.schemaVersion !== 1 || !snap.levelSpec || !snap.state) return null;
      const level = Level.fromString(snap.levelSpec);
      if (!level) return null;

      const rawState = snap.state;
      if (
        !Array.isArray(rawState.cols) ||
        !Array.isArray(rawState.targets) ||
        !Array.isArray(rawState.caps) ||
        !Array.isArray(rawState.gone) ||
        !Array.isArray(rawState.locks)
      ) {
        return null;
      }

      const n = rawState.cols.length;
      if (
        n < level.board_count ||
        n > MAX_COLUMNS ||
        rawState.targets.length !== n ||
        rawState.caps.length !== n ||
        rawState.gone.length !== n ||
        rawState.locks.length !== n
      ) {
        return null;
      }

      const done = rawState.done ?? 0;
      if (typeof done !== 'number' || !Number.isInteger(done) || done < 0 || done > level.total_targets) {
        return null;
      }

      const st = new BoardState();
      st.cols = rawState.cols.map(c => [...c]);
      st.targets = [...rawState.targets];
      st.caps = [...rawState.caps];
      st.gone = [...rawState.gone];
      st.locks = rawState.locks.map(lk =>
        lk ? new LockSpec(lk.kind, lk.count, lk.color) : null
      );
      st.done = done;
      st.collected_colors = [...(rawState.collected_colors || [])];
      st.extra_used = Boolean(rawState.extra_used);

      for (let i = 0; i < n; i++) {
        if (!Array.isArray(st.cols[i]) || typeof st.caps[i] !== 'number' || st.caps[i] < 0 || st.cols[i].length > st.caps[i]) {
          return null;
        }
      }

      const session = GameSession.restore(level, st, snap.undosUsed || 0, snap.moves || 0);
      return {
        session,
        levelNumber: snap.levelNumber || 1,
        isDailyMode: Boolean(snap.isDailyMode),
        dailyDateStr: snap.dailyDateStr || '',
        elapsedMs: snap.elapsedMs || 0
      };
    } catch {
      return null;
    }
  }

  static saveSession(
    session: GameSession,
    levelNumber: number,
    isDailyMode: boolean,
    dailyDateStr: string,
    elapsedMs: number = 0
  ): void {
    try {
      if (typeof localStorage === 'undefined') return;
      const snap = this.serializeSession(session, levelNumber, isDailyMode, dailyDateStr, elapsedMs);
      localStorage.setItem(this.getSessionKey(isDailyMode), JSON.stringify(snap));
    } catch (e) {
      console.warn('Failed to save mid-game session', e);
    }
  }

  static loadSession(
    expectedLevelNumber: number,
    expectedIsDaily: boolean,
    expectedDailyDate: string
  ): { session: GameSession; elapsedMs: number } | null {
    try {
      if (typeof localStorage === 'undefined') return null;
      const raw = localStorage.getItem(this.getSessionKey(expectedIsDaily));
      if (!raw) return null;
      const parsed = this.deserializeSession(raw);
      if (!parsed) return null;
      if (parsed.isDailyMode !== expectedIsDaily) return null;
      if (expectedIsDaily) {
        if (parsed.dailyDateStr !== expectedDailyDate) return null;
      } else {
        if (parsed.levelNumber !== expectedLevelNumber) return null;
      }
      return { session: parsed.session, elapsedMs: parsed.elapsedMs };
    } catch {
      return null;
    }
  }

  static clearSession(isDailyMode?: boolean): void {
    try {
      if (typeof localStorage === 'undefined') return;
      if (typeof isDailyMode === 'boolean') {
        localStorage.removeItem(this.getSessionKey(isDailyMode));
      } else {
        localStorage.removeItem(this.SESSION_KEY);
        localStorage.removeItem(this.DAILY_SESSION_KEY);
      }
    } catch (e) {
      console.warn('Failed to clear mid-game session', e);
    }
  }
}
