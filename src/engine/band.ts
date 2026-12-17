// The uplift band on the meter. It is read from published judgments (training split only), never predicted:
// "10–25% added in 41 of 63 published judgments with this failure (median 15%)".

import corpus from './corpusStats.json';
import { findRule } from './ruleSets';
import type { RuleResult } from './types';

export interface CorpusJudgment {
  judgmentId: string;
  caseNo: string;
  url: string;
  decisionDate: string;
  upliftPct: number | null;
  quote: string;
}

export interface RuleStat {
  nJudgments: number;
  nUplift: number;
  p25: number | null;
  median: number | null;
  p75: number | null;
  judgments: CorpusJudgment[];
}

export interface CorpusStats {
  split: string;
  builtAt: string | null;
  nJudgments: number;
  rules: Record<string, RuleStat>;
}

export interface Band {
  low: number;
  high: number;
  median: number | null;
  nUplift: number;
  nJudgments: number;
  drivers: { ruleId: string; stat: RuleStat }[];
}

const stats = corpus as CorpusStats;

/** The 2015 rule id that carries the same duty (corpus stats are keyed by the 2015 Code). */
export function statKey(ruleId: string): string {
  if (ruleId.startsWith('DG2015-')) return ruleId;
  const rule = findRule(ruleId);
  return rule?.sameAs?.['UK-ACAS-DG-2015'] ?? ruleId;
}

export function statFor(ruleId: string, source: CorpusStats = stats): RuleStat | null {
  return source.rules[statKey(ruleId)] ?? null;
}

/** Union of the inter-quartile ranges of every breached, uplift-relevant rule with corpus evidence. */
export function upliftBand(breaches: RuleResult[], source: CorpusStats = stats): Band | null {
  const drivers = breaches
    .filter((b) => b.verdict === 'breached' && findRule(b.ruleId)?.upliftRelevant)
    .map((b) => ({ ruleId: b.ruleId, stat: statFor(b.ruleId, source) }))
    .filter((d): d is { ruleId: string; stat: RuleStat } => Boolean(d.stat && d.stat.nUplift > 0 && d.stat.p25 !== null && d.stat.p75 !== null));
  if (!drivers.length) return null;
  const best = drivers.reduce((a, b) => (b.stat.nJudgments > a.stat.nJudgments ? b : a));
  return {
    low: Math.min(...drivers.map((d) => d.stat.p25 as number)),
    high: Math.max(...drivers.map((d) => d.stat.p75 as number)),
    median: best.stat.median,
    nUplift: best.stat.nUplift,
    nJudgments: best.stat.nJudgments,
    drivers,
  };
}
