// After any change to a case: re-run the engine, store the verdict where Jira can read it (an indexed issue
// property, for JQL and the expression validator), and tell open screens.

import { publishGlobal } from '@forge/realtime';
import { evaluate } from '../engine/evaluate';
import { getRuleSet } from '../engine/ruleSets';
import type { Evaluation } from '../engine/types';
import { loadCase, type StoredCase } from './caseStore';
import { appealOfficerEvidence } from './involvement';
import { run } from './db';
import { londonToday, setIssueProperty } from './jira';
import { refreshAtRisk } from './atRisk';

export const ENGINE_VERSION = '1.0.0';

export interface VerdictProperty {
  status: Evaluation['status'];
  label: string;
  nextDate: string | null;
  blocks: string[];
  overrideOk: boolean;
  asOf: string;
  ruleSetId: string;
}

export const channelFor = (issueId: string) => `fairhearing-case-${issueId}`;

export function toProperty(e: Evaluation, overrideOk: boolean): VerdictProperty {
  // only rules that stop a case: a warning on its own never blocks a move, here as in the code validator
  const refusing = new Set(getRuleSet(e.ruleSetId).rules.filter((r) => r.severity === 'refuse').map((r) => r.id));
  return {
    status: e.status,
    label: e.statusLabel,
    nextDate: e.nextDate,
    blocks: e.breaches.filter((b) => b.verdict === 'breached' && refusing.has(b.ruleId)).map((b) => b.ruleId),
    overrideOk,
    asOf: e.asOf,
    ruleSetId: e.ruleSetId,
  };
}

export async function syncVerdict(issueId: string, stored?: StoredCase | null, reason = 'changed', opts: { skipAtRisk?: boolean } = {}): Promise<Evaluation | null> {
  const c = stored ?? (await loadCase(issueId));
  if (!c) return null;
  const asOf = londonToday();
  // the JQL verdict counts the same Jira evidence about the appeal manager as the validator; if Jira can't be read, the record alone
  const evidence = await appealOfficerEvidence(c).catch(() => []);
  const e = evaluate(c.facts, asOf, { appealOfficerEvidence: evidence });
  const prop = toProperty(e, false);
  await setIssueProperty(issueId, 'fairhearing.verdict', prop);
  // Upsert: Jira events, the daily roll and a person's click can all land at once.
  await run(
    `INSERT INTO fh_verdict (issue_id, issue_key, as_of, status, next_date, blocks_json, engine_version) VALUES (?, ?, ?, ?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE issue_key = VALUES(issue_key), as_of = VALUES(as_of), status = VALUES(status), next_date = VALUES(next_date),
       blocks_json = VALUES(blocks_json), engine_version = VALUES(engine_version)`,
    issueId,
    c.meta.issueKey,
    asOf,
    e.status,
    e.nextDate,
    JSON.stringify(prop.blocks),
    ENGINE_VERSION,
  );
  if (!opts.skipAtRisk) {
    try {
      await refreshAtRisk();
    } catch (err) {
      console.warn('Could not refresh procedureAtRisk()', String(err));
    }
  }
  try {
    await publishGlobal(channelFor(issueId), JSON.stringify({ reason, status: e.status, label: e.statusLabel, at: new Date().toISOString() }));
  } catch (err) {
    console.warn('Realtime publish failed; open screens will catch up on their next poll', String(err));
  }
  return e;
}
