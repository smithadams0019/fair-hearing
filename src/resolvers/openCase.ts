// "Open as a case": turns a replayed judgment into a live JSM HR case on this site, so the rail, the portal
// and Jira's own refusal can be tried on it. Creates its own HR service space with the guard attached,
// moves the real dates onto today's calendar, and lets one person play every role.

import { route } from '@forge/api';
import type { CasebookEntry } from '../casebook/casebookTypes';
import { casebook } from '../casebook/index';
import { formatDay } from '../engine/calendar/workingDays';
import { shiftCase } from '../engine/dateShift';
import { findRule } from '../engine/ruleSets';
import { targetForStatus } from './validator';
import type { CaseFacts, ProcEvent } from '../engine/types';
import { addEvent, createCase, setParty } from './caseStore';
import { addComment, asApp, asUser, JiraError, londonToday } from './jira';
import { syncVerdict } from './verdictSync';

const PROJECT_KEY = 'FAIRH';
const PROJECT_NAME = 'Fair Hearing: HR cases';
const HR_TEMPLATE = 'com.atlassian.servicedesk:simplified-hr-service-desk';
const GUARD_NAME = 'Fair Hearing procedure guard';

interface Ctx {
  accountId?: string;
  siteUrl?: string;
}

export interface Project {
  id: string;
  key: string;
  issueTypes?: { id: string; name: string }[];
}

async function findProject(): Promise<Project | null> {
  try {
    return await asApp<Project>(route`/rest/api/3/project/${PROJECT_KEY}?expand=issueTypes`);
  } catch (err) {
    if (err instanceof JiraError && err.status === 404) return null;
    throw err;
  }
}

export async function ensureProject(leadAccountId: string): Promise<{ project: Project; created: boolean }> {
  const existing = await findProject();
  if (existing) return { project: existing, created: false };
  await asApp(route`/rest/api/3/project`, {
    method: 'POST',
    body: JSON.stringify({ key: PROJECT_KEY, name: PROJECT_NAME, projectTypeKey: 'service_desk', projectTemplateKey: HR_TEMPLATE, leadAccountId, assigneeType: 'UNASSIGNED' }),
  });
  const project = await findProject();
  if (!project) throw new Error('The HR space was created but could not be read back.');
  return { project, created: true };
}

interface WorkflowTransition {
  id: string;
  name: string;
  toStatusReference: string;
  validators?: { ruleKey: string; parameters?: Record<string, string> }[];
  [k: string]: unknown;
}
interface WorkflowRead {
  workflows: { id: string; name: string; version: unknown; statuses: unknown[]; transitions: WorkflowTransition[]; usages?: { projectId?: string }[] }[];
  statuses: { id: string; name: string; statusReference: string; statusCategory: string; description?: string }[];
}

export interface GuardResult {
  attached: boolean;
  transitions: string[];
  note: string | null;
}

/** Whether a workflow's usages name any project other than this one. */
export function sharedWith(usages: { projectId?: string }[] | undefined, projectId: string): boolean {
  return (usages ?? []).some((u) => u.projectId !== undefined && String(u.projectId) !== String(projectId));
}

/** Puts the guard on every transition into an outcome or a closing status of the Case workflow. */
export async function attachGuard(project: Project, issueTypeName = 'Case'): Promise<GuardResult> {
  try {
    const caseType = project.issueTypes?.find((t) => t.name === issueTypeName) ?? project.issueTypes?.find((t) => t.name === 'Case');
    const schemes = await asApp<{ values: { workflowScheme: { defaultWorkflow?: string; issueTypeMappings?: Record<string, string> } }[] }>(
      route`/rest/api/3/workflowscheme/project?projectId=${project.id}`,
    );
    const scheme = schemes.values[0]?.workflowScheme;
    const workflowName = (caseType && scheme?.issueTypeMappings?.[caseType.id]) ?? scheme?.defaultWorkflow;
    if (!workflowName) return { attached: false, transitions: [], note: 'No workflow found for the Case work type.' };
    const read = await asApp<WorkflowRead>(route`/rest/api/3/workflows?expand=workflows.usages`, {
      method: 'POST',
      body: JSON.stringify({ workflowNames: [workflowName] }),
    });
    const wf = read.workflows[0];
    if (!wf) return { attached: false, transitions: [], note: `Workflow ${workflowName} could not be read.` };
    // a workflow other projects use too is never changed: the check would then run on their work items
    if (sharedWith(wf.usages, project.id)) {
      return { attached: false, transitions: [], note: `Workflow ${workflowName} is shared with other projects, so the app left it alone. Give this HR space a workflow of its own, then start a case again.` };
    }
    const caps = await asApp<{ forgeRules?: { id: string; name: string; ruleKey: string }[] }>(route`/rest/api/3/workflows/capabilities?workflowId=${wf.id}`);
    const guard = caps.forgeRules?.find((r) => r.name === GUARD_NAME);
    if (!guard) return { attached: false, transitions: [], note: 'The guard is not offered for this workflow yet.' };
    const statusName = new Map(read.statuses.map((s) => [s.statusReference, s.name]));
    const touched: string[] = [];
    // A guard left by another environment of this app (a development install, say) names a rule this install doesn't
    // offer, and Jira then fails every move through that transition. Drop those before adding this install's guard.
    // Forge validators share one ruleKey; the extension id (with its environment) is in parameters.key.
    const offered = new Set((caps.forgeRules ?? []).map((r) => r.id));
    const stale = (v: { parameters?: Record<string, string> }) => {
      const key = v.parameters?.key ?? '';
      return /\/static\/fh-guard(-expression)?$/.test(key) && !offered.has(key);
    };
    for (const t of wf.transitions) {
      if (t.validators?.some(stale)) t.validators = t.validators.filter((v) => !stale(v));
      const target = targetForStatus(statusName.get(t.toStatusReference) ?? '');
      if (!target) continue;
      const validators = t.validators ?? [];
      if (validators.some((v) => v.parameters?.key === guard.id)) {
        touched.push(t.name);
        continue;
      }
      t.validators = [...validators, { ruleKey: guard.ruleKey, parameters: { key: guard.id } }];
      touched.push(t.name);
    }
    await asApp(route`/rest/api/3/workflows/update`, {
      method: 'POST',
      body: JSON.stringify({
        statuses: read.statuses.map(({ id, name, statusCategory, statusReference, description }) => ({ id, name, statusCategory, statusReference, description: description ?? '' })),
        workflows: [{ id: wf.id, version: wf.version, statuses: wf.statuses, transitions: wf.transitions }],
      }),
    });
    return { attached: true, transitions: [...new Set(touched)], note: null };
  } catch (err) {
    console.warn('Guard attach failed', String(err));
    return { attached: false, transitions: [], note: 'Jira did not let the app change the workflow. Add the "Fair Hearing procedure guard" validator to the Determine Outcome transition by hand.' };
  }
}

/** The events a live case starts with: everything up to the cut, then shifted so the last one is today. */
export function liveFacts(entry: CasebookEntry, today: string, playAccount: string): { facts: CaseFacts; cutLabel: string } {
  const events = [...entry.facts.events].filter((e) => e.on !== null).sort((a, b) => (a.on as string).localeCompare(b.on as string));
  // A live case shows the step the tribunal penalised as soon as it opens: it runs up to and including that day.
  // The exception is an appeal-manager failure, where the person trying the app makes the choice themselves, so the
  // case stops before the appeal is heard (the replay's liveCutAfter marks that point).
  const refusedStation = findRule(entry.expected.ruleId)?.station;
  const throughRefusal = events.reduce((last, e, i) => ((e.on as string) <= entry.expected.refuseOn ? i : last), -1);
  let cutIndex = refusedStation === 'appeal_heard' && entry.liveCutAfter ? events.findIndex((e) => e.id === entry.liveCutAfter) : throughRefusal;
  if (cutIndex < 0) cutIndex = events.length - 1;
  const kept = events.slice(0, cutIndex + 1);
  const investigator = entry.facts.parties.find((p) => p.role === 'investigator') ?? entry.facts.parties.find((p) => kept.some((e) => e.kind === 'investigation' && e.by === p.id));
  const parties = entry.facts.parties.map((p) =>
    p.id === investigator?.id ? { ...p, accountId: playAccount, label: 'Investigator' } : (({ accountId: _drop, ...rest }) => rest)(p),
  );
  const shifted = shiftCase({ ...entry.facts, parties, events: kept }, today);
  const last = kept[kept.length - 1];
  return { facts: shifted.facts, cutLabel: last ? `${last.kind.replace(/_/g, ' ')}` : 'start' };
}

async function caseRequestType(serviceDeskId: string, caseTypeId: string | undefined): Promise<string[]> {
  const res = await asApp<{ values: { id: string; name: string; issueTypeId: string }[] }>(route`/rest/servicedeskapi/servicedesk/${serviceDeskId}/requesttype?limit=100`);
  const forCase = res.values.filter((r) => !caseTypeId || r.issueTypeId === caseTypeId);
  // Types that ask only for a summary and description first, so the request can be raised without guessing other fields.
  const preferred = ['Report a workplace concern or incident', 'Performance management support', 'Confidential HR case'];
  forCase.sort((a, b) => (preferred.indexOf(a.name) + 1 || 99) - (preferred.indexOf(b.name) + 1 || 99));
  return forCase.map((r) => r.id);
}

export async function openAsCase(payload: { replayId: string }, ctx: Ctx, actAs: 'user' | 'app' = 'user') {
  const entry = casebook.find((c) => c.id === payload.replayId);
  if (!entry) throw new Error('Unknown replay.');
  const me = ctx.accountId;
  if (!me) throw new Error('Sign in to open a case.');
  const today = londonToday();
  const { project, created } = await ensureProject(me);
  const guard = await attachGuard(project);
  const desks = await asApp<{ values: { id: string; projectKey: string }[] }>(route`/rest/servicedeskapi/servicedesk?limit=100`);
  const desk = desks.values.find((d) => d.projectKey === project.key);
  if (!desk) throw new Error('The HR space has no service desk.');
  const caseType = project.issueTypes?.find((t) => t.name === 'Case');
  const { facts } = liveFacts(entry, today, me);
  const summary = `${entry.title} (replay of ${entry.caseNo})`;
  const description = `Rebuilt from the published employment tribunal judgment ${entry.caseNo} (GOV.UK, employment tribunal decisions). Dates moved to today; working-day gaps as in the judgment. People appear by role, not by name.`;
  let created_: { issueId: string; issueKey: string } | null = null;
  for (const requestTypeId of await caseRequestType(desk.id, caseType?.id)) {
    try {
      created_ = await (actAs === 'user' ? asUser : asApp)<{ issueId: string; issueKey: string }>(route`/rest/servicedeskapi/request`, {
        method: 'POST',
        body: JSON.stringify({ serviceDeskId: desk.id, requestTypeId, raiseOnBehalfOf: me, requestFieldValues: { summary, description } }),
      });
      break;
    } catch (err) {
      console.warn('Request type refused', requestTypeId, String(err));
    }
  }
  if (!created_) throw new Error('Jira Service Management would not create the request.');
  const issueId = String(created_.issueId);
  await createCase(
    { issueId, issueKey: created_.issueKey, caseType: facts.caseType, nation: facts.nation, ruleSetId: facts.ruleSetId, openedOn: today, replayOf: entry.id, playAccount: me, flags: { ...(facts.grossMisconduct ? { grossMisconduct: true } : {}) } },
    me,
  );
  for (const p of facts.parties) await setParty(issueId, p, me);
  for (const e of facts.events) await addEvent(issueId, { ...e, id: `${e.id}-${issueId}`, source: 'replay' } as ProcEvent, me);
  const investigation = facts.events.find((e) => e.kind === 'investigation');
  if (investigation?.on) {
    // Written by the person playing the investigator, so Jira itself records their involvement. The judgment's own
    // wording carries its original dates, so the note describes the step instead of quoting it.
    await addComment(
      issueId,
      `Investigation note, ${formatDay(investigation.on)}: I carried out the investigation for this case.\n\nReplayed from ${entry.caseNo}; the judgment's dates are moved onto today's calendar.`,
      true,
      actAs,
    );
  }
  await syncVerdict(issueId, null, 'opened');
  const status = await moveToBeforeOutcome(created_.issueKey);
  return { issueKey: created_.issueKey, projectKey: project.key, projectCreated: created, guard, status, siteUrl: ctx.siteUrl ?? null };
}

/**
 * Walks a new case through the unguarded statuses (Assessment, Under investigation, In review) until the next
 * transition is a guarded one, so the person trying the app reaches Jira's refusal in one click.
 */
async function moveToBeforeOutcome(issueKey: string): Promise<string | null> {
  const seen = new Set<string>();
  for (let step = 0; step < 6; step += 1) {
    const t = await asApp<{ transitions: { id: string; name: string; to: { id: string; name: string } }[] }>(route`/rest/api/3/issue/${issueKey}/transitions`);
    if (t.transitions.some((x) => targetForStatus(x.to.name) === 'outcome')) {
      const issue = await asApp<{ fields: { status: { name: string } } }>(route`/rest/api/3/issue/${issueKey}?fields=status`);
      return issue.fields.status.name;
    }
    const next = t.transitions.find((x) => !targetForStatus(x.to.name) && !seen.has(x.to.id));
    if (!next) return null;
    seen.add(next.to.id);
    await asApp(route`/rest/api/3/issue/${issueKey}/transitions`, { method: 'POST', body: JSON.stringify({ transition: { id: next.id } }) });
  }
  return null;
}

export async function setupStatus(_ctx: Ctx) {
  const project = await findProject();
  return { projectKey: project?.key ?? null, projectName: PROJECT_NAME };
}

/** Puts the guard on the workflow a tracked case actually uses, in whichever space it lives. */
export async function guardSpaceOf(issueIdOrKey: string): Promise<GuardResult> {
  const issue = await asApp<{ fields: { project: { id: string }; issuetype: { name: string } } }>(route`/rest/api/3/issue/${issueIdOrKey}?fields=project,issuetype`);
  const project = await asApp<Project & { projectTypeKey?: string }>(route`/rest/api/3/project/${issue.fields.project.id}?expand=issueTypes`);
  // HR cases live in service-desk spaces; a software or business project's workflow is never changed
  if (project.projectTypeKey && project.projectTypeKey !== 'service_desk') return { attached: false, transitions: [], note: 'Only HR service spaces get the check on their workflow.' };
  return attachGuard(project, issue.fields.issuetype.name);
}
