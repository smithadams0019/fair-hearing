// Every Forge function the manifest names.

import { atRiskClause } from './atRisk';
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
  const cases = await listCaseIssueIds();
  for (const c of cases) {
    try {
      await syncVerdict(c.issue_id, null, 'daily');
    } catch (err) {
      console.warn('Daily roll failed', c.issue_key, String(err));
    }
  }
}

/** issue in procedureAtRisk(): Jira calls this the first time a query uses it; later answers are pushed by refreshAtRisk. */
export async function jqlAtRisk(): Promise<{ jql: string }> {
  return { jql: await atRiskClause() };
}

export const actCheckStep = actions.checkStep;
export const actNextStep = actions.nextStep;
export const actIndependence = actions.checkIndependence;
export const actExplain = actions.explain;
export const actCompanionWindow = actions.companionWindow;
export const actRecordEvent = actions.recordEvent;
