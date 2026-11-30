// Daily Quests system: 3 daily missions with progress tracking and rewards.
// Pure TypeScript — zero external dependencies.

import { MetaState } from './meta';

export type QuestKind = 'win_levels' | 'collect_tubes' | 'perfect_win';

export interface QuestDefinition {
  id: string;
  kind: QuestKind;
  title: string;
  target: number;
  rewardCoins: number;
  rewardHints?: number;
  rewardShuffles?: number;
  rewardTokens?: number;
}

export const DAILY_QUESTS: QuestDefinition[] = [
  {
    id: 'q_win_3',
    kind: 'win_levels',
    title: 'Win 3 Levels',
    target: 3,
    rewardCoins: 40,
    rewardHints: 1
  },
  {
    id: 'q_tubes_15',
    kind: 'collect_tubes',
    title: 'Complete 15 Tubes',
    target: 15,
    rewardCoins: 30,
    rewardShuffles: 1
  },
  {
    id: 'q_perfect_1',
    kind: 'perfect_win',
    title: '1 Perfect Clear (0 Undo/+Tube)',
    target: 1,
    rewardCoins: 50,
    rewardTokens: 15
  }
];

export class DailyQuestState {
  dateStr: string = '';
  progress: Record<QuestKind, number> = {
    win_levels: 0,
    collect_tubes: 0,
    perfect_win: 0
  };
  claimed: string[] = [];

  static todayKey(now: Date = new Date()): string {
    const y = now.getFullYear();
    const m = String(now.getMonth() + 1).padStart(2, '0');
    const d = String(now.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }

  syncDate(today: string = DailyQuestState.todayKey()): boolean {
    if (this.dateStr === today) return false;
    this.dateStr = today;
    this.progress = {
      win_levels: 0,
      collect_tubes: 0,
      perfect_win: 0
    };
    this.claimed = [];
    return true;
  }

  record(kind: QuestKind, amount: number = 1, today: string = DailyQuestState.todayKey()): void {
    this.syncDate(today);
    if (amount <= 0) return;
    this.progress[kind] = (this.progress[kind] || 0) + amount;
  }

  isCompleted(q: QuestDefinition, today: string = DailyQuestState.todayKey()): boolean {
    this.syncDate(today);
    return (this.progress[q.kind] || 0) >= q.target;
  }

  isClaimed(qId: string, today: string = DailyQuestState.todayKey()): boolean {
    this.syncDate(today);
    return this.claimed.includes(qId);
  }

  hasClaimable(today: string = DailyQuestState.todayKey()): boolean {
    this.syncDate(today);
    return DAILY_QUESTS.some(q => this.isCompleted(q, today) && !this.isClaimed(q.id, today));
  }

  claim(qId: string, meta: MetaState, isWinterEvent: boolean = false, today: string = DailyQuestState.todayKey()): QuestDefinition | null {
    this.syncDate(today);
    const q = DAILY_QUESTS.find(item => item.id === qId);
    if (!q) return null;
    if (!this.isCompleted(q, today) || this.isClaimed(qId, today)) return null;

    this.claimed.push(qId);
    meta.coins += q.rewardCoins;
    if (q.rewardHints) meta.hints += q.rewardHints;
    if (q.rewardShuffles) meta.shuffles += q.rewardShuffles;
    if (q.rewardTokens) {
      if (isWinterEvent) meta.snowflakes += q.rewardTokens;
      else meta.yuzu += q.rewardTokens;
    }
    return q;
  }
}
