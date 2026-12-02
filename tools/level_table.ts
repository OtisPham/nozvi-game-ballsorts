import { writeFileSync } from 'node:fs';
import { auditLevel } from '../src/core/level_auditor';
import { BoardState, EngineCore, Level } from '../src/core/engine';

const MAX_SOLUTIONS = 100;
const NODE_LIMIT = 1200;

function countSolutions(level: Level, maxSolutions = MAX_SOLUTIONS, nodeLimit = NODE_LIMIT): string {
  const start = EngineCore.initialState(level);
  if (EngineCore.isWin(start, level)) return '1';

  const onPath = new Set<string>([start.stateKey()]);
  const dead = new Set<string>();
  let solutions = 0;
  let nodes = 0;
  let aborted = false;

  function dfs(st: BoardState, stKey: string): number {
    nodes++;
    if (nodes > nodeLimit) {
      aborted = true;
      return 0;
    }

    const nexts: { t: BoardState; k: string; win: boolean; done: number }[] = [];
    for (const mv of EngineCore.candidateMoves(st)) {
      const t = st.duplicate();
      if (!EngineCore.applyMove(t, level, mv.src, mv.j, mv.dst)) continue;
      if (EngineCore.isWin(t, level)) {
        nexts.push({ t, k: '', win: true, done: t.done });
        continue;
      }
      const k = t.stateKey();
      if (onPath.has(k) || dead.has(k)) continue;
      nexts.push({ t, k, win: false, done: t.done });
    }

    // Explore winning and higher-progress moves first
    nexts.sort((a, b) => (b.win ? 1 : 0) - (a.win ? 1 : 0) || b.done - a.done);

    let foundHere = 0;
    for (const nxt of nexts) {
      if (nxt.win) {
        solutions++;
        foundHere++;
        if (solutions >= maxSolutions) return foundHere;
        continue;
      }
      onPath.add(nxt.k);
      foundHere += dfs(nxt.t, nxt.k);
      onPath.delete(nxt.k);
      if (solutions >= maxSolutions || aborted) break;
    }

    if (!aborted && foundHere === 0) {
      dead.add(stKey);
    }
    return foundHere;
  }

  dfs(start, start.stateKey());

  if (solutions >= maxSolutions) return `${maxSolutions}+`;
  if (aborted) return solutions > 0 ? `${solutions}+` : '1+';
  return String(Math.max(1, solutions));
}

const rows: string[] = [];
let checked = 0;
let failures = 0;
for (let level = 1; level <= 500; level++) {
  const tiers = level <= 11 ? [2] : [1, 2, 3, 4, 5];
  const cells = Array<string>(5).fill('—');
  const issues: string[] = [];
  for (const tier of tiers) {
    const result = auditLevel(level, tier);
    checked++;
    if (result.ok && result.witnessLength !== undefined && result.specText) {
      const lvObj = Level.fromString(result.specText)!;
      const sols = countSolutions(lvObj);
      cells[tier - 1] = `${result.witnessLength} / ${sols}`;
    } else {
      failures++;
      cells[tier - 1] = 'Failed';
      issues.push(`T${tier} ${result.error ?? 'missing route length'}`);
    }
  }
  rows.push(`| ${level} | ${issues.length ? 'Failed' : 'Passed'} | ${cells.join(' | ')} | ${issues.join(', ')} |`);
}

const report = [
  '# Campaign level checks', '',
  'The campaign is endless. This table covers levels 1–500, the full preset scan range in Level Checker.',
  `Checked ${checked} level and tier combinations. ${checked - failures} passed and ${failures} failed.`, '',
  `Each cell shows \`moves / solutions\`: legal transfers in the verified winning route and distinct winning routes found by bounded DFS (capped at ${MAX_SOLUTIONS} solutions / ${NODE_LIMIT} nodes per check; \`+\` means at least that many exist). A dash marks a tier outside the tutorial scan (levels 1–11 use tier 2). Campaign seed = level × 997 + 13.`, '',
  'Refresh from the repository root with `npx --no-install tsx tools/level_table.ts`.', '',
  '| Level | Check | Tier 1 (moves / sols) | Tier 2 (moves / sols) | Tier 3 (moves / sols) | Tier 4 (moves / sols) | Tier 5 (moves / sols) | Audit issues |',
  '|---:|---|---:|---:|---:|---:|---:|---|',
  ...rows, ''
];
writeFileSync(new URL('../docs/LEVEL_CHECKS.md', import.meta.url), report.join('\n'));
console.log(`${rows.length} levels, ${checked} checks, ${failures} failures`);
if (failures) process.exitCode = 1;
