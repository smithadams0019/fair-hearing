// Calls from the Custom UI. Every call that touches a case first asks Jira, as the signed-in person, whether
// they can see it; the portal path asks Jira Service Management instead, which is how customers see requests.

import Resolver from '@forge/resolver';
import api, { route } from '@forge/api';
import { s10Window, formatDay } from '../engine/calendar/workingDays';
import { evaluate, excusedKey } from '../engine/evaluate';
import { independence } from '../engine/independence';
import { portalView } from '../engine/portalView';
import type { CaseType, EventKind, Nation, ProcEvent, Role, RuleSetId } from '../engine/types';
import { readAudit, appendAudit } from './audit';
import { addEvent, addOverride, createCase, listCaseIssueIds, loadCase, setParty, updateCaseSettings } from './caseStore';
import { appealCutoff, beforeCutoff, jiraInvolvement } from './involvement';
import type { Involvement, EvidenceSource } from '../engine/independence';
import { addComment, appGetIssue, appUser, londonToday, userAdministersProject, userCanEdit, userCanSee, userIsJiraAdmin } from './jira';
import { needFor, settingsNeedAdmin, validCaseType, validNation } from './access';
import { allRuleSets } from '../engine/ruleSets';
import { guardSpaceOf, openAsCase, setupStatus } from './openCase';
import { getDefaults, listCases, setDefaults, type Defaults } from './caseList';
import { channelFor, syncVerdict } from './verdictSync';

/**
 * After a step is saved, a failed verdict refresh must not report the save as failed (people would record the
 * step again): the change is kept, and the verdict catches up on the next change or the daily roll.
 */
async function refreshAfterWrite(issueId: string, reason: string): Promise<void> {
  await syncVerdict(issueId, null, reason).catch((err) => console.warn('Verdict refresh failed after a saved change', issueId, String(err)));
}

const resolver = new Resolver();

type Handler = Parameters<Resolver['define']>[1];
/** Every call goes through the access rules first: the portal reaches only its own request, site-wide calls need a Jira administrator. */
function define(name: string, fn: Handler) {
  resolver.define(name, async (req) => {
    const need = needFor(name, (req.context as { moduleKey?: string }).moduleKey);
    if (need === 'refuse') throw new Error('Not available here.');
    if (need === 'admin' && !(await userIsJiraAdmin())) throw new Error('Only a Jira administrator can do this.');
    return fn(req);
  });
}

interface Ctx {
  accountId?: string;
  siteUrl?: string;
  cloudId?: string;
  environmentType?: string;
  moduleKey?: string;
  extension?: { issue?: { id?: string | number; key?: string }; request?: { key?: string } };
}

const newId = (p: string) => `${p}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
const ISO = /^\d{4}-\d{2}-\d{2}$/;

async function editableIssue(ctx: Ctx): Promise<{ id: string; key: string; projectId: string | null }> {
  const issue = await issueFromContext(ctx);
  if (!(await userCanEdit(issue.id))) throw new Error('You can see this case but not change it. Ask someone who can edit it.');
  return issue;
}

async function issueFromContext(ctx: Ctx, payloadIssueId?: unknown): Promise<{ id: string; key: string; projectId: string | null }> {
  const ref = String(payloadIssueId ?? ctx.extension?.issue?.id ?? ctx.extension?.issue?.key ?? '');
  if (!ref) throw new Error('No work item in context.');
  const issue = await userCanSee(ref);
  return { id: issue.id, key: issue.key, projectId: issue.fields?.project?.id ?? null };
}

/** Everything known about a person's earlier involvement: the case record is added by the engine; Jira here. */
async function involvementOf(issueKey: string, accountId: string, playMode: boolean, ctx: Ctx, employeeAccountId: string | null, cutoff: string | null = null) {
  // for the appeal manager, activity from the start of the appeal on is the appeal itself, not earlier involvement
  const jira = beforeCutoff(await jiraInvolvement(issueKey, accountId, { playMode, ...(ctx.siteUrl ? { siteUrl: ctx.siteUrl } : {}) }), cutoff);
  void employeeAccountId;
  const sources: EvidenceSource[] = ['case', 'jira'];
  // what goes back to the browser: no comment text (the app read it, the viewer may not be allowed to), and a linked
  // work item the viewer can't see is not named
  const visible = new Map<string, boolean>();
  const canSee = async (key: string) => {
    if (key === issueKey) return true;
    if (!visible.has(key)) visible.set(key, await userCanSee(key).then(() => true).catch(() => false));
    return visible.get(key) as boolean;
  };
  const safe: Involvement[] = [];
  for (const x of jira as Involvement[]) {
    const { ref: _ref, ...rest } = x;
    void _ref;
    const key = /\b[A-Z][A-Z0-9]+-\d+\b/.exec(rest.what)?.[0];
    if (key && !(await canSee(key))) {
      const { url: _url, ...noUrl } = rest;
      void _url;
      safe.push({ ...noUrl, what: rest.what.replace(key, 'a linked work item') });
    } else safe.push(rest);
  }
  return { evidence: safe, sources };
}

async function caseView(issueId: string, ctx: Ctx) {
  const stored = await loadCase(issueId);
  if (!stored) return { stored: null };
  const asOf = londonToday();
  const officer = stored.facts.parties.find((p) => p.role === 'appeal_officer');
  const inv = officer?.accountId
    ? await involvementOf(stored.meta.issueKey, officer.accountId, Boolean(stored.meta.playAccount), ctx, await reporterOf(stored.meta.issueKey), appealCutoff(stored.facts))
    : null;
  const evidence = inv?.evidence ?? [];
  const evaluation = evaluate(stored.facts, asOf, { appealOfficerEvidence: evidence });
  const appealCheck = officer
    ? independence(stored.facts, { partyId: officer.id, ...(officer.accountId ? { accountId: officer.accountId } : {}), label: officer.label }, 'appeal_officer', evidence, inv?.sources ?? ['case', 'jira'])
    : null;
  return { stored, evaluation, appealCheck, asOf, channel: channelFor(issueId), viewer: ctx.accountId ?? null };
}

async function reporterOf(issueKey: string): Promise<string | null> {
  const issue = await appGetIssue(issueKey).catch(() => null);
  return issue?.fields.reporter?.accountId ?? null;
}

define('getCase', async ({ payload, context }) => {
  const ctx = context as Ctx;
  const issue = await issueFromContext(ctx, (payload as { issueId?: string }).issueId);
  return { issue, ...(await caseView(issue.id, ctx)) };
});

define('startCase', async ({ payload, context }) => {
  const ctx = context as Ctx;
  const p = payload as { caseType: CaseType; nation: Nation; ruleSetId: RuleSetId };
  if (!validCaseType(p.caseType)) throw new Error('A case is disciplinary or a grievance.');
  if (!validNation(p.nation)) throw new Error('Choose England and Wales, Scotland or Northern Ireland.');
  if (!allRuleSets().some((r) => r.ruleSetId === p.ruleSetId)) throw new Error('Unknown rule set.');
  const issue = await editableIssue(ctx);
  if (await loadCase(issue.id)) return { issue, ...(await caseView(issue.id, ctx)) };
  await createCase({ issueId: issue.id, issueKey: issue.key, caseType: p.caseType, nation: p.nation, ruleSetId: p.ruleSetId, openedOn: londonToday() }, ctx.accountId ?? 'unknown');
  // Tracking a case puts Fair Hearing's check on that space's case workflow, so Jira enforces it there too. Changing a
  // project's workflow is a project administrator's call, so only they trigger it; anyone else's case is still tracked and checked.
  const guard = issue.projectId && (await userAdministersProject(issue.projectId)) ? await guardSpaceOf(issue.id).catch(() => null) : null;
  await refreshAfterWrite(issue.id, 'opened');
  return { issue, guard, ...(await caseView(issue.id, ctx)) };
});

define('updateCase', async ({ payload, context }) => {
  const ctx = context as Ctx;
  const p = payload as { nation?: Nation; ruleSetId?: RuleSetId; caseType?: CaseType; grossMisconduct?: boolean; redundancy?: boolean };
  const issue = await editableIssue(ctx);
  if (p.caseType !== undefined && !validCaseType(p.caseType)) throw new Error('A case is disciplinary or a grievance.');
  if (p.nation !== undefined && !validNation(p.nation)) throw new Error('Choose England and Wales, Scotland or Northern Ireland.');
  if (p.ruleSetId !== undefined && !allRuleSets().some((r) => r.ruleSetId === p.ruleSetId)) throw new Error('Unknown rule set.');
  const flags = p.grossMisconduct !== undefined || p.redundancy !== undefined ? { grossMisconduct: Boolean(p.grossMisconduct), redundancy: Boolean(p.redundancy) } : undefined;
  const current = await loadCase(issue.id);
  if (current && settingsNeedAdmin({
    ...(p.redundancy !== undefined ? { redundancy: Boolean(p.redundancy) } : {}), ...(p.ruleSetId ? { ruleSetId: p.ruleSetId } : {}),
    ...(p.caseType ? { caseType: p.caseType } : {}), ...(p.grossMisconduct !== undefined ? { grossMisconduct: Boolean(p.grossMisconduct) } : {}),
  }, { redundancy: Boolean(current.facts.redundancy), ruleSetId: current.facts.ruleSetId, caseType: current.facts.caseType, grossMisconduct: Boolean(current.facts.grossMisconduct) })
    && !(issue.projectId && (await userAdministersProject(issue.projectId))))
    throw new Error('Switching off checks or changing the rules is an exception: only an administrator of this project can do it.');
  await updateCaseSettings(issue.id, { ...(p.nation ? { nation: p.nation } : {}), ...(p.ruleSetId ? { ruleSetId: p.ruleSetId } : {}), ...(p.caseType ? { caseType: p.caseType } : {}), ...(flags ? { flags } : {}) }, ctx.accountId ?? 'unknown');
  await refreshAfterWrite(issue.id, 'settings');
  return { issue, ...(await caseView(issue.id, ctx)) };
});

const recordableKinds: EventKind[] = [
  'concern_raised', 'investigation', 'notice_sent', 'hearing_proposed', 'hearing_held', 'employee_absent', 'companion_postponement_refused',
  'decision_sent', 'appeal_offered', 'appeal_lodged', 'appeal_heard', 'appeal_outcome_sent', 'grievance_raised', 'grievance_meeting', 'grievance_outcome_sent',
];

define('recordEvent', async ({ payload, context }) => {
  const ctx = context as Ctx;
  const p = payload as { event: Partial<ProcEvent> & { byAccountId?: string } };
  const issue = await editableIssue(ctx);
  const e = p.event;
  // who took the step becomes a party of the case, so the appeal-manager check can see it later
  const byRole = ({ investigation: 'investigator', hearing_held: 'hearing_officer', decision_sent: 'decision_maker', grievance_meeting: 'grievance_handler' } as Partial<Record<EventKind, Role>>)[e.kind as EventKind];
  const byAccount = e.byAccountId === 'me' ? ctx.accountId : e.byAccountId;
  let byParty: string | undefined;
  if (byRole && byAccount && /^[\w:-]{6,128}$/.test(byAccount)) {
    const stored = await loadCase(issue.id);
    const existing = stored?.facts.parties.find((x) => x.role === byRole && x.accountId === byAccount);
    byParty = existing?.id ?? newId('party');
    if (!existing) {
      const user = await appUser(byAccount).catch(() => null);
      await setParty(issue.id, { id: byParty, role: byRole, label: (user?.displayName ?? 'A colleague').slice(0, 120), accountId: byAccount }, ctx.accountId ?? 'unknown');
    }
  }
  if (!e.kind || !recordableKinds.includes(e.kind)) throw new Error('Unknown step.');
  if (!e.on || !ISO.test(e.on)) throw new Error('A date is needed.');
  const event: ProcEvent = {
    id: newId('ev'),
    kind: e.kind,
    on: e.on,
    source: 'rail',
    ...(byParty ? { by: byParty } : e.by ? { by: e.by } : {}),
    ...(e.meetingOn && ISO.test(e.meetingOn) ? { meetingOn: e.meetingOn } : {}),
    ...(e.meetingTime ? { meetingTime: String(e.meetingTime).slice(0, 20) } : {}),
    ...(e.meetingPlace ? { meetingPlace: String(e.meetingPlace).slice(0, 120) } : {}),
    ...(e.notice ? { notice: e.notice } : {}),
    ...(e.decision ? { decision: e.decision } : {}),
    ...(e.outcome ? { outcome: e.outcome } : {}),
    ...(e.note ? { note: String(e.note).slice(0, 500) } : {}),
    ...(e.happened === false ? { happened: false } : {}),
    ...(e.supersedes ? { supersedes: e.supersedes } : {}),
  };
  await addEvent(issue.id, event, ctx.accountId ?? 'unknown');
  await refreshAfterWrite(issue.id, 'recorded');
  return { issue, ...(await caseView(issue.id, ctx)) };
});

define('setParty', async ({ payload, context }) => {
  const ctx = context as Ctx;
  const p = payload as { role: Role; accountId?: string; label: string };
  const issue = await editableIssue(ctx);
  const stored = await loadCase(issue.id);
  if (!stored) throw new Error('Not a Fair Hearing case.');
  const existing = stored.facts.parties.find((x) => x.role === p.role && p.role !== 'witness');
  // a chosen person is named from Jira, never from what the browser sent ("You" would then read as the reader)
  const named = p.accountId ? (await appUser(p.accountId).catch(() => null))?.displayName : undefined;
  const label = (named ?? (p.label === 'You' ? 'A colleague' : p.label)).slice(0, 120);
  await setParty(issue.id, { id: existing?.id ?? newId('party'), role: p.role, label, ...(p.accountId ? { accountId: p.accountId } : {}) }, ctx.accountId ?? 'unknown');
  await refreshAfterWrite(issue.id, 'party');
  return { issue, ...(await caseView(issue.id, ctx)) };
});

define('checkPerson', async ({ payload, context }) => {
  const ctx = context as Ctx;
  const p = payload as { accountId: string; label: string; role?: Role };
  const issue = await issueFromContext(ctx);
  const stored = await loadCase(issue.id);
  if (!stored) throw new Error('Not a Fair Hearing case.');
  const role = p.role ?? 'appeal_officer';
  const inv = await involvementOf(issue.key, p.accountId, Boolean(stored.meta.playAccount), ctx, await reporterOf(issue.key), role === 'appeal_officer' ? appealCutoff(stored.facts) : null);
  const result = independence(stored.facts, { accountId: p.accountId, label: p.label }, p.role ?? 'appeal_officer', inv.evidence, inv.sources);
  await appendAudit(issue.id, 'independence_checked', { candidate: p.accountId, role: p.role ?? 'appeal_officer', verdict: result.verdict, reasons: result.reasons.map((r) => r.what) });
  return result;
});

define('addOverride', async ({ payload, context }) => {
  const ctx = context as Ctx;
  const p = payload as { ruleId: string; reason: string };
  if ((p.reason ?? '').trim().length < 40) throw new Error('Give a reason of at least 40 characters.');
  const issue = await issueFromContext(ctx);
  if (!issue.projectId || !(await userAdministersProject(issue.projectId)))
    throw new Error('Only an administrator of this project can record an exception. Ask them to open this case.');
  // record what is being excused, so a later breach of the same rule (another appeal manager, say) is not silenced
  const now = await caseView(issue.id, ctx);
  const breach = now.evaluation?.breaches.find((b) => b.ruleId === p.ruleId && b.verdict === 'breached');
  if (!breach || !now.stored) throw new Error('That rule is not breached on this case, so there is nothing to keep as an exception.');
  await addOverride(issue.id, { id: newId('ov'), ruleId: p.ruleId, excused: excusedKey(now.stored.facts, breach), reason: p.reason.trim().slice(0, 1000), actor: ctx.accountId ?? 'unknown', at: londonToday() });
  await refreshAfterWrite(issue.id, 'override');
  return { issue, ...(await caseView(issue.id, ctx)) };
});

define('searchUsers', async ({ payload }) => {
  const q = String((payload as { query?: string }).query ?? '').slice(0, 60);
  const res = await api.asUser().requestJira(route`/rest/api/3/user/search?query=${q}&maxResults=8`);
  const users = (await res.json()) as { accountId: string; displayName: string; accountType: string; avatarUrls?: Record<string, string> }[];
  return users.filter((u) => u.accountType === 'atlassian').map((u) => ({ accountId: u.accountId, displayName: u.displayName, avatar: u.avatarUrls?.['24x24'] ?? null }));
});

define('auditExport', async ({ payload, context }) => {
  const ctx = context as Ctx;
  const key = (payload as { issueKey?: string } | undefined)?.issueKey;
  // From a case's panel: that case. From settings: the case chosen (checked against what this person can see), or every case.
  const issue = ctx.extension?.issue ? await issueFromContext(ctx) : key ? await issueFromContext(ctx, key) : null;
  if (!issue && !(await userIsJiraAdmin())) throw new Error('Only a Jira administrator can download the record for every case.');
  return { entries: await readAudit(issue?.id), exportedAt: new Date().toISOString() };
});

define('compareRuleSets', async () => {
  const cases = await listCaseIssueIds();
  const today = londonToday();
  const out: { issueKey: string; from: string; to: string }[] = [];
  for (const c of cases.slice(0, 200)) {
    const stored = await loadCase(c.issue_id);
    if (!stored || stored.facts.ruleSetId !== 'UK-ACAS-DG-2015') continue;
    const a = evaluate(stored.facts, today);
    const b = evaluate({ ...stored.facts, ruleSetId: 'UK-ACAS-DG-2026-DRAFT' }, today);
    if (a.status !== b.status || a.breaches.length !== b.breaches.length) out.push({ issueKey: c.issue_key, from: a.statusLabel, to: b.statusLabel });
  }
  return out;
});

define('openAsCase', async ({ payload, context }) => openAsCase(payload as { replayId: string }, context as Ctx));
define('portalLink', async ({ context }) => {
  const ctx = context as Ctx;
  const issue = await issueFromContext(ctx);
  const req = await api.asUser().requestJira(route`/rest/servicedeskapi/request/${issue.key}`);
  if (!req.ok) return { url: null };
  const body = (await req.json()) as { serviceDeskId?: string };
  return { url: body.serviceDeskId ? `/servicedesk/customer/portal/${body.serviceDeskId}/${issue.key}` : null };
});

define('listCases', async () => ({ cases: await listCases() }));
define('getDefaults', async () => getDefaults());
define('setDefaults', async ({ payload, context }) => setDefaults(payload as unknown as Defaults, (context as Ctx).accountId ?? 'unknown'));
define('setupStatus', async ({ context }) => setupStatus(context as Ctx));

// ---- Customer portal: the employee's side ----

async function portalCase(ctx: Ctx) {
  const key = ctx.extension?.request?.key;
  if (!key) throw new Error('No request in context.');
  const res = await api.asUser().requestJira(route`/rest/servicedeskapi/request/${key}`);
  if (!res.ok) throw new Error('You can’t see this request.');
  const request = (await res.json()) as { issueId: string; issueKey: string; reporter?: { accountId?: string } };
  const stored = await loadCase(String(request.issueId));
  return { request, stored };
}

/** Only the employee acts on the portal: the request's reporter, or the case's named subject. Others may only look. */
function requireEmployee(ctx: Ctx, request: { reporter?: { accountId?: string } }, stored: Awaited<ReturnType<typeof loadCase>>) {
  const me = ctx.accountId;
  const subject = stored?.facts.parties.find((p) => p.role === 'subject')?.accountId;
  if (!me || (me !== request.reporter?.accountId && me !== subject)) {
    throw new Error('Only the employee this case is about can do this here.');
  }
}

define('portalView', async ({ context }) => {
  const { request, stored } = await portalCase(context as Ctx);
  if (!stored) return { active: false };
  return { active: true, requestKey: request.issueKey, view: portalView(stored.facts, londonToday()) };
});

define('portalAcknowledge', async ({ payload, context }) => {
  const ctx = context as Ctx;
  const { request, stored } = await portalCase(ctx);
  requireEmployee(ctx, request, stored);
  if (!stored) throw new Error('Not a Fair Hearing case.');
  const station = (payload as { station: ProcEvent['station'] }).station;
  await addEvent(String(request.issueId), { id: newId('ack'), kind: 'acknowledged', on: londonToday(), source: 'portal', ...(station ? { station } : {}) }, ctx.accountId ?? 'customer');
  await syncVerdict(String(request.issueId), null, 'acknowledged');
  const fresh = await loadCase(String(request.issueId));
  return { active: true, requestKey: request.issueKey, view: portalView(fresh!.facts, londonToday()) };
});

define('portalCompanion', async ({ payload, context }) => {
  const ctx = context as Ctx;
  const { request, stored } = await portalCase(ctx);
  requireEmployee(ctx, request, stored);
  if (!stored) throw new Error('Not a Fair Hearing case.');
  const alternativeOn = String((payload as { alternativeOn?: string }).alternativeOn ?? '');
  if (!ISO.test(alternativeOn)) throw new Error('Choose a date.');
  const view = portalView(stored.facts, londonToday());
  if (!view.meeting) throw new Error('There is no meeting date to move.');
  const window = s10Window(view.meeting.on, stored.facts.nation);
  const inside = alternativeOn <= window.lastDay && alternativeOn > view.meeting.on;
  const issueId = String(request.issueId);
  await addEvent(issueId, { id: newId('ev'), kind: 'companion_postponement_requested', on: londonToday(), meetingOn: view.meeting.on, alternativeOn, source: 'portal' }, ctx.accountId ?? 'customer');
  const verdictLine = inside
    ? `That is inside the five working days ending ${formatDay(window.lastDay)}, so the meeting must move (Employment Relations Act 1999 s.10(4)–(5)).`
    : `That is after ${formatDay(window.lastDay)}, the end of the five working days. The employer may agree but doesn't have to.`;
  await addComment(issueId, `Fair Hearing: the employee says their companion can't make ${formatDay(view.meeting.on)} and proposes ${formatDay(alternativeOn)}.\n\n${verdictLine}`, true);
  await syncVerdict(issueId, null, 'companion');
  const fresh = await loadCase(issueId);
  return { inside, windowEnds: window.lastDay, message: verdictLine, view: portalView(fresh!.facts, londonToday()) };
});

define('portalAsk', async ({ payload, context }) => {
  const { request, stored } = await portalCase(context as Ctx);
  requireEmployee(context as Ctx, request, stored);
  const text = String((payload as { text?: string }).text ?? '').trim().slice(0, 2000);
  if (!text) throw new Error('Write your question first.');
  const res = await api.asUser().requestJira(route`/rest/servicedeskapi/request/${request.issueKey}/comment`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ body: text, public: true }),
  });
  if (!res.ok) throw new Error('Your question could not be sent.');
  return { sent: true };
});

export const ui = resolver.getDefinitions();
