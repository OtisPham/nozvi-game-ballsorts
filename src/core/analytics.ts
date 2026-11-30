// Lightweight local Analytics / Telemetry event log (ready for future Supabase sync).
// Pure TypeScript — zero external dependencies.

export type AnalyticsEventType =
  | 'level_start'
  | 'level_win'
  | 'level_deadlock'
  | 'booster_used'
  | 'auto_finish'
  | 'quest_claimed';

export interface AnalyticsEvent {
  type: AnalyticsEventType;
  ts: number;
  level?: number;
  isDaily?: boolean;
  moves?: number;
  elapsedSec?: number;
  booster?: string;
  reason?: string;
  questId?: string;
}

export interface AnalyticsSummary {
  totalStarts: number;
  totalWins: number;
  totalDeadlocks: number;
  winRatePct: number;
  boostersUsed: Record<string, number>;
}

export class AnalyticsService {
  private static readonly STORAGE_KEY = 'nozvi_ballsort_analytics_v1';
  private static readonly MAX_EVENTS = 200;

  static log(type: AnalyticsEventType, payload: Omit<AnalyticsEvent, 'type' | 'ts'> = {}): void {
    try {
      if (typeof localStorage === 'undefined') return;
      const list = this.getEvents();
      list.push({ type, ts: Date.now(), ...payload });
      if (list.length > this.MAX_EVENTS) {
        list.splice(0, list.length - this.MAX_EVENTS);
      }
      localStorage.setItem(this.STORAGE_KEY, JSON.stringify(list));
    } catch {
      // Ignore storage errors
    }
  }

  static getEvents(): AnalyticsEvent[] {
    try {
      if (typeof localStorage === 'undefined') return [];
      const raw = localStorage.getItem(this.STORAGE_KEY);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }

  static summarize(events: AnalyticsEvent[] = this.getEvents()): AnalyticsSummary {
    let totalStarts = 0;
    let totalWins = 0;
    let totalDeadlocks = 0;
    const boostersUsed: Record<string, number> = {};

    for (const ev of events) {
      if (ev.type === 'level_start') totalStarts++;
      else if (ev.type === 'level_win') totalWins++;
      else if (ev.type === 'level_deadlock') totalDeadlocks++;
      else if (ev.type === 'booster_used' && ev.booster) {
        boostersUsed[ev.booster] = (boostersUsed[ev.booster] || 0) + 1;
      }
    }

    const winRatePct = totalStarts > 0 ? Math.round((totalWins / totalStarts) * 100) : 0;
    return { totalStarts, totalWins, totalDeadlocks, winRatePct, boostersUsed };
  }

  static clear(): void {
    try {
      if (typeof localStorage === 'undefined') return;
      localStorage.removeItem(this.STORAGE_KEY);
    } catch {
      // Ignore
    }
  }
}
