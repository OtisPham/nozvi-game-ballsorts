import { Generator, GenParams } from './generator';
import { Level } from './engine';
import { RNG } from './rng';
import { ProgressionState, LevelDifficultyBadge } from './progression';

export interface LevelAuditResult {
  levelNum: number;
  tier: number;
  badge: LevelDifficultyBadge;
  ok: boolean;
  error?: string;
  specText?: string;
  witnessLength?: number;
  params: GenParams;
}

export interface LevelAuditSummary {
  fromLevel: number;
  toLevel: number;
  totalChecked: number;
  passed: number;
  failures: LevelAuditResult[];
}

export function auditLevel(
  levelNum: number,
  tier: number = 2,
  maxTries: number = 100
): LevelAuditResult {
  const rng = new RNG(levelNum * 997 + 13);
  const badge = new ProgressionState(levelNum, levelNum).getBadge();
  const params = Generator.paramsForLevel(levelNum, rng, tier, badge);
  const gen = Generator.generate(params, rng, maxTries);

  if (!gen) {
    return {
      levelNum,
      tier,
      badge,
      ok: false,
      error: 'generator_null',
      params
    };
  }

  const level = new Level(gen.spec);
  const errs = level.validate();
  if (errs.length > 0) {
    return {
      levelNum,
      tier,
      badge,
      ok: false,
      error: `validate: ${errs.join(', ')}`,
      specText: gen.text,
      params
    };
  }

  const inv = level.checkInvariant();
  if (inv !== '') {
    return {
      levelNum,
      tier,
      badge,
      ok: false,
      error: `invariant: ${inv}`,
      specText: gen.text,
      params
    };
  }

  if (!Generator.verifyWitness(level, gen.witness)) {
    return {
      levelNum,
      tier,
      badge,
      ok: false,
      error: 'witness_failed',
      specText: gen.text,
      params
    };
  }

  return {
    levelNum,
    tier,
    badge,
    ok: true,
    specText: gen.text,
    witnessLength: gen.witness.length,
    params
  };
}

export function auditLevelRange(
  fromLevel: number,
  toLevel: number,
  tiers: number[] = [1, 2, 3, 4, 5],
  maxTries: number = 100
): LevelAuditSummary {
  const start = Math.max(1, Math.floor(fromLevel));
  const end = Math.max(start, Math.floor(toLevel));
  let totalChecked = 0;
  let passed = 0;
  const failures: LevelAuditResult[] = [];

  for (let lv = start; lv <= end; lv++) {
    const lvTiers = lv <= 11 ? [2] : tiers;
    for (const tier of lvTiers) {
      totalChecked++;
      const res = auditLevel(lv, tier, maxTries);
      if (res.ok) {
        passed++;
      } else {
        failures.push(res);
      }
    }
  }

  return {
    fromLevel: start,
    toLevel: end,
    totalChecked,
    passed,
    failures
  };
}
