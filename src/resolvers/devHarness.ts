// Development-only web trigger for checking the back end on the dev site without a browser.
// Never in the committed manifest: scripts/enableDevHarness.sh adds it to a development deploy only.

import { casebook } from '../casebook/index';
import { evaluate } from '../engine/evaluate';
import type { CaseFacts, ProcEvent } from '../engine/types';
import { addEvent, createCase, loadCase, setParty } from './caseStore';
import { appGetIssue, londonToday } from './jira';
import { attachGuard, ensureProject, openAsCase } from './openCase';
import { syncVerdict } from './verdictSync';
import { readAudit, sha256Hex } from './audit';
import * as actions from './actions';
import { jqlAtRisk, onIssueEvent, rollClocks } from './index';
import { refreshAtRisk } from './atRisk';

interface WebRequest {
  body?: string;
  queryParameters?: Record<string, string[]>;
}

const reply = (statusCode: number, body: unknown) => ({ statusCode, headers: { 'Content-Type': ['application/json'] }, body: JSON.stringify(body, null, 1) });

export async function devHarness(req: WebRequest) {
  try {
    const q = (k: string) => req.queryParameters?.[k]?.[0];
    const body = req.body ? (JSON.parse(req.body) as Record<string, unknown>) : {};
    switch (q('op')) {
      case 'guard': {
        const { project, created } = await ensureProject(String(q('lead')));
        return reply(200, { project: project.key, created, guard: await attachGuard(project) });
      }
      case 'start': {
        const issue = await appGetIssue(String(q('key')));
        const facts = body.facts as CaseFacts;
        if (!(await loadCase(issue.id))) {
          await createCase({ issueId: issue.id, issueKey: issue.key, caseType: facts.caseType, nation: facts.nation, ruleSetId: facts.ruleSetId, openedOn: londonToday() }, 'harness');
          for (const p of facts.parties) await setParty(issue.id, p, 'harness');
        }
        for (const e of facts.events) await addEvent(issue.id, { ...e, id: `${e.id}-${Date.now().toString(36)}` } as ProcEvent, 'harness');
        const e = await syncVerdict(issue.id, null, 'harness');
        return reply(200, { issue: issue.key, status: e?.statusLabel, next: e?.nextAction });
      }
      case 'view': {
        const issue = await appGetIssue(String(q('key')));
        const stored = await loadCase(issue.id);
        return reply(200, stored ? { stored, evaluation: evaluate(stored.facts, londonToday()) } : { stored: null });
      }
      case 'open':
        return reply(200, await openAsCase({ replayId: String(q('replay')) }, { accountId: String(q('lead')) }, 'app'));
      case 'audit':
        return reply(200, (await readAudit()).slice(-20));
      case 'verify': {
        const { verifyChain } = await import('../engine/auditChain');
        const entries = await readAudit();
        return reply(200, { entries: entries.length, check: await verifyChain(entries, sha256Hex) });
      }
      case 'jql':
        return reply(200, { ...(await jqlAtRisk()), refreshed: await refreshAtRisk() });
      case 'event':
        await onIssueEvent({ issue: { id: String(q('id')) } });
        return reply(200, { ok: true });
      case 'roll':
        await rollClocks();
        return reply(200, { ok: true });
      case 'action': {
        const name = String(q('name'));
        const fns: Record<string, (p: Record<string, unknown>) => unknown> = {
          checkStep: actions.checkStep,
          nextStep: actions.nextStep,
          checkIndependence: actions.checkIndependence,
          explain: actions.explain,
          companionWindow: actions.companionWindow,
          recordEvent: actions.recordEvent,
        };
        const fn = fns[name];
        return reply(200, fn ? { answer: await fn(body) } : { error: 'no such action' });
      }
      case 'casebook':
        return reply(200, casebook.map((c) => c.id));
      default:
        return reply(400, { error: 'op?' });
    }
  } catch (err) {
    return reply(500, { error: String(err), stack: err instanceof Error ? err.stack?.split('\n').slice(0, 5) : null });
  }
}
