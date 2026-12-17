// The Jira workflow validator. Jira calls it on every guarded transition; it re-runs the engine on fresh
// facts and refuses with the Code paragraph. If anything goes wrong it refuses too (fail closed).

import { evaluateTransition } from '../engine/evaluate';
import type { TransitionTarget } from '../engine/types';
import { loadCase } from './caseStore';
import { appendAudit } from './audit';
import { jiraInvolvement } from './involvement';
import { londonToday, statusName } from './jira';

interface ValidatorArgs {
  issue: { id: number | string; key: string };
  transition?: { from?: { id: string }; to?: { id: string } };
  user?: { accountId: string };
}

/** Which guarded step a target status stands for, from its name. Unknown statuses aren't guarded. */
export function targetForStatus(name: string): TransitionTarget | null {
  const n = name.toLowerCase();
  if (/appeal/.test(n) && /(decid|outcome|heard|result|closed)/.test(n)) return 'appeal_decided';
  if (/grievance/.test(n) && /(outcome|decid|decision)/.test(n)) return 'grievance_outcome';
  if (/dismiss/.test(n)) return 'dismissal';
  if (/(outcome|decision|determin|warning)/.test(n)) return 'outcome';
  if (/^(done|closed|resolved|complete)/.test(n)) return 'close';
  return null;
}

export async function validate(args: ValidatorArgs): Promise<{ result: boolean; errorMessage?: string }> {
  const issueId = String(args.issue.id);
  try {
    const stored = await loadCase(issueId);
    if (!stored) return { result: true };
    const toId = args.transition?.to?.id;
    const target = toId ? targetForStatus(await statusName(toId)) : null;
    if (!target) return { result: true };
    const officer = stored.facts.parties.find((p) => p.role === 'appeal_officer');
    const evidence =
      target === 'appeal_decided' && officer?.accountId
        ? await jiraInvolvement(stored.meta.issueKey, officer.accountId, { playMode: Boolean(stored.meta.playAccount) })
        : [];
    const r = evaluateTransition(stored.facts, target, londonToday(), { appealOfficerEvidence: evidence });
    await appendAudit(issueId, r.allow ? 'transition_allowed' : 'transition_refused', {
      target,
      ruleIds: r.ruleIds,
      user: args.user?.accountId ?? null,
    });
    return r.allow ? { result: true } : { result: false, errorMessage: r.message };
  } catch (err) {
    const ref = `FH-${Date.now().toString(36).toUpperCase()}`;
    console.error('Validator failed', ref, String(err));
    return { result: false, errorMessage: `Fair Hearing couldn't check this step (error ref ${ref}). Try again or ask your Jira admin.` };
  }
}
