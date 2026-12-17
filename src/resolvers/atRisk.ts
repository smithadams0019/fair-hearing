// issue in procedureAtRisk(): cases that are held, or have a dated step due within a week.
// Jira stores each JQL function's answer (a "precomputation") and reuses it, so whenever a verdict changes the
// app pushes the fresh clause to every stored precomputation of this function.

import { route } from '@forge/api';
import { asApp, londonToday } from './jira';

function addDaysIso(date: string, n: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/**
 * The clause reads the verdict Fair Hearing indexes on every case (the fairhearing.verdict property), so Jira applies
 * its own permissions and a deleted case simply drops out: listing keys made one deleted or hidden case break the query.
 */
export async function atRiskClause(): Promise<string> {
  const horizon = addDaysIso(londonToday(), 7);
  return `(procedureStatus = "held" OR procedureNextDate <= "${horizon}")`;
}

interface Precomputation {
  id: string;
  value?: string;
  functionKey?: string;
}

/** Push the current clause into Jira's stored answers for procedureAtRisk(). */
export async function refreshAtRisk(): Promise<number> {
  const clause = await atRiskClause();
  // every stored answer, a page at a time
  const all: Precomputation[] = [];
  for (let startAt = 0; ; startAt += 100) {
    const page = await asApp<{ values?: Precomputation[]; isLast?: boolean }>(route`/rest/api/3/jql/function/computation?maxResults=100&startAt=${String(startAt)}`);
    all.push(...(page.values ?? []));
    if (page.isLast !== false || !(page.values ?? []).length) break;
  }
  const stale = all.filter((p) => p.value !== clause);
  if (!stale.length) return 0;
  await asApp(route`/rest/api/3/jql/function/computation`, {
    method: 'POST',
    body: JSON.stringify({ values: stale.map((p) => ({ id: p.id, value: clause })) }),
  });
  return stale.length;
}
