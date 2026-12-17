// npm run eval: recompute every benchmark number from the stored extractions and the gold labels.
//
//   npm run eval                     all splits with stored extractions; deterministic, no network
//   npm run eval -- --split heldout  one split
//   npm run eval -- --fetch          also re-fetch each judgment from the GOV.UK Content API (python3 + pdftotext),
//                                    check its text hash and re-verify every quote against the re-fetched text
//   npm run eval -- --publish        write the result to eval/published-metrics.json (maintainers only)
//
// Prints MATCH when eval/out/metrics.json equals eval/published-metrics.json, else lists the differences.

import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { CorpusStats } from '../src/engine/band';
import type { Extraction, GoldLabel, Split } from './evalTypes';
import { scoreSplit } from './score';
import { wilson } from './stats';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..');

export function readIds(file: string): string[] {
  if (!existsSync(file)) return [];
  return readFileSync(file, 'utf8').split('\n').map((l) => l.trim()).filter(Boolean);
}

export function readGold(file = join(here, 'gold-labels.jsonl')): GoldLabel[] {
  if (!existsSync(file)) return [];
  return readFileSync(file, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l) as GoldLabel);
}

export function readExtractions(dir = join(here, 'extractions')): Map<string, Extraction> {
  const out = new Map<string, Extraction>();
  if (!existsSync(dir)) return out;
  for (const f of readdirSync(dir).filter((x) => x.endsWith('.json')).sort()) {
    const x = JSON.parse(readFileSync(join(dir, f), 'utf8')) as Extraction;
    out.set(x.judgmentId, x);
  }
  return out;
}

/** Whitespace-normalised substring check, the rule every committed quote must pass. */
export function quoteIn(quote: string, text: string): boolean {
  const n = (s: string) => s.replace(/\s+/g, ' ').trim();
  return n(text).includes(n(quote));
}

export function computeMetrics(gold: GoldLabel[], extractions: Map<string, Extraction>, corpus: CorpusStats | null, splits: Split[]) {
  const out: Record<string, unknown> = {};
  for (const split of splits) {
    const g = gold.filter((x) => x.split === split).sort((a, b) => a.judgmentId.localeCompare(b.judgmentId));
    const xs = [...extractions.values()].filter((x) => x.split === split);
    if (!g.length || !xs.length) continue;
    const sentences = xs.reduce((a, x) => a + x.factsSentences, 0);
    const removed = xs.reduce((a, x) => a + x.maskedSentences, 0);
    const quotes = g.flatMap((x) => x.quotes);
    const masked = scoreSplit(g, extractions, 'masked', split === 'heldout' ? corpus : null);
    const unmasked = scoreSplit(g, extractions, 'unmasked', split === 'heldout' ? corpus : null);
    out[split] = {
      judgments: g.length,
      withExtraction: g.filter((x) => extractions.has(x.judgmentId)).length,
      upliftApplied: g.filter((x) => x.upliftApplied).length,
      judgmentsWithFoundBreach: g.filter((x) => x.codeBreachesFound.length > 0).length,
      breachesFound: g.reduce((a, x) => a + x.codeBreachesFound.length, 0),
      breachesRejected: g.reduce((a, x) => a + x.breachesRejected.length, 0),
      labelQuotes: { total: quotes.length, ok: quotes.filter((q) => q.ok).length },
      masker: { factsSentences: sentences, removed, share: wilson(removed, sentences).rate },
      events: {
        masked: xs.reduce((a, x) => a + x.masked.facts.events.length + (x.masked.grievanceFacts?.events.length ?? 0), 0),
        unmasked: xs.reduce((a, x) => a + x.unmasked.facts.events.length + (x.unmasked.grievanceFacts?.events.length ?? 0), 0),
      },
      masked,
      unmasked,
    };
  }
  return out;
}

type Json = null | boolean | number | string | Json[] | { [k: string]: Json };

export function diff(a: Json, b: Json, path = '', out: string[] = []): string[] {
  if (out.length > 50) return out;
  if (typeof a !== typeof b || Array.isArray(a) !== Array.isArray(b) || (a === null) !== (b === null)) {
    out.push(`${path || '/'}: ${JSON.stringify(b)?.slice(0, 80)} -> ${JSON.stringify(a)?.slice(0, 80)}`);
  } else if (a && typeof a === 'object' && b && typeof b === 'object') {
    const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
    for (const k of [...keys].sort()) diff((a as Record<string, Json>)[k] ?? null, (b as Record<string, Json>)[k] ?? null, `${path}/${k}`, out);
  } else if (a !== b) {
    out.push(`${path}: published ${JSON.stringify(b)} -> now ${JSON.stringify(a)}`);
  }
  return out;
}

function fetchCheck(extractions: Map<string, Extraction>, gold: GoldLabel[], split: Split | 'all'): number {
  const ids = [...extractions.values()].filter((x) => split === 'all' || x.split === split);
  const payload = ids.map((x) => ({
    judgmentId: x.judgmentId,
    url: x.url,
    canonSha256: x.canonSha256,
    quotes: [
      ...(gold.find((g) => g.judgmentId === x.judgmentId)?.quotes.filter((q) => q.sourceJudgmentId === x.judgmentId).map((q) => q.text) ?? []),
    ],
  }));
  const tmp = join(here, 'out', 'fetch-request.json');
  writeFileSync(tmp, JSON.stringify(payload));
  console.log(`Re-fetching ${payload.length} judgments from the GOV.UK Content API at <= 4 requests a second...`);
  const res = JSON.parse(execFileSync('python3', [join(root, 'data-pipeline', 'refetch.py'), tmp], { encoding: 'utf8', maxBuffer: 1 << 28 })) as {
    judgmentId: string;
    hashOk: boolean;
    quotesOk: number;
    quotesBad: number;
  }[];
  const drift = res.filter((r) => !r.hashOk);
  const bad = res.reduce((a, r) => a + r.quotesBad, 0);
  console.log(`Hashes: ${res.length - drift.length}/${res.length} match. Quotes re-verified: ${res.reduce((a, r) => a + r.quotesOk, 0)} ok, ${bad} not found.`);
  for (const d of drift.slice(0, 20)) console.log(`  drift: ${d.judgmentId}`);
  return drift.length + bad;
}

function main() {
  const args = process.argv.slice(2);
  const splitArg = (args[args.indexOf('--split') + 1] as Split | undefined) ?? undefined;
  const splits: Split[] = args.includes('--split') && splitArg ? [splitArg] : ['training', 'heldout'];
  const gold = readGold();
  const extractions = readExtractions();
  const corpus = JSON.parse(readFileSync(join(root, 'src', 'engine', 'corpusStats.json'), 'utf8')) as CorpusStats;
  const ids = { training: readIds(join(here, 'training.ids.txt')), heldout: readIds(join(here, 'heldout.ids.txt')) };
  console.log(`Fair Hearing benchmark. Training ids ${ids.training.length}, held-out ids ${ids.heldout.length}, gold labels ${gold.length}, stored extractions ${extractions.size}.`);
  const metrics = computeMetrics(gold, extractions, corpus, splits);
  mkdirSync(join(here, 'out'), { recursive: true });
  const { misses, slim } = splitMisses(metrics);
  writeFileSync(join(here, 'out', 'metrics.json'), JSON.stringify(slim, null, 1) + '\n');
  writeFileSync(join(here, 'out', 'misses.json'), JSON.stringify(misses, null, 1) + '\n');
  for (const [split, m] of Object.entries(slim)) printSummary(split, m as Record<string, unknown>);
  let problems = 0;
  if (args.includes('--fetch')) problems += fetchCheck(extractions, gold, splits.length === 1 ? (splits[0] as Split) : 'all');
  const pubFile = join(here, 'published-metrics.json');
  if (args.includes('--publish')) {
    writeFileSync(pubFile, JSON.stringify(slim, null, 1) + '\n');
    console.log('Wrote eval/published-metrics.json');
  }
  if (!existsSync(pubFile)) {
    console.log('No eval/published-metrics.json to compare against.');
    process.exit(1);
  }
  const published = JSON.parse(readFileSync(pubFile, 'utf8')) as Record<string, Json>;
  const compare = Object.fromEntries(Object.keys(slim).map((k) => [k, published[k] ?? null])) as Json;
  const d = diff(slim as Json, compare);
  if (d.length === 0 && problems === 0) console.log('MATCH');
  else {
    console.log(`DIFFERENCES (${d.length}${problems ? `, plus ${problems} fetch problems` : ''}):`);
    for (const line of d) console.log(`  ${line}`);
    process.exit(1);
  }
}

function splitMisses(metrics: Record<string, unknown>) {
  const misses: Record<string, unknown> = {};
  const slim = JSON.parse(JSON.stringify(metrics)) as Record<string, Record<string, Record<string, Record<string, unknown>>>>;
  for (const [split, m] of Object.entries(slim)) {
    for (const variant of ['masked', 'unmasked']) {
      const e = m[variant]?.engine;
      if (!e) continue;
      misses[`${split}/${variant}`] = { misses: e.misses, unaddressed: e.unaddressed };
      e.misses = (e.misses as unknown[]).length as unknown as Record<string, unknown>;
      e.unaddressed = (e.unaddressed as unknown[]).length as unknown as Record<string, unknown>;
    }
  }
  return { misses, slim };
}

function pct(p: { k: number; n: number; rate: number | null; ci95: [number, number] | null }): string {
  if (p.rate === null || !p.ci95) return `${p.k}/${p.n}`;
  return `${p.k}/${p.n} = ${(p.rate * 100).toFixed(1)}% (95% CI ${(p.ci95[0] * 100).toFixed(1)}–${(p.ci95[1] * 100).toFixed(1)})`;
}

function printSummary(split: string, m: Record<string, unknown>) {
  const v = m as { judgments: number; masked: { engine: Record<string, unknown>; baselineSlaTimer: Record<string, unknown>; baselineKeyword: Record<string, unknown> }; unmasked: { engine: Record<string, unknown> } };
  type P = Parameters<typeof pct>[0];
  const line = (name: string, e: Record<string, unknown>) =>
    `  ${name.padEnd(18)} recall(scored) ${pct(e.recallScored as P)} | recall(all found) ${pct(e.recallAllFound as P)} | precision ${pct(e.precision as P)}`;
  console.log(`\n[${split}] ${v.judgments} judgments`);
  console.log(`  scored coverage ${pct(v.masked.engine.scoredCoverage as P)}; unaddressed flags ${JSON.stringify(v.masked.engine.unaddressedFlags)}`);
  console.log(line('engine (masked)', v.masked.engine));
  console.log(line('engine (unmasked)', v.unmasked.engine));
  console.log(line('SLA timer (b)', v.masked.baselineSlaTimer));
  console.log(line('keyword (c)', v.masked.baselineKeyword));
  const fams = v.masked.engine.perFamily as Record<string, { scoredPairs: number; addressedPairs: number; recallScored: P; recallAllFound: P; precision: P; unaddressedFlags: number }>;
  for (const [name, f] of Object.entries(fams)) {
    if (!f.addressedPairs) continue;
    console.log(`    ${name.padEnd(13)} addressed ${String(f.addressedPairs).padStart(3)} scored ${String(f.scoredPairs).padStart(3)} | recall(scored) ${pct(f.recallScored)} | recall(all) ${pct(f.recallAllFound)} | precision ${pct(f.precision)} | unaddressed flags ${f.unaddressedFlags}`);
  }
  const kw = v.masked.baselineKeyword as { unaddressedFlags: { count: number }; upliftExposure: { specificity: P } };
  console.log(`  keyword (c) unaddressed flags ${kw.unaddressedFlags.count}; uplift specificity ${pct(kw.upliftExposure.specificity)}`);
  const ux = v.masked.engine.upliftExposure as { accuracy: P; sensitivity: P; specificity: P };
  console.log(`  uplift exposure: accuracy ${pct(ux.accuracy)}, sensitivity ${pct(ux.sensitivity)}, specificity ${pct(ux.specificity)}`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) main();
