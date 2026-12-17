// issue in procedureAtRisk(): cases that are held, or have a dated step due within a week.
// Jira stores each JQL function's answer (a "precomputation") and reuses it, so whenever a verdict changes the
// app pushes the fresh clause to every stored precomputation of this function.

import { route } from '@forge/api';
import { query } from './db';
import { asApp, londonToday } from './jira';

function addDaysIso(date: string, n: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

export async function atRiskClause(): Promise<string> {
  const rows = await query<{ issue_key: string; status: string; next_date: unknown }>('SELECT issue_key, status, next_date FROM fh_verdict');
  const horizon = addDaysIso(londonToday(), 7);
  const keys = rows
    .filter((r) => r.status === 'held' || (r.next_date !== null && r.next_date !== undefined && String(r.next_date).slice(0, 10) <= horizon))
    .map((r) => r.issue_key);
  // Jira caps a function's result at 1,000 values.
  return keys.length ? `key in (${keys.slice(0, 1000).join(',')})` : 'key = NULL-NONE';
}

interface Precomputation {
  id: string;
  value?: string;
  functionKey?: string;
}

/** Push the current clause into Jira's stored answers for procedureAtRisk(). */
export async function refreshAtRisk(): Promise<number> {
  const clause = await atRiskClause();
  const list = await asApp<{ values?: Precomputation[] }>(route`/rest/api/3/jql/function/computation?maxResults=100`);
  const stale = (list.values ?? []).filter((p) => p.value !== clause);
  if (!stale.length) return 0;
  await asApp(route`/rest/api/3/jql/function/computation`, {
    method: 'POST',
    body: JSON.stringify({ values: stale.map((p) => ({ id: p.id, value: clause })) }),
  });
  return stale.length;
}
