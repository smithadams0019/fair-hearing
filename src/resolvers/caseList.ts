// The home page's list: every tracked case the signed-in person can see, with its state in one line.

import { route } from '@forge/api';
import { evaluate } from '../engine/evaluate';
import { getRuleSet } from '../engine/ruleSets';
import { listCaseIssueIds, loadCase } from './caseStore';
import { asUser, londonToday } from './jira';
import { query, run } from './db';

export interface CaseRow {
  key: string;
  issueId: string;
  summary: string;
  caseType: 'disciplinary' | 'grievance';
  state: 'blocked' | 'on_track' | 'closed' | 'not_covered';
  /** Plain-words verdict: the blocked rule's id, or the next station id. */
  blockedRuleId: string | null;
  blockedOn: string | null;
  nextStation: string | null;
  nextDate: string | null;
  stops: { id: string; state: string; on: string | null }[];
}

export async function listCases(): Promise<CaseRow[]> {
  const ids = await listCaseIssueIds();
  if (!ids.length) return [];
  // by issue id, which survives a move to another project or a key rename
  const keys = ids.map((c) => String(c.issue_id)).slice(0, 100);
  // Ask Jira as the person, so work item security on HR cases decides what they see.
  // Bulk fetch, not a JQL search: one deleted or moved case would make "key in (...)" fail and empty the whole list.
  const found = await asUser<{ issues: { id: string; key: string; fields: { summary: string } }[] }>(route`/rest/api/3/issue/bulkfetch`, {
    method: 'POST',
    body: JSON.stringify({ issueIdsOrKeys: keys, fields: ['summary'] }),
  });
  // a failed fetch throws: the home page shows its error with Try again, never "No cases tracked yet"
  const visible = new Map(found.issues.map((i) => [String(i.id), { key: i.key, summary: i.fields.summary }]));
  const today = londonToday();
  const rows: CaseRow[] = [];
  for (const c of ids) {
    const seen = visible.get(String(c.issue_id));
    if (!seen) continue;
    const summary = seen.summary;
    const stored = await loadCase(c.issue_id);
    if (!stored) continue;
    const e = evaluate(stored.facts, today);
    const rules = getRuleSet(stored.facts.ruleSetId).rules;
    const held = e.breaches.find((b) => rules.find((r) => r.id === b.ruleId)?.severity === 'refuse');
    rows.push({
      key: seen.key,
      issueId: c.issue_id,
      summary,
      caseType: stored.facts.caseType,
      state: !e.applies ? 'not_covered' : held ? 'blocked' : e.status === 'closed' ? 'closed' : 'on_track',
      blockedRuleId: held?.ruleId ?? null,
      blockedOn: held?.on ?? null,
      nextStation: e.stations.find((s) => s.state === 'due')?.id ?? null,
      nextDate: e.nextDate,
      stops: e.stations.map((x) => ({ id: x.id, state: x.state, on: x.on })),
    });
  }
  const order = { blocked: 0, on_track: 1, not_covered: 2, closed: 3 } as const;
  return rows.sort((a, b) => order[a.state] - order[b.state]);
}

export interface Defaults {
  nation: 'england-and-wales' | 'scotland';
}

export async function getDefaults(): Promise<Defaults> {
  const [row] = await query<{ v: string }>("SELECT v FROM fh_policy WHERE k = 'defaults'");
  const saved = row ? (JSON.parse(row.v) as Partial<Defaults>) : {};
  return { nation: saved.nation === 'scotland' ? 'scotland' : 'england-and-wales' };
}

export async function setDefaults(d: Defaults, actor: string): Promise<Defaults> {
  const clean: Defaults = { nation: d.nation === 'scotland' ? 'scotland' : 'england-and-wales' };
  await run(
    "INSERT INTO fh_policy (k, v, set_by, at) VALUES ('defaults', ?, ?, ?) ON DUPLICATE KEY UPDATE v = VALUES(v), set_by = VALUES(set_by), at = VALUES(at)",
    JSON.stringify(clean),
    actor,
    new Date().toISOString(),
  );
  return clean;
}
