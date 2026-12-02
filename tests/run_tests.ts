// Unit test suite for TypeScript Ball Sort core logic.
// Verifies MEC-001..MEC-005, generator, solver, progression, and meta.

import * as Codec from '../src/core/codec';
import { EngineCore, Level, isHidden } from '../src/core/engine';
import { GameSession } from '../src/core/session';
import { Generator } from '../src/core/generator';
import { RNG } from '../src/core/rng';
import { ProgressionState } from '../src/core/progression';
import { MetaState, THEMES, getAvailableThemes, isThemeEventActive } from '../src/core/meta';
import { EnergyState, MAX_LIVES, REGEN_INTERVAL_MS } from '../src/core/energy';
import { Solver } from '../src/core/solver';
import { StorageService } from '../src/core/storage';
import { DailyQuestState } from '../src/core/quests';
import { AnalyticsService } from '../src/core/analytics';
import { auditLevel, auditLevelRange } from '../src/core/level_auditor';
import { checkBoard } from '../src/core/level_case';
import {
  MoveTraceLogger,
  runDifficultyBenchmark,
  toBenchmarkCsv,
  toMoveTraceCsv,
  toResearchJson
} from '../src/core/research';
import {
  getStreakFlameTier,
  didLevelUpStreakFlame,
  getStreakRescueCost
} from '../src/core/streak';

let passed = 0;
let failed = 0;

function assert(cond: boolean, msg: string) {
  if (cond) {
    passed++;
  } else {
    failed++;
    console.error(`  [FAIL] ${msg}`);
  }
}

function testCodecRoundtrip() {
  const samples = [
    "3;4:0.001;1.110;2.222;.",
    "4;4:.;0,12.0123.0,1.1,1;1,201.1122;2.2301;3.3300",
    "5;6:.;4.454.0,1.1,1;6.676;0.05556;7.76046.3,1;5.07744.0,1;2.22222"
  ];
  for (const s of samples) {
    const spec = Codec.parse(s);
    assert(spec !== null, `Codec.parse succeeded for ${s}`);
    if (spec) {
      assert(Codec.dump(spec) === s, `Codec roundtrip exact match: ${s}`);
    }
  }
}

function testMulticolorMoveAndReject() {
  // MEC-001: Tube 0 has [0, 1, 2], Tube 1 has [1]; moving j=1 ([1, 2]) onto Tube 1 is valid!
  const lv = Level.fromString("4;3:0.012;1.100;.")!;
  assert(lv !== null, "Level parsed");
  const g = new GameSession(lv);

  // Reject mismatched color
  const bad = g.tryMove(0, 2, 1);
  assert(!bad.ok && bad.reason === "color", "Reject color mismatch");

  // Move [1, 2] from col 0 onto empty col 2
  const ok1 = g.tryMove(0, 1, 2);
  assert(ok1.ok && JSON.stringify(g.state.cols[2]) === JSON.stringify([1, 2]), "Multi-color segment moved to empty tube");

  // Reject full
  const lvFull = Level.fromString("3;3:0.001;1.110;.")!;
  const gf = new GameSession(lvFull);
  const badFull = gf.tryMove(0, 0, 1);
  assert(!badFull.ok && badFull.reason === "full", "Reject full destination");
}

function testCollectIncomingAndRetire() {
  // MEC-002: 3 targets (0, 1, 2) with 3 balls each; 1 incoming tube (2.221); second collection retires column.
  const lv = Level.fromString("3;3:0.00;1.110;.2;2.221")!;
  assert(lv.validate().length === 0, "Valid level for collect test");
  assert(lv.checkInvariant() === "", "Invariant holds");
  const g = new GameSession(lv);

  // Move top ball 0 from col 1 to col 0 -> collects target 0, incoming tube replaces col 0
  const res = g.tryMove(1, 2, 0);
  assert(res.ok, "Move completing tube 0 succeeded");
  assert(g.state.done === 1, "1 target collected");
  assert(g.state.targets[0] === 2, "Col 0 replaced by incoming target 2");
  assert(JSON.stringify(g.state.cols[0]) === JSON.stringify([2, 2, 1]), "Incoming balls spawned into col 0");

  // Move top ball 1 from col 0 to col 1 -> collects target 1, col 1 retires
  const res2 = g.tryMove(0, 2, 1);
  assert(res2.ok && g.state.done === 2, "2nd target collected");
  assert(g.state.gone[1], "Col 1 retired after queue exhausted");
}

function testMysteryReveal() {
  // MEC-003: Ball 0 at index 0 is mystery; cannot move onto non-empty tube, reveals when top ball leaves.
  const lv = Level.fromString("3;3:0.01.0,1;1.0;.")!;
  const g = new GameSession(lv);
  assert(isHidden(g.state.cols[0][0]), "Index 0 starts hidden");

  // Cannot move hidden ball onto non-empty tube
  const bad = g.tryMove(0, 0, 1);
  assert(!bad.ok && bad.reason === "mystery", "Reject mystery move onto non-empty tube");

  // Move top ball 1 off col 0 -> reveals hidden ball 0
  const res = g.tryMove(0, 1, 2);
  assert(res.ok, "Move top ball off col 0");
  assert(!isHidden(g.state.cols[0][0]), "Mystery ball revealed when exposed at top");
  assert(res.events.some(e => e.type === "revealed"), "Revealed event emitted");
}

function testLocksCountAndType() {
  // MEC-004: Col 2 locked by type (needs 1 target of color 0); Col 1 locked by count (needs 1 target).
  const lv = Level.fromString("3;4:0.00;1,11.111;2,201.220;.")!;
  const g = new GameSession(lv);
  const bad = g.tryMove(2, 2, 0);
  assert(!bad.ok && bad.reason === "locked", "Locked source rejected");

  // Test unlocking via unlocked column 3
  const lv3 = Level.fromString("3;4:0.00;1,11.111;2,201.222;3.120")!;
  const g3 = new GameSession(lv3);
  const res = g3.tryMove(3, 2, 0); // collects target 0 -> unlocks both col 1 (count 1) and col 2 (type 0, 1), which are already full and chain-collect
  assert(res.ok && g3.state.done === 3, "Target 0 collected and newly unlocked full targets chain-collected");
  assert(!EngineCore.isLocked(g3.state, 1), "Count lock unlocked");
  assert(!EngineCore.isLocked(g3.state, 2), "Type lock unlocked");
}

function testUndoAndExtraTube() {
  const lv = Level.fromString("3;3:0.012;1.100;.")!;
  const g = new GameSession(lv, 3);
  g.tryMove(0, 2, 2);
  assert(g.state.cols[2].length === 1, "Moved ball 2");
  assert(g.canUndo(), "Can undo");
  assert(g.undo(), "Undo executed");
  assert(g.state.cols[2].length === 0, "Ball returned to source");

  // Extra tube
  const extraIdx = g.addExtraTube();
  assert(extraIdx === 3, "Extra tube added at index 3");
  assert(g.state.cols.length === 4, "Board now has 4 columns");
}

function testDeadlockReasons() {
  // No moves (hard deadlock)
  const lvStuck = Level.fromString("3;3:0.00;1.11;2.22")!;
  const gs = new GameSession(lvStuck);
  assert(gs.deadReason() === "no_moves", "Detects no_moves deadlock");
  assert(checkBoard(lvStuck, gs.state).status === 'no_moves', "Captured stuck board has no transfer");
  assert(gs.softDeadlockReason() === "", "no_moves is not treated as soft deadlock");

  // Still has legal moves but doomed (soft deadlock)
  const lvDoomed = Level.fromString("3;2:0.01;.")!;
  const gsDoomed = new GameSession(lvDoomed);
  assert(EngineCore.hasAnyMove(gsDoomed.state), "Doomed board still has legal moves");
  assert(gsDoomed.softDeadlockReason() === "doomed", "Detects doomed soft deadlock when moves remain");
  assert(checkBoard(lvDoomed, gsDoomed.state).status === 'inconclusive', "Unverified route is reported separately from no moves");

  // Smart undo detection: 2 moves away from solvable state
  const lvSolvable = Level.fromString("3;3:0.001;1.110;.")!;
  const gsUndo = new GameSession(lvSolvable, 3);
  assert(gsUndo.tryMove(0, 2, 2).ok, "Move 1 ok");
  assert(gsUndo.tryMove(1, 2, 0).ok, "Move 2 ok");
  const undoSteps = gsUndo.findSolvableUndoSteps(1500);
  assert(undoSteps !== null && undoSteps >= 1, "Finds solvable undo step count");
}

function testGenerator() {
  const rng = new RNG(42);
  const params = Generator.paramsForLevel(1, rng);
  const gen = Generator.generate(params, rng, 50);
  assert(gen !== null, "Generator successfully produced Level 1");
  if (gen) {
    const lv = new Level(gen.spec);
    assert(lv.validate().length === 0, "Generated level is valid");
    assert(Generator.verifyWitness(lv, gen.witness), "Witness solves level");
  }
}

function testProgressionAndMeta() {
  const prog = new ProgressionState(1, 1);
  assert(prog.getBadge() === "NORMAL", "Level 1 is NORMAL");
  prog.current_level = 15;
  assert(prog.getBadge() === "HARD", "Level 15 is HARD");
  prog.current_level = 20;
  assert(prog.getBadge() === "VERY_HARD", "Level 20 is VERY_HARD");

  const meta = new MetaState();
  const rew = meta.rewardWin(true);
  assert(rew.stars === 3, "3 stars awarded on perfect win");
  assert(meta.winStreak === 1, "Streak incremented");

  // Energy / Lives regen tests
  const t0 = 1000000;
  const energy = new EnergyState(MAX_LIVES, t0);
  assert(energy.lives === 5, "Starts with 5 lives");
  assert(energy.consumeLife(t0), "Consumed 1 life");
  assert(energy.lives === 4, "4 lives remaining");
  energy.sync(t0 + REGEN_INTERVAL_MS * 2 + 1000);
  assert(energy.lives === 5, "Regenerated back to cap 5 after elapsed time");
  energy.lives = 0;
  energy.lastRegenAt = t0;
  assert(!energy.hasLife(t0 + 60000), "Still 0 lives after 1 minute");
  assert(energy.hasLife(t0 + REGEN_INTERVAL_MS), "Gained 1 life after 5 minutes");

  // 3-strike deadlock rule
  const e2 = new EnergyState(5, t0);
  assert(!e2.recordDeadlock(t0) && e2.deadlockStrikes === 1 && e2.lives === 5, "Strike 1 does not cost a life");
  assert(!e2.recordDeadlock(t0) && e2.deadlockStrikes === 2 && e2.lives === 5, "Strike 2 does not cost a life");
  assert(e2.recordDeadlock(t0) && e2.deadlockStrikes === 0 && e2.lives === 4, "Strike 3 costs 1 life and resets strikes");
}

function testEventThemeScheduling() {
  const xmas = THEMES.find(t => t.id === 'christmas');
  assert(!!xmas && xmas.tubeStyle === 'chimney', "Christmas theme uses chimney tubeStyle");

  const beforeEvent = new Date(2026, 10, 20, 12, 0, 0); // 2026-11-20
  const duringEvent = new Date(2026, 11, 24, 18, 0, 0); // 2026-12-24
  const afterEvent = new Date(2027, 0, 6, 0, 0, 1);    // 2027-01-06

  assert(!!xmas && !isThemeEventActive(xmas, beforeEvent), "Christmas inactive before event window");
  assert(!!xmas && isThemeEventActive(xmas, duringEvent), "Christmas active during event window");
  assert(!!xmas && !isThemeEventActive(xmas, afterEvent), "Christmas inactive after event window");

  assert(!getAvailableThemes(beforeEvent).some(t => t.id === 'christmas'), "Christmas hidden before event");
  assert(getAvailableThemes(duringEvent).some(t => t.id === 'christmas'), "Christmas visible during event");
  assert(!getAvailableThemes(afterEvent).some(t => t.id === 'christmas'), "Christmas hidden after event");

  const meta = new MetaState();
  // Before event: stays classic_glass
  assert(!meta.syncEventThemes(beforeEvent), "No change before event");
  assert(meta.activeTheme === 'classic_glass', "Stays classic_glass before event");

  // Enter event: auto-applies christmas once
  assert(meta.syncEventThemes(duringEvent), "Auto-applies christmas on entering event");
  assert(meta.activeTheme === 'christmas', "Active theme becomes christmas");
  assert(meta.getTheme(duringEvent).tubeStyle === 'chimney', "getTheme returns chimney style during event");

  // User manually switches back to classic_glass during event: should not re-force christmas
  meta.activeTheme = 'classic_glass';
  assert(!meta.syncEventThemes(duringEvent), "Does not re-force christmas after user switched back");
  assert(meta.activeTheme === 'classic_glass', "User choice classic_glass preserved during event");

  // User switches to christmas, then event ends: auto-reverts to classic_glass
  meta.activeTheme = 'christmas';
  assert(meta.syncEventThemes(afterEvent), "Sync detects expired event");
  assert(meta.activeTheme === 'classic_glass', "Auto-reverts to classic_glass after event ends");
  assert(meta.getTheme(afterEvent).id === 'classic_glass', "getTheme falls back to classic_glass after event");
}

function testShuffleAndDifficultyTier() {
  const rng = new RNG(4242);
  const normalP = Generator.paramsForLevel(20, rng, 1, 'NORMAL');
  const hardP = Generator.paramsForLevel(20, new RNG(4242), 5, 'VERY_HARD');
  assert(hardP.targets >= 12, "VERY_HARD enforces at least 12 targets");
  assert(hardP.locks >= 1, "VERY_HARD enforces at least 1 lock");
  assert(hardP.scramble > normalP.scramble, "Higher tier/badge increases scramble");

  const gen = Generator.generate(Generator.paramsForLevel(12, new RNG(101)), new RNG(101), 100);
  assert(gen !== null, "Generated level 12 for shuffle test");
  const lv = new Level(gen!.spec);
  const session = new GameSession(lv);
  const beforeKey = session.state.stateKey();
  const shuffled = session.shuffle(new RNG(777));
  assert(shuffled, "Shuffle succeeds on solvable board");
  assert(session.state.stateKey() !== beforeKey, "Shuffle changes board state");
  assert(Solver.solveState(session.state, lv, 3000).solved, "Board remains solvable after shuffle");
  assert(session.undo(), "Undo restores pre-shuffle state");
  assert(session.state.stateKey() === beforeKey, "Undo after shuffle restores exact board");
}

function testSessionSerialization() {
  const gen = Generator.generate(Generator.paramsForLevel(12, new RNG(101)), new RNG(101), 100);
  assert(gen !== null, "Generated level 12 for shuffle test");
  const lv = new Level(gen!.spec);
  const session = new GameSession(lv);
  const mv = session.legalMoves()[0];
  assert(!!mv, "Has legal move for snapshot test");
  session.tryMove(mv.src, mv.j, mv.dst);

  const snap = StorageService.serializeSession(session, 5, false, '', 12345);
  const restored = StorageService.deserializeSession(JSON.stringify(snap));
  assert(restored !== null, "Session snapshot deserializes cleanly");
  if (restored) {
    assert(restored.levelNumber === 5, "Restored levelNumber matches");
    assert(restored.session.moves === session.moves, "Restored move count matches");
    assert(restored.session.state.stateKey() === session.state.stateKey(), "Restored board state matches");
    assert(restored.elapsedMs === 12345, "Restored elapsedMs matches");
  }
}

function testAutoFinishQuestsAndAnalytics() {
  // 1. Auto-finish returns null if mystery ball exists, returns moves when clean
  const lvClean = Level.fromString("3;3:0.001;1.110;.")!;
  const sClean = new GameSession(lvClean);
  const afMoves = sClean.getAutoFinishMoves(8, 400);
  assert(afMoves !== null && afMoves.length > 0 && afMoves.length <= 8, "Auto-finish finds moves on clean near-end board");

  const genMyst = Generator.generate(Generator.paramsForLevel(6, new RNG(101)), new RNG(101), 100);
  assert(genMyst !== null, "Generated level 6 with mystery balls");
  const sMyst = new GameSession(new Level(genMyst!.spec));
  assert(sMyst.getAutoFinishMoves(8, 400) === null, "Auto-finish blocked when mystery balls exist");

  // 2. Daily Quests
  const qs = new DailyQuestState();
  const meta = new MetaState();
  qs.syncDate('2026-11-30');
  qs.record('win_levels', 3, '2026-11-30');
  assert(qs.hasClaimable('2026-11-30'), "Quest becomes claimable after 3 wins");
  const claimed = qs.claim('q_win_3', meta, false, '2026-11-30');
  assert(claimed !== null && meta.coins === 40 && meta.hints === 4, "Claiming quest rewards coins and hints");
  assert(qs.claim('q_win_3', meta, false, '2026-11-30') === null, "Cannot double-claim same quest");
  assert(qs.syncDate('2026-12-01'), "New date resets daily quest progress");
  assert(!qs.hasClaimable('2026-12-01'), "Reset date has no claimable quests");

  // 3. Analytics summary
  const summary = AnalyticsService.summarize([
    { type: 'level_start', ts: 1, level: 1 },
    { type: 'level_start', ts: 2, level: 2 },
    { type: 'level_win', ts: 3, level: 1 },
    { type: 'level_deadlock', ts: 4, level: 2 },
    { type: 'booster_used', ts: 5, booster: 'shuffle' }
  ]);
  assert(summary.totalStarts === 2 && summary.totalWins === 1 && summary.winRatePct === 50, "Analytics summary computes win rate");
  assert(summary.boostersUsed['shuffle'] === 1, "Analytics tracks booster usage");
}

function testLevelAuditor() {
  for (const lv of [179, 282, 476]) {
    for (let tier = 1; tier <= 5; tier++) {
      const res = auditLevel(lv, tier, 100);
      assert(res.ok, `Audit passes for previously failing lv=${lv} tier=${tier}`);
    }
  }
  const rangeRes = auditLevelRange(1, 30, [1, 2, 3, 4, 5], 100);
  assert(rangeRes.failures.length === 0 && rangeRes.passed === rangeRes.totalChecked, "Audit range 1..30 passes with 0 failures");
}

function testDifficultySmoothing() {
  // 1. onFail() only drops 1 tier after 2 consecutive fails, and resets on win
  const prog = new ProgressionState(21, 21);
  prog.tier = 4;
  prog.onFail();
  assert(prog.tier === 4 && prog.consecutive_fails === 1, "First fail does not drop tier");
  prog.onFail();
  assert(prog.tier === 3 && prog.consecutive_fails === 0, "Second consecutive fail drops tier by 1");
  prog.onFail();
  assert(prog.tier === 3, "Third fail (streak 1) keeps tier at 3");
  prog.onWin();
  assert(prog.tier === 4 && prog.consecutive_fails === 0, "Win resets consecutive_fails and steps tier up");

  // 2. Post-boss levels (21..24) keep targets >= 11, and high levels reduce board=7 share
  let lv22Board7 = 0;
  let lv90Board7 = 0;
  for (let i = 0; i < 60; i++) {
    const p22 = Generator.paramsForLevel(22, new RNG(1000 + i), 2, 'NORMAL');
    assert(p22.targets >= 11, "Level 22 maintains targets >= 11");
    assert(p22.locks >= 1, "Level 22 maintains locks >= 1");
    if (p22.board === 7) lv22Board7++;

    const p90 = Generator.paramsForLevel(90, new RNG(2000 + i), 2, 'NORMAL');
    assert(p90.targets >= 12, "Level 90 maintains targets >= 12");
    if (p90.board === 7) lv90Board7++;
  }
  assert(lv90Board7 < lv22Board7, "High levels spawn fewer board=7 layouts than early levels");
}

function testResearchBenchmarkAndTrace() {
  // 1. MoveTraceLogger records moves with thinkTimeMs & legalMovesCount
  MoveTraceLogger.clear();
  MoveTraceLogger.startLevel(12, 2, 10000);
  const e1 = MoveTraceLogger.recordMove(0, 4, 2, 7, 11250);
  const e2 = MoveTraceLogger.recordMove(1, 4, 1, 5, 12000);
  assert(e1.step === 1 && e1.thinkTimeMs === 1250 && e1.legalMovesCount === 7, "MoveTraceLogger records step 1 accurately");
  assert(e2.step === 2 && e2.thinkTimeMs === 750 && e2.legalMovesCount === 5, "MoveTraceLogger records step 2 accurately");
  const traceCsv = toMoveTraceCsv(MoveTraceLogger.getEntries());
  assert(traceCsv.includes('level,tier,step,src,dst,count,thinkTimeMs,legalMovesCount,ts'), "MoveTrace CSV has expected header");
  assert(traceCsv.includes('12,2,1,0,4,2,1250,7,11250'), "MoveTrace CSV contains step 1 row");

  // 2. Batch difficulty benchmark + CSV/JSON export
  const report = runDifficultyBenchmark(1, 10, 2, 8000, 150);
  assert(report.rows.length === 10 && report.summary.generatedOk === 10, "Benchmark generates all 10 levels");
  assert(report.summary.solvedCount >= 7, "Benchmark solves majority of tutorial levels 1..10 within budget");
  assert(report.summary.avgBranchingFactor > 0, "Benchmark computes positive branchingFactor");
  const benchCsv = toBenchmarkCsv(report);
  assert(benchCsv.split('\n').length === 11, "Benchmark CSV has header + 10 rows");
  const jsonStr = toResearchJson(report, [], MoveTraceLogger.getEntries());
  const parsed = JSON.parse(jsonStr);
  assert(parsed.moveTraceCount === 2 && parsed.benchmark.rows.length === 10, "Research JSON bundles benchmark and traces");
  MoveTraceLogger.clear();
}

function testStreakFlameTiers() {
  assert(getStreakFlameTier(0).tier === 0, "Streak 0 maps to tier 0 (unlit)");
  assert(getStreakFlameTier(1).tier === 1 && getStreakFlameTier(2).tier === 1, "Streak 1-2 maps to tier 1");
  assert(getStreakFlameTier(3).tier === 2 && getStreakFlameTier(4).tier === 2, "Streak 3-4 maps to tier 2");
  assert(getStreakFlameTier(5).tier === 3 && getStreakFlameTier(9).tier === 3, "Streak 5-9 maps to tier 3");
  assert(getStreakFlameTier(10).tier === 4 && getStreakFlameTier(25).tier === 4, "Streak 10+ maps to tier 4");
  assert(didLevelUpStreakFlame(0, 1) === true, "0 -> 1 levels up flame tier");
  assert(didLevelUpStreakFlame(1, 2) === false, "1 -> 2 stays in tier 1");
  assert(didLevelUpStreakFlame(2, 3) === true, "2 -> 3 levels up to tier 2");
  assert(didLevelUpStreakFlame(4, 5) === true, "4 -> 5 levels up to tier 3");
  assert(didLevelUpStreakFlame(9, 10) === true, "9 -> 10 levels up to tier 4");
  assert(getStreakRescueCost(0) === 0 && getStreakRescueCost(1) === 30 && getStreakRescueCost(10) === 90, "Rescue cost scales by flame tier");
}

function testBugRegressions() {
  // Bug 1: Daily session does not overwrite or clear Campaign session
  const prevLocalStorage = (globalThis as any).localStorage;
  const memStore = new Map<string, string>();
  (globalThis as any).localStorage = {
    getItem: (k: string) => memStore.get(k) ?? null,
    setItem: (k: string, v: string) => memStore.set(k, v),
    removeItem: (k: string) => memStore.delete(k)
  };
  try {
    const campLv = Level.fromString("4;4:0.0120;1.1021;2.2012;.")!;
    const campSess = new GameSession(campLv);
    assert(campSess.tryMove(0, 3, 3).ok && campSess.tryMove(2, 3, 0).ok, "Campaign makes 2 moves");
    const campKeyBefore = campSess.state.stateKey();
    StorageService.saveSession(campSess, 5, false, '', 1200);

    const dailyLv = Level.fromString("4;3:0.0001;1.1110;.")!;
    const dailySess = new GameSession(dailyLv);
    assert(dailySess.tryMove(0, 3, 2).ok, "Daily makes 1 move");
    StorageService.saveSession(dailySess, 15, true, '2026-12-01', 500);
    StorageService.clearSession(true);

    const restoredCamp = StorageService.loadSession(5, false, '');
    assert(
      restoredCamp !== null &&
        restoredCamp.session.moves === 2 &&
        restoredCamp.session.state.stateKey() === campKeyBefore,
      "Campaign session board and move count survive Daily play and clear"
    );
  } finally {
    (globalThis as any).localStorage = prevLocalStorage;
  }

  // Bug 2: Undo after Extra Tube or Shuffle preserves move count
  {
    const lv = Level.fromString("4;4:0.0120;1.1021;2.2012;.")!;
    const s1 = new GameSession(lv);
    assert(s1.tryMove(0, 3, 3).ok && s1.tryMove(2, 3, 0).ok, "2 moves before Extra Tube");
    const keyPreExtra = s1.state.stateKey();
    assert(s1.addExtraTube() === 4, "Extra Tube added");
    assert(s1.undo() === true, "Undo after Extra Tube succeeds");
    assert(s1.moves === 2 && s1.state.cols.length === 4 && !s1.state.extra_used && s1.state.stateKey() === keyPreExtra,
      "Undo after Extra Tube restores pre-booster board and keeps move count at 2");

    const s2 = new GameSession(lv);
    assert(s2.tryMove(0, 3, 3).ok && s2.tryMove(2, 3, 0).ok, "2 moves before Shuffle");
    const keyPreShuffle = s2.state.stateKey();
    assert(s2.shuffle(new RNG(42)) === true, "Shuffle succeeds");
    assert(s2.undo() === true, "Undo after Shuffle succeeds");
    assert(s2.moves === 2 && s2.state.stateKey() === keyPreShuffle,
      "Undo after Shuffle restores pre-shuffle board and keeps move count at 2");
  }

  // Bug 3: Newly unlocked full target is collected before deadlock/win check
  {
    const lv = Level.fromString("4;3:0.000;.0;1,11.1111")!;
    const s = new GameSession(lv);
    const res = s.tryMove(1, 0, 0);
    assert(res.ok, "Move completing first target succeeds");
    assert(s.state.done === 2, "Both initial and newly unlocked full target are collected");
    assert(s.isWon(), "Win condition is satisfied after chain unlock+collect");
    assert(s.deadReason() === '', "No false no_moves deadlock after winning");
  }

  // Bug 4: Fallback hint scoring awards reveal bonus for mystery balls (HID >= 1000)
  {
    const hiddenLv = Level.fromString("4;4:0.0012.0,1;1.1120;2.2201;.")!;
    const visibleLv = Level.fromString("4;4:0.0012;1.1120;2.2201;.")!;
    // Move top ball (2) from col 0 (which has [1000, 0, 1, 2] vs [0, 0, 1, 2]) to empty col 3
    const hiddenSt = EngineCore.initialState(hiddenLv);
    const visibleSt = EngineCore.initialState(visibleLv);
    // In hiddenSt, col 0 is [1000, 0, 1, 2]; reveal happens when top ball exposes index 0.
    // Use 2-ball col 0: [1000, 2] vs [0, 2] so moving index 1 reveals index 0.
    hiddenSt.cols[0] = [1000, 2];
    visibleSt.cols[0] = [1, 2];
    const mv = { src: 0, j: 1, dst: 3 };
    const hiddenScore = Solver.scoreMove(hiddenSt, hiddenLv, mv);
    const visibleScore = Solver.scoreMove(visibleSt, visibleLv, mv);
    assert(hiddenScore > visibleScore && Math.abs((hiddenScore - visibleScore) - 18.0) < 1e-6,
      "Fallback hint awards +18 reveal bonus for mystery ball");
  }

  // Bug 5: ProgressionState.getBadge(levelNum) uses destination level
  {
    const prog15 = new ProgressionState(15, 15);
    assert(prog15.getBadge() === 'HARD', "Level 15 default badge is HARD");
    assert(prog15.getBadge(14) === 'NORMAL', "Map replay to level 14 uses NORMAL badge");
    const prog14 = new ProgressionState(14, 15);
    assert(prog14.getBadge(15) === 'HARD', "Map entry to unlocked level 15 uses HARD badge");
    assert(prog14.getBadge(20) === 'VERY_HARD', "Map entry to level 20 uses VERY_HARD badge");
  }

  // Bug 6: Session deserialization rejects mismatched parallel arrays and out-of-range done
  {
    const lv = Level.fromString("4;4:0.0120;1.1021;2.2012;.")!;
    const s = new GameSession(lv);
    s.tryMove(0, 3, 3);
    const validSnap = StorageService.serializeSession(s, 1, false, '', 100);
    assert(StorageService.deserializeSession(JSON.stringify(validSnap)) !== null,
      "Valid serialized session deserializes");

    for (const key of ['targets', 'caps', 'gone', 'locks'] as const) {
      const bad = JSON.parse(JSON.stringify(validSnap));
      bad.state[key].pop();
      assert(StorageService.deserializeSession(JSON.stringify(bad)) === null,
        `Shortened ${key} array is rejected by deserializeSession`);
    }

    const shortCols = JSON.parse(JSON.stringify(validSnap));
    shortCols.state.cols.pop();
    assert(StorageService.deserializeSession(JSON.stringify(shortCols)) === null,
      "Shortened cols array is rejected by deserializeSession");

    const badDone = JSON.parse(JSON.stringify(validSnap));
    badDone.state.done = lv.total_targets + 1;
    assert(StorageService.deserializeSession(JSON.stringify(badDone)) === null,
      "done > total_targets is rejected by deserializeSession");
  }
}

console.log("=== Running TypeScript Ball Sort Core Tests ===");
testCodecRoundtrip();
testMulticolorMoveAndReject();
testCollectIncomingAndRetire();
testMysteryReveal();
testLocksCountAndType();
testUndoAndExtraTube();
testDeadlockReasons();
testGenerator();
testProgressionAndMeta();
testEventThemeScheduling();
testShuffleAndDifficultyTier();
testSessionSerialization();
testAutoFinishQuestsAndAnalytics();
testLevelAuditor();
testDifficultySmoothing();
testResearchBenchmarkAndTrace();
testStreakFlameTiers();
testBugRegressions();
console.log(`=== Result: ${passed} passed, ${failed} failed ===`);

if (failed > 0) {
  process.exit(1);
}
