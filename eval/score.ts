// Scores one run (a split, masked or unmasked) of the engine or a baseline against the tribunals' own findings.
// Definitions follow eval/PROTOCOL.md.

import { upliftBand, type CorpusStats } from '../src/engine/band';
import { workingDaysBetween } from '../src/engine/calendar/workingDays';
import { evaluate } from '../src/engine/evaluate';
import type { CaseFacts, RuleResult, Verdict } from '../src/engine/types';
import type { Extraction, GoldLabel, Variant } from './evalTypes';
import { families, familyOf } from './families';
import { slaTimerFlags } from './slaTimer';
import { f1, quantile, round, wilson, type Proportion } from './stats';

/** Per judgment, per rule: the engine's verdict (strongest across the disciplinary and grievance facts). */
export interface Prediction {
  judgmentId: string;
  verdicts: Record<string, Verdict>;
  results: RuleResult[];
}

const strength: Record<Verdict, number> = { breached: 4, met: 3, overridden: 2, silent: 1, not_applicable: 0 };

export function predictEngine(x: Extraction, variant: Variant): Prediction {
  const run = x[variant];
  const all: RuleResult[] = [];
  for (const facts of [run.facts, run.grievanceFacts].filter((f): f is CaseFacts => Boolean(f))) {
    all.push(...evaluate(facts, x.decisionDate, { mode: 'findings' }).results);
  }
  const verdicts: Record<string, Verdict> = {};
  for (const r of all) {
    const prev = verdicts[r.ruleId];
    if (!prev || strength[r.verdict] > strength[prev]) verdicts[r.ruleId] = r.verdict;
  }
  return { judgmentId: x.judgmentId, verdicts, results: all };
}

/** A flag-only predictor (baselines): flagged rules are "breached"; nothing is ever "met", so nothing is scored as met. */
export function predictFlags(judgmentId: string, flags: string[]): Prediction {
  const verdicts: Record<string, Verdict> = {};
  for (const id of flags) verdicts[id] = 'breached';
  return { judgmentId, verdicts, results: flags.map((ruleId) => ({ ruleId, verdict: 'breached', reason: 'baseline flag', on: null })) };
}

interface Counts {
  addressed: number;
  scored: number;
  tp: number;
  fnScored: number;
  fnSilent: number;
  fp: number;
  tn: number;
}

function emptyCounts(): Counts {
  return { addressed: 0, scored: 0, tp: 0, fnScored: 0, fnSilent: 0, fp: 0, tn: 0 };
}

export interface FamilyMetrics {
  addressedPairs: number;
  scoredPairs: number;
  scoredCoverage: Proportion;
  recallScored: Proportion;
  recallAllFound: Proportion;
  precision: Proportion;
  f1Scored: number | null;
  unaddressedFlags: number;
}

export interface RunMetrics {
  judgments: number;
  addressedPairs: number;
  scoredPairs: number;
  scoredCoverage: Proportion;
  unaddressedFlags: { count: number; perJudgment: number };
  recallScored: Proportion;
  recallAllFound: Proportion;
  precision: Proportion;
  f1Scored: number | null;
  perFamily: Record<string, FamilyMetrics>;
  upliftExposure: { accuracy: Proportion; sensitivity: Proportion; specificity: Proportion; tp: number; fp: number; tn: number; fn: number };
  bandCalibration: Proportion | null;
  leadTimeWorkingDays: { n: number; median: number | null; p25: number | null; p75: number | null };
  misses: { judgmentId: string; ruleId: string; kind: 'missed_silent' | 'missed_met' | 'false_flag' }[];
  unaddressed: { judgmentId: string; ruleId: string }[];
}

function familyMetrics(c: Counts, unaddressed: number): FamilyMetrics {
  const recallScored = wilson(c.tp, c.tp + c.fnScored);
  const precision = wilson(c.tp, c.tp + c.fp);
  return {
    addressedPairs: c.addressed,
    scoredPairs: c.scored,
    scoredCoverage: wilson(c.scored, c.addressed),
    recallScored,
    recallAllFound: wilson(c.tp, c.tp + c.fnScored + c.fnSilent),
    precision,
    f1Scored: f1(precision.rate, recallScored.rate),
    unaddressedFlags: unaddressed,
  };
}

export function scoreRun(
  gold: GoldLabel[],
  preds: Map<string, Prediction>,
  extractions: Map<string, Extraction> | null,
  corpus: CorpusStats | null,
): RunMetrics {
  const total = emptyCounts();
  const fam: Record<string, Counts> = Object.fromEntries(Object.keys(families).map((f) => [f, emptyCounts()]));
  const famUnaddressed: Record<string, number> = Object.fromEntries(Object.keys(families).map((f) => [f, 0]));
  const misses: RunMetrics['misses'] = [];
  const unaddressed: RunMetrics['unaddressed'] = [];
  let ex = { tp: 0, fp: 0, tn: 0, fn: 0 };
  let bandIn = 0;
  let bandN = 0;
  const lead: number[] = [];

  for (const g of gold) {
    const p = preds.get(g.judgmentId);
    const verdicts = p?.verdicts ?? {};
    const found = new Set(g.codeBreachesFound);
    const rejected = new Set(g.breachesRejected.filter((r) => !found.has(r)));
    for (const ruleId of [...found, ...rejected]) {
      const c = [total, fam[familyOf(ruleId)] ?? emptyCounts()];
      const v = verdicts[ruleId] ?? 'not_applicable';
      const scored = v === 'breached' || v === 'met';
      for (const x of c) {
        x.addressed++;
        if (scored) x.scored++;
        if (found.has(ruleId)) {
          if (v === 'breached') x.tp++;
          else if (v === 'met') x.fnScored++;
          else x.fnSilent++;
        } else if (v === 'breached') x.fp++;
        else if (v === 'met') x.tn++;
      }
      if (found.has(ruleId) && v !== 'breached') misses.push({ judgmentId: g.judgmentId, ruleId, kind: v === 'met' ? 'missed_met' : 'missed_silent' });
      if (rejected.has(ruleId) && v === 'breached') misses.push({ judgmentId: g.judgmentId, ruleId, kind: 'false_flag' });
      if (found.has(ruleId) && v === 'breached' && extractions) {
        const x = extractions.get(g.judgmentId);
        const r = p?.results.find((rr) => rr.ruleId === ruleId && rr.verdict === 'breached');
        const facts = x ? [x.masked.facts, x.masked.grievanceFacts] : [];
        const outcome = facts.flatMap((f) => f?.events ?? []).find((e) => (e.kind === 'decision_sent' || e.kind === 'grievance_outcome_sent') && e.on);
        if (x && r?.on && outcome?.on && r.on <= outcome.on) lead.push(workingDaysBetween(r.on, outcome.on, x.nation));
      }
    }
    const flagged = Object.entries(verdicts).filter(([, v]) => v === 'breached').map(([k]) => k);
    for (const ruleId of flagged) {
      if (!found.has(ruleId) && !rejected.has(ruleId)) {
        unaddressed.push({ judgmentId: g.judgmentId, ruleId });
        const f = familyOf(ruleId);
        if (f in famUnaddressed) famUnaddressed[f] = (famUnaddressed[f] ?? 0) + 1;
      }
    }
    const exposure = flagged.length > 0;
    if (exposure && g.upliftApplied) ex.tp++;
    else if (exposure && !g.upliftApplied) ex.fp++;
    else if (!exposure && g.upliftApplied) ex.fn++;
    else ex.tn++;
    if (corpus && g.upliftApplied && g.upliftPct !== null && p && exposure) {
      const band = upliftBand(p.results.filter((r) => r.verdict === 'breached'), corpus);
      if (band) {
        bandN++;
        if (g.upliftPct >= band.low && g.upliftPct <= band.high) bandIn++;
      }
    }
  }
  ex = { ...ex };
  const recallScored = wilson(total.tp, total.tp + total.fnScored);
  const precision = wilson(total.tp, total.tp + total.fp);
  return {
    judgments: gold.length,
    addressedPairs: total.addressed,
    scoredPairs: total.scored,
    scoredCoverage: wilson(total.scored, total.addressed),
    unaddressedFlags: { count: unaddressed.length, perJudgment: gold.length ? round(unaddressed.length / gold.length, 3) : 0 },
    recallScored,
    recallAllFound: wilson(total.tp, total.tp + total.fnScored + total.fnSilent),
    precision,
    f1Scored: f1(precision.rate, recallScored.rate),
    perFamily: Object.fromEntries(Object.keys(families).map((f) => [f, familyMetrics(fam[f] as Counts, famUnaddressed[f] ?? 0)])),
    upliftExposure: {
      accuracy: wilson(ex.tp + ex.tn, ex.tp + ex.tn + ex.fp + ex.fn),
      sensitivity: wilson(ex.tp, ex.tp + ex.fn),
      specificity: wilson(ex.tn, ex.tn + ex.fp),
      ...ex,
    },
    bandCalibration: corpus ? wilson(bandIn, bandN) : null,
    leadTimeWorkingDays: { n: lead.length, median: quantile(lead, 0.5), p25: quantile(lead, 0.25), p75: quantile(lead, 0.75) },
    misses,
    unaddressed,
  };
}

/** Runs the engine and both baselines over one split and variant. */
export function scoreSplit(gold: GoldLabel[], extractions: Map<string, Extraction>, variant: Variant, corpus: CorpusStats | null) {
  const usable = gold.filter((g) => extractions.has(g.judgmentId));
  const engine = new Map<string, Prediction>();
  const sla = new Map<string, Prediction>();
  const keyword = new Map<string, Prediction>();
  for (const g of usable) {
    const x = extractions.get(g.judgmentId) as Extraction;
    engine.set(g.judgmentId, predictEngine(x, variant));
    sla.set(g.judgmentId, predictFlags(g.judgmentId, [...slaTimerFlags(x[variant].facts), ...(x[variant].grievanceFacts ? slaTimerFlags(x[variant].grievanceFacts as CaseFacts) : [])]));
    keyword.set(g.judgmentId, predictFlags(g.judgmentId, x[variant].keywordFlags));
  }
  return {
    engine: scoreRun(usable, engine, extractions, corpus),
    baselineSlaTimer: summary(scoreRun(usable, sla, null, null)),
    baselineKeyword: summary(scoreRun(usable, keyword, null, null)),
  };
}

/** Baselines are reported without the long miss lists. */
function summary(m: RunMetrics): Omit<RunMetrics, 'misses' | 'unaddressed'> {
  const { misses: _m, unaddressed: _u, ...rest } = m;
  void _m;
  void _u;
  return rest;
}
