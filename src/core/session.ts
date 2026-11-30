// MEC-001..MEC-005: Stateful game session wrapper (undo history, props, hints, events).
// Pure TypeScript — zero external dependencies.

import { Level, BoardState, EngineCore, MoveStep, GameEvent, isHidden } from './engine';
import { Solver } from './solver';
import { RNG } from './rng';

export interface MoveResult {
  ok: boolean;
  reason: string;
  events: GameEvent[];
}

export class GameSession {
  level: Level;
  state: BoardState;
  undo_limit: number = 3; // -1 = unlimited
  undos_used: number = 0;
  moves: number = 0;
  private _history: BoardState[] = [];

  constructor(level: Level, undo_limit: number = 3) {
    this.level = level;
    this.state = EngineCore.initialState(level);
    this.undo_limit = undo_limit;
  }

  isWon(): boolean {
    return EngineCore.isWin(this.state, this.level);
  }

  progress(): { done: number; total: number } {
    return { done: this.state.done, total: this.level.total_targets };
  }

  deadReason(maxStates: number = 80): string {
    return EngineCore.deadReason(this.state, this.level, maxStates);
  }

  legalMoves(): MoveStep[] {
    return EngineCore.legalMoves(this.state);
  }

  topRunStart(src: number): number {
    const col = this.state.cols[src];
    if (col.length === 0) return 0;
    let j = col.length - 1;
    while (j > 0 && col[j - 1] === col[j] && !isHidden(col[j - 1])) {
      j--;
    }
    return j;
  }

  tryMove(src: number, j: number, dst: number): MoveResult {
    const reason = EngineCore.rejectReason(this.state, src, j, dst);
    if (reason !== "") {
      return { ok: false, reason, events: [] };
    }
    this._history.push(this.state.duplicate());
    const events: GameEvent[] = [];
    EngineCore.applyMove(this.state, this.level, src, j, dst, true, events, true);
    this.moves++;
    return { ok: true, reason: "", events };
  }

  canUndo(): boolean {
    if (this._history.length === 0) return false;
    return this.undo_limit < 0 || this.undos_used < this.undo_limit;
  }

  undo(): boolean {
    if (!this.canUndo()) return false;
    this.state = this._history.pop()!;
    this.undos_used++;
    this.moves = Math.max(0, this.moves - 1);
    return true;
  }

  addExtraTube(): number {
    this._history.push(this.state.duplicate());
    const col = EngineCore.addTube(this.state, this.level.capacity);
    if (col < 0) {
      this._history.pop();
    }
    return col;
  }

  hint(budgetMs: number = 150): MoveStep | null {
    return Solver.findBestMove(this.state, this.level, budgetMs);
  }

  // Returns remaining moves for Auto-Finish when no locks/mystery balls remain
  // and the board is cleanly solvable within maxMoves.
  getAutoFinishMoves(maxMoves: number = 8, nodeLimit: number = 400): MoveStep[] | null {
    if (this.isWon()) return null;
    if (this.state.locks.some(lk => lk !== null)) return null;
    if (this.state.cols.some(col => col.some(b => isHidden(b)))) return null;

    const sol = Solver.solveState(this.state, this.level, nodeLimit);
    if (!sol.solved || sol.moves.length === 0 || sol.moves.length > maxMoves) {
      return null;
    }
    return sol.moves;
  }

  // Shuffle balls across open (non-locked, non-retired) tubes while preserving solvability.
  shuffle(rng: RNG = new RNG((Date.now() >>> 0) || 1), maxAttempts: number = 40): boolean {
    const openIndices: number[] = [];
    const openCounts: number[] = [];
    const pool: number[] = [];

    for (let i = 0; i < this.state.cols.length; i++) {
      if (!this.state.gone[i] && !EngineCore.isLocked(this.state, i)) {
        openIndices.push(i);
        openCounts.push(this.state.cols[i].length);
        for (const b of this.state.cols[i]) {
          pool.push(b);
        }
      }
    }

    if (openIndices.length < 2 || pool.length < 2) return false;

    const nonEmptyCount = openCounts.filter(c => c > 0).length;
    const visiblePool = pool.filter(b => !isHidden(b));
    if (visiblePool.length < nonEmptyCount) return false;

    const currentKey = this.state.stateKey();

    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      const hidden = pool.filter(b => isHidden(b));
      const visible = pool.filter(b => !isHidden(b));
      rng.shuffle(visible);
      rng.shuffle(hidden);

      // Reserve one visible ball for the top of each non-empty open tube
      const tops: number[] = [];
      for (let k = 0; k < nonEmptyCount; k++) {
        tops.push(visible.pop()!);
      }
      const rest = [...visible, ...hidden];
      rng.shuffle(rest);

      const candidate = this.state.duplicate();
      let topIdx = 0;
      for (let k = 0; k < openIndices.length; k++) {
        const colIdx = openIndices[k];
        const len = openCounts[k];
        const colBalls: number[] = [];
        if (len > 0) {
          for (let j = 0; j < len - 1; j++) {
            colBalls.push(rest.pop()!);
          }
          colBalls.push(tops[topIdx++]);
        }
        candidate.cols[colIdx] = colBalls;
      }

      if (candidate.stateKey() === currentKey) continue;
      if (EngineCore.anyReady(candidate)) continue;
      if (EngineCore.deadReason(candidate, this.level, 80) !== '') continue;
      if (!Solver.solveState(candidate, this.level, 3000).solved) continue;

      this._history.push(this.state.duplicate());
      this.state = candidate;
      return true;
    }

    return false;
  }

  static restore(
    level: Level,
    state: BoardState,
    undosUsed: number,
    moves: number,
    undoLimit: number = 3
  ): GameSession {
    const s = new GameSession(level, undoLimit);
    s.state = state;
    s.undos_used = undosUsed;
    s.moves = moves;
    return s;
  }
}
