// Plays a casebook replay forward: evaluates the case on every event date and finds the first date on which the
// expected rule refuses. Used by test/evalReplays.test.ts and printed by `npx tsx eval/replayCheck.ts`.

import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { CasebookEntry } from '../src/casebook/casebookTypes';
import { evaluate } from '../src/engine/evaluate';
import { getRuleSet } from '../src/engine/ruleSets';
import type { IsoDate } from '../src/engine/types';

const here = dirname(fileURLToPath(import.meta.url));

export interface ReplayStep {
  on: IsoDate;
  status: string;
  breached: string[];
  refusing: string[];
}

export interface ReplayResult {
  id: string;
  steps: ReplayStep[];
  firstRefusalOn: IsoDate | null;
  firstRefusalRule: string | null;
  firesAtExpected: boolean;
  quietBefore: boolean;
}

export function loadReplays(dir = join(here, '..', 'src', 'casebook')): CasebookEntry[] {
  return readdirSync(dir)
    .filter((f) => /^r\w*\.json$/.test(f))
    .sort()
    .map((f) => JSON.parse(readFileSync(join(dir, f), 'utf8')) as CasebookEntry);
}

/** The case as recorded (record mode): a step that isn't recorded by a date hasn't happened by then. */
export function playReplay(entry: CasebookEntry): ReplayResult {
  const rules = getRuleSet(entry.facts.ruleSetId).rules;
  const dates = [...new Set(entry.facts.events.map((e) => e.on).filter((d): d is IsoDate => Boolean(d)))].sort();
  const steps: ReplayStep[] = dates.map((on) => {
    const ev = evaluate(entry.facts, on, { mode: 'record' });
    const breached = ev.breaches.map((b) => b.ruleId);
    const refusing = breached.filter((id) => rules.find((r) => r.id === id)?.severity === 'refuse');
    return { on, status: ev.status, breached, refusing };
  });
  const hit = steps.find((s) => s.refusing.includes(entry.expected.ruleId));
  const before = steps.filter((s) => s.on < entry.expected.refuseOn);
  return {
    id: entry.id,
    steps,
    firstRefusalOn: hit?.on ?? null,
    firstRefusalRule: hit ? entry.expected.ruleId : null,
    firesAtExpected: hit?.on === entry.expected.refuseOn,
    quietBefore: before.every((s) => !s.refusing.includes(entry.expected.ruleId)),
  };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  for (const r of loadReplays().map(playReplay)) {
    console.log(`${r.id}: expected rule first refuses on ${r.firstRefusalOn ?? 'never'}; at expected date: ${r.firesAtExpected}; quiet before: ${r.quietBefore}`);
    for (const s of r.steps) console.log(`  ${s.on}  ${s.status.padEnd(9)} refusing: ${s.refusing.join(', ') || '-'}`);
  }
}
