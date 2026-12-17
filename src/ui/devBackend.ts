// In-browser stand-in for the Forge back end, used when the UI is opened outside Jira (local preview and
// Playwright). It runs the same engine on a case built from the fixture named in the URL.

import { evaluate } from '../engine/evaluate';
import { independence } from '../engine/independence';
import { portalView } from '../engine/portalView';
import { s10Window, formatDay } from '../engine/calendar/workingDays';
import type { CaseFacts, ProcEvent } from '../engine/types';
import type { ModuleKey, UiContext } from './bridge';
import { devFixtures } from './devFixtures';
import { entryText, GENESIS, type AuditEntry } from '../engine/auditChain';

async function sha256Hex(text: string): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** A small, correctly chained record for the settings preview, as the back end would return it. */
async function devChain(issueKey?: string): Promise<AuditEntry[]> {
  const rows: [string, string, unknown, string][] = [
    ['10014', 'case_opened', { caseType: 'disciplinary', actor: 'acc-you' }, '2026-10-19T09:12:00.000Z'],
    ['10014', 'event_recorded', { kind: 'notice_sent', on: '2026-10-29', actor: 'acc-you' }, '2026-10-29T14:03:00.000Z'],
    ['10014', 'event_recorded', { kind: 'hearing_held', on: '2026-11-05', actor: 'acc-you' }, '2026-11-05T16:40:00.000Z'],
    ['10014', 'event_recorded', { kind: 'decision_sent', on: '2026-11-10', actor: 'acc-you' }, '2026-11-10T11:21:00.000Z'],
    ['10014', 'transition_refused', { ruleIds: ['DG2015-dismissal-appeal'] }, '2026-11-10T11:25:00.000Z'],
    ['10012', 'case_opened', { caseType: 'grievance', actor: 'acc-you' }, '2026-12-08T10:00:00.000Z'],
    ['10012', 'event_recorded', { kind: 'grievance_raised', on: '2026-12-08', actor: 'acc-you' }, '2026-12-08T10:02:00.000Z'],
  ];
  const ids: Record<string, string> = { 'HR-14': '10014', 'HR-12': '10012' };
  const prev = new Map<string, string>();
  const out: AuditEntry[] = [];
  let n = 0;
  for (const [issueId, kind, payload, at] of rows) {
    n += 1;
    const p = prev.get(issueId) ?? GENESIS;
    const sha = await sha256Hex(entryText(p, issueId, kind, payload, at));
    prev.set(issueId, sha);
    out.push({ seq: n, issueId, kind, payload, at, prevSha256: p, sha256: sha });
  }
  return issueKey ? out.filter((e) => e.issueId === ids[issueKey]) : out;
}

const params = new URLSearchParams(typeof window === 'undefined' ? '' : window.location.search);
const screenToModule: Record<string, ModuleKey> = { panel: 'fh-rail', glance: 'fh-glance', portal: 'fh-portal', casebook: 'fh-casebook', rulebook: 'fh-rulebook', automation: 'fh-check-step' };
const today = params.get('today') ?? '2026-12-16';
const fixtureName = params.get('fixture') ?? 'held';
let facts: CaseFacts | null = devFixtures[fixtureName]?.() ?? null;
let seq = 0;

export async function devContext(): Promise<UiContext> {
  const theme = params.get('theme') === 'dark' ? 'dark' : 'light';
  const { setGlobalTheme } = await import('@atlaskit/tokens/set-global-theme');
  await setGlobalTheme({ colorMode: theme });
  return { moduleKey: screenToModule[params.get('screen') ?? 'panel'] ?? 'fh-rail', accountId: 'acc-you', siteUrl: null, issueKey: 'FAIRH-7', theme };
}

function view() {
  if (!facts) return { issue: { id: '10001', key: 'FAIRH-7' }, stored: null };
  const officer = facts.parties.find((p) => p.role === 'appeal_officer');
  const evaluation = evaluate(facts, today);
  const appealCheck = officer ? independence(facts, { partyId: officer.id, ...(officer.accountId ? { accountId: officer.accountId } : {}), label: officer.label }, 'appeal_officer', [], ['case', 'jira']) : null;
  return {
    issue: { id: '10001', key: 'FAIRH-7' },
    stored: { meta: { issueId: '10001', issueKey: 'FAIRH-7', replayOf: 'R1', playAccount: 'acc-you', openedOn: today }, facts },
    evaluation,
    appealCheck,
    asOf: today,
    channel: 'dev',
    viewer: 'acc-you',
  };
}

const delay = <T,>(v: T) => new Promise<T>((r) => setTimeout(() => r(v), 60));

export async function devInvoke(name: string, payload: Record<string, unknown>): Promise<unknown> {
  switch (name) {
    case 'getCase':
      if (fixtureName === 'error') throw new Error('Jira did not answer. Check your connection and try again.');
      return delay(view());
    case 'startCase':
      facts = { caseType: payload.caseType as CaseFacts['caseType'], nation: payload.nation as CaseFacts['nation'], ruleSetId: payload.ruleSetId as CaseFacts['ruleSetId'], parties: [], events: [] };
      // as the real resolver does for a project admin in an HR space: the check goes on the workflow
      return delay({ ...view(), guard: { attached: true, transitions: ['Outcome Determination'], note: null } });
    case 'updateCase':
      if (facts) facts = { ...facts, ...(payload as Partial<CaseFacts>) };
      return delay(view());
    case 'recordEvent': {
      if (!facts) return delay(view());
      seq += 1;
      facts = { ...facts, events: [...facts.events, { ...(payload.event as ProcEvent), id: `dev-${seq}`, source: 'rail' }] };
      return delay(view());
    }
    case 'setParty': {
      if (!facts) return delay(view());
      const p = payload as { role: CaseFacts['parties'][number]['role']; accountId?: string; label: string };
      facts = { ...facts, parties: [...facts.parties.filter((x) => x.role !== p.role), { id: `party-${p.role}`, role: p.role, label: p.label, ...(p.accountId ? { accountId: p.accountId } : {}) }] };
      return delay(view());
    }
    case 'checkPerson': {
      const p = payload as { accountId: string; label: string };
      return delay(independence(facts!, { accountId: p.accountId, label: p.label }, 'appeal_officer', [], ['case', 'jira']));
    }
    case 'addOverride': {
      const p = payload as { ruleId: string; reason: string };
      if (facts) facts = { ...facts, overrides: [...(facts.overrides ?? []), { ruleId: p.ruleId, reason: p.reason, actor: 'acc-you', at: today }] };
      return delay(view());
    }
    case 'searchUsers':
      return delay([
        { accountId: 'acc-you', displayName: 'You', avatar: null },
        { accountId: 'acc-c', displayName: 'Manager C', avatar: null },
      ]);
    case 'portalView':
      return delay(facts ? { active: true, requestKey: 'FAIRH-7', view: portalView(facts, today) } : { active: false });
    case 'portalAcknowledge': {
      if (!facts) return delay({ active: false });
      seq += 1;
      facts = { ...facts, events: [...facts.events, { id: `ack-${seq}`, kind: 'acknowledged', on: today, source: 'portal', station: payload.station as ProcEvent['station'] }] };
      return delay({ active: true, requestKey: 'FAIRH-7', view: portalView(facts, today) });
    }
    case 'portalCompanion': {
      const v = portalView(facts!, today);
      const alt = String(payload.alternativeOn);
      const w = s10Window(v.meeting!.on, facts!.nation);
      const inside = alt <= w.lastDay && alt > v.meeting!.on;
      seq += 1;
      facts = { ...facts!, events: [...facts!.events, { id: `dev-${seq}`, kind: 'companion_postponement_requested', on: today, meetingOn: v.meeting!.on, alternativeOn: alt, source: 'portal' }] };
      const message = inside
        ? `That is inside the five working days ending ${formatDay(w.lastDay)}, so the meeting must move (Employment Relations Act 1999 s.10(4)–(5)).`
        : `That is after ${formatDay(w.lastDay)}, the end of the five working days. The employer may agree but doesn't have to.`;
      return delay({ inside, windowEnds: w.lastDay, message, view: portalView(facts!, today) });
    }
    case 'portalAsk':
      return delay({ sent: true });
    case 'listCases': {
      if (params.get('cases') === 'none') return delay({ cases: [] });
      return delay({
        cases: [
          { key: 'HR-14', issueId: '10014', summary: 'Disciplinary: conduct at the stores Christmas party', caseType: 'disciplinary', state: 'blocked', blockedRuleId: 'DG2015-dismissal-appeal', blockedOn: '2026-11-10', nextStation: 'appeal_offered', nextDate: null, stops: [{ id: 'concern', state: 'done', on: null },{ id: 'fact_finding', state: 'done', on: null },{ id: 'written_notice', state: 'done', on: null },{ id: 'hearing', state: 'done', on: null },{ id: 'decision', state: 'done', on: null },{ id: 'appeal_offered', state: 'missed', on: null },{ id: 'appeal_heard', state: 'waiting', on: null },{ id: 'appeal_outcome', state: 'waiting', on: null }] },
          { key: 'HR-12', issueId: '10012', summary: 'Grievance about shift allocation', caseType: 'grievance', state: 'on_track', blockedRuleId: null, blockedOn: null, nextStation: 'grievance_meeting', nextDate: '2026-12-21', stops: [{ id: 'grievance_raised', state: 'done', on: null },{ id: 'grievance_meeting', state: 'due', on: null },{ id: 'grievance_decision', state: 'waiting', on: null },{ id: 'appeal_offered', state: 'waiting', on: null },{ id: 'appeal_heard', state: 'waiting', on: null },{ id: 'appeal_outcome', state: 'waiting', on: null }] },
          { key: 'HR-9', issueId: '10009', summary: 'Disciplinary: unauthorised absence', caseType: 'disciplinary', state: 'on_track', blockedRuleId: null, blockedOn: null, nextStation: 'hearing', nextDate: '2026-12-18', stops: [{ id: 'concern', state: 'done', on: null },{ id: 'fact_finding', state: 'done', on: null },{ id: 'written_notice', state: 'done', on: null },{ id: 'hearing', state: 'due', on: null },{ id: 'decision', state: 'waiting', on: null },{ id: 'appeal_offered', state: 'waiting', on: null },{ id: 'appeal_heard', state: 'waiting', on: null },{ id: 'appeal_outcome', state: 'waiting', on: null }] },
          { key: 'HR-3', issueId: '10003', summary: 'Grievance about a manager', caseType: 'grievance', state: 'closed', blockedRuleId: null, blockedOn: null, nextStation: null, nextDate: null, stops: [{ id: 'grievance_raised', state: 'done', on: null },{ id: 'grievance_meeting', state: 'done', on: null },{ id: 'grievance_decision', state: 'done', on: null },{ id: 'appeal_offered', state: 'not_applicable', on: null },{ id: 'appeal_heard', state: 'not_applicable', on: null },{ id: 'appeal_outcome', state: 'not_applicable', on: null }] },
        ],
      });
    }
    case 'portalLink':
      return delay({ url: null });
    case 'getDefaults':
      return delay({ nation: 'england-and-wales' });
    case 'setDefaults':
      return delay(payload);
    case 'auditExport':
      return delay({ entries: await devChain(payload.issueKey as string | undefined), exportedAt: '2026-12-16T10:00:00.000Z' });
    case 'openAsCase':
      return delay({ issueKey: 'FAIRH-8', projectKey: 'FAIRH', projectCreated: true, guard: { attached: true, transitions: ['Determine Outcome', 'Closed'], note: null }, siteUrl: null });
    case 'setupStatus':
      return delay({ projectKey: null, projectName: 'Fair Hearing: HR cases' });
    default:
      throw new Error(`No dev handler for ${name}`);
  }
}
