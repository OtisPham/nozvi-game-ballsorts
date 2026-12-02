// MEC-005 / SPEC-M3: DFS solver + 3-tier time-budgeted A* hint solver.
// Pure TypeScript — zero external dependencies.

import { BoardState, Level, EngineCore, MoveStep, isHidden } from './engine';

export interface HintResult {
  move: MoveStep;
  stepsToWin: number | null;
  solved: boolean;
}

export class Solution {
  solved: boolean;
  moves: MoveStep[];
  nodes: number;

  constructor(solved: boolean, moves: MoveStep[] = [], nodes: number = 0) {
    this.solved = solved;
    this.moves = moves;
    this.nodes = nodes;
  }
}

export class Solver {
  static shorten(start: BoardState, level: Level, moves: MoveStep[]): MoveStep[] {
    const states: BoardState[] = [start.duplicate()];
    for (const mv of moves) {
      const t = states[states.length - 1].duplicate();
      EngineCore.applyMove(t, level, mv.src, mv.j, mv.dst);
      states.push(t);
    }
    const index = new Map<string, number>();
    for (let i = 0; i < states.length; i++) {
      index.set(states[i].stateKey(), i);
    }

    const out: MoveStep[] = [];
    let i = 0;
    while (i < moves.length) {
      let best = i + 1;
      let bestMv = moves[i];
      for (const mv of EngineCore.candidateMoves(states[i])) {
        const t = states[i].duplicate();
        EngineCore.applyMove(t, level, mv.src, mv.j, mv.dst);
        const k = t.stateKey();
        if (index.has(k) && index.get(k)! > best) {
          best = index.get(k)!;
          bestMv = mv;
        }
      }
      out.push(bestMv);
      i = best;
    }
    return out;
  }

  static solveState(state: BoardState, level: Level, nodeLimit: number = 20000): Solution {
    const start = state.duplicate();
    if (EngineCore.isWin(start, level)) {
      return new Solution(true, [], 0);
    }
    const k0 = start.stateKey();
    const parent = new Map<string, { prev: string | null; mv: MoveStep | null }>();
    parent.set(k0, { prev: null, mv: null });

    const stack: { st: BoardState; key: string }[] = [{ st: start, key: k0 }];
    let nodes = 0;

    while (stack.length > 0) {
      const item = stack.pop()!;
      const s = item.st;
      const key = item.key;
      nodes++;
      if (nodes > nodeLimit) {
        return new Solution(false, [], nodes);
      }

      const cand: { score: number; st: BoardState; key: string }[] = [];
      for (const mv of EngineCore.candidateMoves(s)) {
        const t = s.duplicate();
        if (!EngineCore.applyMove(t, level, mv.src, mv.j, mv.dst)) continue;

        const k = t.stateKey();
        if (parent.has(k)) continue;

        parent.set(k, { prev: key, mv });
        if (EngineCore.isWin(t, level)) {
          const path: MoveStep[] = [];
          let cur: string | null = k;
          while (cur && parent.get(cur)?.prev !== null) {
            const rec = parent.get(cur)!;
            path.push(rec.mv!);
            cur = rec.prev;
          }
          path.reverse();
          return new Solution(true, this.shorten(start, level, path), nodes);
        }

        let nonEmpty = 0;
        for (const col of t.cols) {
          if (col.length > 0) nonEmpty++;
        }
        const score = (t.done - s.done) * 100 - nonEmpty;
        cand.push({ score, st: t, key: k });
      }

      cand.sort((a, b) => a.score - b.score);
      for (const c of cand) {
        stack.push({ st: c.st, key: c.key });
      }
    }

    return new Solution(false, [], nodes);
  }

  static solve(level: Level, nodeLimit: number = 20000): Solution {
    return this.solveState(EngineCore.initialState(level), level, nodeLimit);
  }

  private static alignedPrefix(col: number[], target: number): number {
    if (target < 0) return 0;
    let n = 0;
    for (const b of col) {
      if (b === target) n++;
      else break;
    }
    return n;
  }

  // SPEC-M3 §4.1 Tier 3: Deterministic move quality heuristic with deadlock avoidance.
  static scoreMove(state: BoardState, level: Level, mv: MoveStep): number {
    const { src, j, dst } = mv;
    const srcCol = state.cols[src];
    const dstCol = state.cols[dst];
    const srcTarget = state.targets[src];
    const dstTarget = state.targets[dst];
    const leadBall = srcCol[j];

    let score = 0.0;
    const nextSt = state.duplicate();
    if (EngineCore.applyMove(nextSt, level, src, j, dst)) {
      if (EngineCore.isWin(nextSt, level)) {
        return 1000.0;
      }
      if (nextSt.done > state.done) {
        score += 45.0;
      }
      // Avoid suggesting moves that lead into a dead/doomed/closed_cycle state
      if (EngineCore.deadReason(nextSt, level, 60) !== '') {
        score -= 120.0;
      }
      // Reward unlocking locked tubes
      const locksBefore = state.locks.filter(l => l !== null).length;
      const locksAfter = nextSt.locks.filter(l => l !== null).length;
      if (locksAfter < locksBefore) {
        score += 25.0 * (locksBefore - locksAfter);
      }
      // Reward revealing hidden (?) balls
      const hiddenBefore = state.cols.reduce((acc, c) => acc + c.filter(b => isHidden(b)).length, 0);
      const hiddenAfter = nextSt.cols.reduce((acc, c) => acc + c.filter(b => isHidden(b)).length, 0);
      if (hiddenAfter < hiddenBefore) {
        score += 18.0;
      }
      // Reward freeing an empty buffer tube (non-target)
      if (srcTarget < 0 && nextSt.cols[src].length === 0) {
        score += 10.0;
      }
    }

    if (dstTarget >= 0) {
      const dstAligned = this.alignedPrefix(dstCol, dstTarget);
      if (leadBall === dstTarget && dstAligned === dstCol.length) {
        score += 16.0;
      } else if (leadBall !== dstTarget) {
        score -= 6.0;
      }
    } else if (dstCol.length === 0) {
      // Moving a pure-color non-target column into another empty column is pointless
      const isSrcPure = srcTarget < 0 && srcCol.every(b => b === leadBall);
      score -= isSrcPure && j === 0 ? 30.0 : 2.0;
    }

    if (srcTarget >= 0) {
      const srcAligned = this.alignedPrefix(srcCol, srcTarget);
      if (j < srcAligned) {
        score -= 12.0;
      } else if (leadBall !== srcTarget) {
        score += 7.0;
        if (j === srcAligned) {
          score += 5.0;
        }
      }
    }

    return score;
  }

  static solveStateBudgeted(
    state: BoardState,
    level: Level,
    nodeLimit: number,
    timeBudgetMs: number
  ): Solution {
    const start = state.duplicate();
    if (EngineCore.isWin(start, level)) {
      return new Solution(true, [], 0);
    }
    const startTime = Date.now();
    const k0 = start.stateKey();
    const parent = new Map<string, { prev: string | null; mv: MoveStep | null }>();
    parent.set(k0, { prev: null, mv: null });

    const stack: { st: BoardState; key: string }[] = [{ st: start, key: k0 }];
    let nodes = 0;

    while (stack.length > 0) {
      const item = stack.pop()!;
      const s = item.st;
      const key = item.key;
      nodes++;
      if (nodes > nodeLimit || (nodes % 64 === 0 && Date.now() - startTime >= timeBudgetMs)) {
        return new Solution(false, [], nodes);
      }

      const cand: { score: number; st: BoardState; key: string }[] = [];
      for (const mv of EngineCore.candidateMoves(s)) {
        const t = s.duplicate();
        if (!EngineCore.applyMove(t, level, mv.src, mv.j, mv.dst)) continue;

        const k = t.stateKey();
        if (parent.has(k)) continue;

        parent.set(k, { prev: key, mv });
        if (EngineCore.isWin(t, level)) {
          const path: MoveStep[] = [];
          let cur: string | null = k;
          while (cur && parent.get(cur)?.prev !== null) {
            const rec = parent.get(cur)!;
            path.push(rec.mv!);
            cur = rec.prev;
          }
          path.reverse();
          return new Solution(true, this.shorten(start, level, path), nodes);
        }

        let nonEmpty = 0;
        for (const col of t.cols) {
          if (col.length > 0) nonEmpty++;
        }
        const score = (t.done - s.done) * 100 - nonEmpty;
        cand.push({ score, st: t, key: k });
      }

      cand.sort((a, b) => a.score - b.score);
      for (const c of cand) {
        stack.push({ st: c.st, key: c.key });
      }
    }

    return new Solution(false, [], nodes);
  }

  // Tiered hint solver: time-budgeted DFS towards win -> fallback deadlock-aware heuristic
  static findHint(state: BoardState, level: Level, timeBudgetMs: number = 180): HintResult | null {
    const sol = this.solveStateBudgeted(state, level, 8000, timeBudgetMs);
    if (sol.solved && sol.moves.length > 0) {
      return {
        move: sol.moves[0],
        stepsToWin: sol.moves.length,
        solved: true
      };
    }

    const legal = EngineCore.legalMoves(state);
    if (legal.length === 0) return null;

    let bestMv: MoveStep | null = null;
    let bestScore = -Infinity;

    for (const mv of legal) {
      const sc = this.scoreMove(state, level, mv);
      if (sc > bestScore) {
        bestScore = sc;
        bestMv = mv;
      }
    }

    const chosen = bestMv || legal[0];
    return {
      move: chosen,
      stepsToWin: null,
      solved: false
    };
  }

  static findBestMove(state: BoardState, level: Level, timeBudgetMs: number = 150): MoveStep | null {
    return this.findHint(state, level, timeBudgetMs)?.move ?? null;
  }
}
