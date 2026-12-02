// Research Benchmark, Move Trace Logger & Data Export (CSV / JSON).
// Pure TypeScript core (optional browser localStorage & download helpers).

import { Generator } from './generator';
import { Level, EngineCore } from './engine';
import { Solver } from './solver';
import { RNG } from './rng';
import { ProgressionState, LevelDifficultyBadge } from './progression';
import { AnalyticsEvent, AnalyticsService } from './analytics';

export interface MoveTraceEntry {
  level: number;
  tier: number;
  step: number;
  src: number;
  dst: number;
  count: number;
  thinkTimeMs: number;
  legalMovesCount: number;
  ts: number;
}

export class MoveTraceLogger {
  private static readonly STORAGE_KEY = 'nozvi_ballsort_move_trace_v1';
  private static readonly MAX_ENTRIES = 500;
  private static memoryFallback: MoveTraceEntry[] = [];
  private static currentLevel = 1;
  private static currentTier = 2;
  private static currentStep = 0;
  private static lastActionTs = 0;

  static startLevel(level: number, tier: number, nowMs: number = Date.now()): void {
    this.currentLevel = level;
    this.currentTier = tier;
    this.currentStep = 0;
    this.lastActionTs = nowMs;
  }

  static recordMove(
    src: number,
    dst: number,
    count: number,
    legalMovesCount: number,
    nowMs: number = Date.now()
  ): MoveTraceEntry {
    this.currentStep += 1;
    const thinkTimeMs = this.lastActionTs > 0 ? Math.max(0, nowMs - this.lastActionTs) : 0;
    this.lastActionTs = nowMs;

    const entry: MoveTraceEntry = {
      level: this.currentLevel,
      tier: this.currentTier,
      step: this.currentStep,
      src,
      dst,
      count,
      thinkTimeMs,
      legalMovesCount,
      ts: nowMs
    };

    const list = this.getEntries();
    list.push(entry);
    if (list.length > this.MAX_ENTRIES) {
      list.splice(0, list.length - this.MAX_ENTRIES);
    }
    this.saveEntries(list);
    return entry;
  }

  static getEntries(): MoveTraceEntry[] {
    try {
      if (typeof localStorage !== 'undefined') {
        const raw = localStorage.getItem(this.STORAGE_KEY);
        if (!raw) return [];
        const parsed = JSON.parse(raw);
        return Array.isArray(parsed) ? parsed : [];
      }
    } catch {
      // Ignore storage errors
    }
    return [...this.memoryFallback];
  }

  private static saveEntries(list: MoveTraceEntry[]): void {
    this.memoryFallback = [...list];
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(this.STORAGE_KEY, JSON.stringify(list));
      }
    } catch {
      // Ignore storage errors
    }
  }

  static clear(): void {
    this.memoryFallback = [];
    this.currentStep = 0;
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.removeItem(this.STORAGE_KEY);
      }
    } catch {
      // Ignore storage errors
    }
  }
}

export interface BenchmarkRow {
  levelNum: number;
  tier: number;
  badge: LevelDifficultyBadge;
  generated: boolean;
  capacity: number;
  board: number;
  targets: number;
  colors: number;
  locks: number;
  mystery: number;
  witnessLength: number;
  solved: boolean;
  nodes: number;
  solveTimeMs: number;
  optimalMoves: number;
  branchingFactor: number;
}

export interface BenchmarkSummary {
  total: number;
  generatedOk: number;
  solvedCount: number;
  avgNodes: number;
  avgSolveTimeMs: number;
  avgOptimalMoves: number;
  avgBranchingFactor: number;
  hardestLevels: BenchmarkRow[];
}

export interface BenchmarkReport {
  fromLevel: number;
  toLevel: number;
  tier: number;
  generatedAt: number;
  rows: BenchmarkRow[];
  summary: BenchmarkSummary;
}

export function benchmarkSingleLevel(
  levelNum: number,
  tier: number = 2,
  nodeLimit: number = 4000,
  timeBudgetMs: number = 60
): BenchmarkRow {
  const rng = new RNG(levelNum * 997 + 13);
  const badge = new ProgressionState(levelNum, levelNum).getBadge();
  const params = Generator.paramsForLevel(levelNum, rng, tier, badge);
  const gen = Generator.generate(params, rng, 60);

  if (!gen) {
    return {
      levelNum,
      tier,
      badge,
      generated: false,
      capacity: params.capacity,
      board: params.board,
      targets: params.targets,
      colors: params.colors,
      locks: params.locks,
      mystery: params.mystery,
      witnessLength: 0,
      solved: false,
      nodes: 0,
      solveTimeMs: 0,
      optimalMoves: 0,
      branchingFactor: 0
    };
  }

  const level = new Level(gen.spec);
  const state = EngineCore.initialState(level);

  // Estimate branching factor across up to 6 witness steps
  const bfState = state.duplicate();
  let bfSum = 0;
  let bfSamples = 0;
  const maxSampleSteps = Math.min(6, gen.witness.length);
  for (let i = 0; i < maxSampleSteps; i++) {
    bfSum += EngineCore.legalMoves(bfState).length;
    bfSamples++;
    const mv = gen.witness[i];
    EngineCore.applyMove(bfState, level, mv.src, mv.j, mv.dst);
  }
  const branchingFactor = bfSamples > 0 ? Number((bfSum / bfSamples).toFixed(2)) : 0;

  const t0 = Date.now();
  const sol = Solver.solveStateBudgeted(state, level, nodeLimit, timeBudgetMs);
  const solveTimeMs = Math.max(0, Date.now() - t0);

  return {
    levelNum,
    tier,
    badge,
    generated: true,
    capacity: params.capacity,
    board: params.board,
    targets: params.targets,
    colors: params.colors,
    locks: params.locks,
    mystery: params.mystery,
    witnessLength: gen.witness.length,
    solved: sol.solved,
    nodes: sol.nodes,
    solveTimeMs,
    optimalMoves: sol.solved ? sol.moves.length : 0,
    branchingFactor
  };
}

export function summarizeBenchmarkRows(rows: BenchmarkRow[]): BenchmarkSummary {
  const total = rows.length;
  let generatedOk = 0;
  let solvedCount = 0;
  let sumNodes = 0;
  let sumTime = 0;
  let sumOpt = 0;
  let sumBf = 0;

  for (const r of rows) {
    if (r.generated) {
      generatedOk++;
      sumNodes += r.nodes;
      sumTime += r.solveTimeMs;
      sumBf += r.branchingFactor;
    }
    if (r.solved) {
      solvedCount++;
      sumOpt += r.optimalMoves;
    }
  }

  const hardestLevels = [...rows]
    .filter(r => r.generated)
    .sort((a, b) => b.nodes - a.nodes || b.solveTimeMs - a.solveTimeMs)
    .slice(0, 5);

  return {
    total,
    generatedOk,
    solvedCount,
    avgNodes: generatedOk > 0 ? Number((sumNodes / generatedOk).toFixed(1)) : 0,
    avgSolveTimeMs: generatedOk > 0 ? Number((sumTime / generatedOk).toFixed(2)) : 0,
    avgOptimalMoves: solvedCount > 0 ? Number((sumOpt / solvedCount).toFixed(1)) : 0,
    avgBranchingFactor: generatedOk > 0 ? Number((sumBf / generatedOk).toFixed(2)) : 0,
    hardestLevels
  };
}

export function runDifficultyBenchmark(
  fromLevel: number = 1,
  toLevel: number = 100,
  tier: number = 2,
  nodeLimit: number = 4000,
  timeBudgetMs: number = 60
): BenchmarkReport {
  const rows: BenchmarkRow[] = [];
  for (let lv = fromLevel; lv <= toLevel; lv++) {
    rows.push(benchmarkSingleLevel(lv, tier, nodeLimit, timeBudgetMs));
  }
  return {
    fromLevel,
    toLevel,
    tier,
    generatedAt: Date.now(),
    rows,
    summary: summarizeBenchmarkRows(rows)
  };
}

export function toBenchmarkCsv(report: BenchmarkReport): string {
  const headers = [
    'level', 'tier', 'badge', 'generated', 'capacity', 'board', 'targets',
    'colors', 'locks', 'mystery', 'witnessLength', 'solved', 'nodes',
    'solveTimeMs', 'optimalMoves', 'branchingFactor'
  ];
  const lines = [headers.join(',')];
  for (const r of report.rows) {
    lines.push([
      r.levelNum, r.tier, r.badge, r.generated ? 1 : 0, r.capacity, r.board, r.targets,
      r.colors, r.locks, r.mystery, r.witnessLength, r.solved ? 1 : 0, r.nodes,
      r.solveTimeMs, r.optimalMoves, r.branchingFactor
    ].join(','));
  }
  return lines.join('\n');
}

export function toMoveTraceCsv(entries: MoveTraceEntry[]): string {
  const headers = ['level', 'tier', 'step', 'src', 'dst', 'count', 'thinkTimeMs', 'legalMovesCount', 'ts'];
  const lines = [headers.join(',')];
  for (const e of entries) {
    lines.push([
      e.level, e.tier, e.step, e.src, e.dst, e.count, e.thinkTimeMs, e.legalMovesCount, e.ts
    ].join(','));
  }
  return lines.join('\n');
}

export function toResearchJson(
  report: BenchmarkReport | null,
  analyticsEvents: AnalyticsEvent[] = AnalyticsService.getEvents(),
  moveTraces: MoveTraceEntry[] = MoveTraceLogger.getEntries()
): string {
  return JSON.stringify(
    {
      exportedAt: new Date().toISOString(),
      analyticsSummary: AnalyticsService.summarize(analyticsEvents),
      analyticsEvents,
      moveTraceCount: moveTraces.length,
      moveTraces,
      benchmark: report
    },
    null,
    2
  );
}

export function downloadTextFile(filename: string, content: string, mimeType: string = 'text/plain;charset=utf-8'): boolean {
  if (typeof document === 'undefined' || typeof Blob === 'undefined' || typeof URL === 'undefined') {
    return false;
  }
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return true;
}
