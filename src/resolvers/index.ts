// Every Forge function the manifest names.

import { atRiskClause, refreshAtRisk } from './atRisk';
import { listCaseIssueIds, loadCase } from './caseStore';

import { syncVerdict } from './verdictSync';
import * as actions from './actions';

export { ui } from './uiResolver';
export { validate } from './validator';

interface IssueEvent {
  issue?: { id?: string | number };
}

/** Jira events (created, updated, commented): refresh the verdict if the issue is a case. */
export async function onIssueEvent(event: IssueEvent): Promise<void> {
  const id = event.issue?.id;
  if (!id) return;
  const stored = await loadCase(String(id));
  if (stored) await syncVerdict(String(id), stored, 'jira-event');
}

/** Once a day: every case's clock moves on a day, so "due" and "next" are recomputed. */
export async function rollClocks(): Promise<void> {
  const all = (await listCaseIssueIds()).sort((a, b) => String(a.issue_id).localeCompare(String(b.issue_id)));
  // start at a different case each day, so if the run is cut short it is never the same cases that wait
  const day = Math.floor(Date.now() / 86_400_000);
  const start = all.length ? day % all.length : 0;
  const cases = [...all.slice(start), ...all.slice(0, start)];
  // five at a time, and the at-risk search refreshed once at the end rather than after every case
  for (let i = 0; i < cases.length; i += 5) {
    await Promise.all(cases.slice(i, i + 5).map(async (c) => {
      try {
        await syncVerdict(c.issue_id, null, 'daily', { skipAtRisk: true });
      } catch (err) {
        console.warn('Daily roll failed', c.issue_key, String(err));
      }
    }));
  }
  await refreshAtRisk().catch((err) => console.warn('Could not refresh procedureAtRisk()', String(err)));
}

/** issue in procedureAtRisk(): Jira calls this the first time a query uses it; later answers are pushed by refreshAtRisk. */
export async function jqlAtRisk(): Promise<{ jql: string }> {
  return { jql: await atRiskClause() };
}

// Rovo and MCP name the person asking in the handler's second argument; actions read it from payload.context
type ActionArg = Record<string, unknown> & { context?: { accountId?: string } };
const withCaller =
  <T>(fn: (p: ActionArg) => T) =>
  (payload: ActionArg, ctx?: { principal?: { accountId?: string } }): T =>
    fn({ ...payload, context: { ...(payload?.context ?? {}), accountId: payload?.context?.accountId ?? ctx?.principal?.accountId } });

export const actCheckStep = withCaller(actions.checkStep);
export const actNextStep = withCaller(actions.nextStep);
export const actIndependence = withCaller(actions.checkIndependence);
export const actExplain = withCaller(actions.explain);
export const actCompanionWindow = withCaller(actions.companionWindow);
export const actRecordEvent = withCaller(actions.recordEvent);
