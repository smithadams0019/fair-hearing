// Rovo actions, MCP tools and the Automation action. Each one is a thin call into the same engine the
// validator uses, so a person, Rovo, Claude over MCP and an Automation rule all get identical answers.

import api, { route } from '@forge/api';
import { evaluateTransition, citeShort } from '../engine/evaluate';
import { formatDay, nationLabel, s10Window } from '../engine/calendar/workingDays';
import { independence } from '../engine/independence';
import { findRule, getRuleSet } from '../engine/ruleSets';
import type { EventKind, Nation, TransitionTarget } from '../engine/types';
import { addEvent, loadCase } from './caseStore';
import { appealCutoff, appealOfficerEvidence, beforeCutoff, jiraInvolvement } from './involvement';
import { appGetIssue, JiraError, londonToday, userCanEdit, userCanSee } from './jira';
import { syncVerdict } from './verdictSync';

type ActionPayload = Record<string, unknown> & { context?: { accountId?: string }; inputs?: Record<string, unknown> };

const targets: TransitionTarget[] = ['outcome', 'dismissal', 'appeal_decided', 'grievance_outcome', 'close'];
const nations: Nation[] = ['england-and-wales', 'scotland', 'northern-ireland'];
const recordable: EventKind[] = ['notice_sent', 'hearing_held', 'decision_sent', 'appeal_offered', 'appeal_lodged', 'appeal_heard', 'appeal_outcome_sent', 'investigation', 'grievance_meeting', 'grievance_outcome_sent'];

/** Rovo and MCP pass inputs at the top level; Automation may nest them under `inputs`. */
const str = (p: ActionPayload, k: string): string => String(p[k] ?? p.inputs?.[k] ?? '').trim();

async function caseFor(issueKey: string) {
  // A person (Rovo, MCP) is checked against Jira's permissions; an Automation rule runs with the rule actor's rights.
  const issue = await userCanSee(issueKey).catch(async (err) => {
    if (err instanceof JiraError && err.status !== 401) throw err;
    return appGetIssue(issueKey);
  });
  const stored = await loadCase(issue.id);
  if (!stored) throw new Error(`${issueKey} isn't a Fair Hearing case yet. Open its Procedure panel and choose a case type.`);
  return { issue, stored };
}

function fail(err: unknown): string {
  return `Fair Hearing couldn't answer: ${err instanceof Error ? err.message : String(err)}`;
}

export async function checkStep(payload: ActionPayload): Promise<string> {
  try {
    const step = str(payload, 'step') as TransitionTarget;
    if (!targets.includes(step)) return `Step must be one of ${targets.join(', ')}.`;
    const { stored } = await caseFor(str(payload, 'issueKey'));
    // the same Jira evidence the validator uses, so Rovo, MCP and Automation never disagree with Jira
    const evidence = step === 'appeal_decided' || step === 'close' ? await appealOfficerEvidence(stored) : [];
    const r = evaluateTransition(stored.facts, step, londonToday(), { appealOfficerEvidence: evidence });
    if (r.allow) return `ALLOW: ${str(payload, 'issueKey')} may move to ${step}. ${r.evaluation.nextAction ?? ''}`.trim();
    return `REFUSE (${r.ruleIds.join(', ')}): ${r.message}`;
  } catch (err) {
    return fail(err);
  }
}

export async function nextStep(payload: ActionPayload): Promise<string> {
  try {
    const { stored } = await caseFor(str(payload, 'issueKey'));
    const e = evaluateTransition(stored.facts, 'close', londonToday(), { appealOfficerEvidence: await appealOfficerEvidence(stored) }).evaluation;
    const when = e.nextDate ? ` Date to keep for that step: ${formatDay(e.nextDate)}.` : '';
    // the steps already on record, each with its own date, so an answer never has to guess when something happened
    const done = e.stations.filter((x) => x.state === 'done' && x.on).map((x) => `${x.label} ${formatDay(x.on as string)}`);
    const record = done.length ? ` Steps on record: ${done.join('; ')}.` : ' No steps are on record yet.';
    return `${e.statusLabel}. ${e.nextAction ?? 'No step is due.'}${when}${record} Rule set: ${getRuleSet(stored.facts.ruleSetId).instrument}.`;
  } catch (err) {
    return fail(err);
  }
}

export async function checkIndependence(payload: ActionPayload): Promise<string> {
  try {
    const issueKey = str(payload, 'issueKey');
    const person = str(payload, 'person');
    const { stored } = await caseFor(issueKey);
    const party = stored.facts.parties.find((p) => p.accountId === person || p.label.toLowerCase() === person.toLowerCase());
    // an account id (either form, no spaces), or a name Jira can match to exactly one person
    let accountId = party?.accountId ?? (/^[\w:-]{10,128}$/.test(person) ? person : undefined);
    if (!accountId) {
      const found = await api.asUser().requestJira(route`/rest/api/3/user/search?query=${person}&maxResults=2`).then((r) => (r.ok ? r.json() : [])).catch(() => []) as { accountId: string; accountType?: string }[];
      const people = found.filter((u) => u.accountType !== 'app');
      if (people.length === 1) accountId = people[0]!.accountId;
    }
    if (!accountId && !party) return `NOT CHECKED: Fair Hearing couldn't tell who "${person}" is, so Jira wasn't searched. Give their Atlassian account or choose them on the case's panel.`;
    const evidence = accountId ? beforeCutoff(await jiraInvolvement(issueKey, accountId, { playMode: Boolean(stored.meta.playAccount) }), appealCutoff(stored.facts)) : [];
    const r = independence(stored.facts, { ...(party ? { partyId: party.id } : {}), ...(accountId ? { accountId } : {}), label: party?.label ?? person }, 'appeal_officer', evidence, ['case', 'jira']);
    const rule = getRuleSet(stored.facts.ruleSetId).rules.find((x) => x.id.endsWith('-appeal-independent'));
    const para = rule ? citeShort(rule) : '¶27';
    if (r.verdict === 'independent') return `INDEPENDENT: no earlier involvement found for ${party?.label ?? person} in the case record or Jira (${para}).`;
    const lines = r.reasons.map((x) => `- ${x.what}${x.on ? ` (${formatDay(x.on)})` : ''}`);
    return `NOT INDEPENDENT (${para}): ${party?.label ?? person}\n${lines.join('\n')}`;
  } catch (err) {
    return fail(err);
  }
}

export function explain(payload: ActionPayload): string {
  const rule = findRule(str(payload, 'ruleId'));
  if (!rule) return 'No such rule.';
  return `${rule.citation.instrument}, ${rule.citation.para.startsWith('s.') ? rule.citation.para : `paragraph ${rule.citation.para}`}: "${rule.citation.quote}" Source: ${rule.citation.url}. What to do: ${rule.next}`;
}

export function companionWindow(payload: ActionPayload): string {
  const proposed = str(payload, 'proposedDate');
  const nation = (str(payload, 'nation') || 'england-and-wales') as Nation;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(proposed)) return 'proposedDate must be YYYY-MM-DD.';
  if (!nations.includes(nation)) return `nation must be one of ${nations.join(', ')}.`;
  const w = s10Window(proposed, nation);
  const skipped = w.skipped.length ? ` Not counted: ${w.skipped.map((s) => `${formatDay(s.date, false)} (${s.why})`).join(', ')}.` : '';
  return `Meeting proposed for ${formatDay(proposed)} (${nationLabel[nation]}). The five working days begin ${formatDay(w.firstWorkingDay)} and end ${formatDay(w.lastDay)}. If the companion can't attend and the employee proposes a reasonable time on or before ${formatDay(w.lastDay)}, the employer must postpone to it (Employment Relations Act 1999 s.10(4)–(5)).${skipped}`;
}

export async function recordEvent(payload: ActionPayload): Promise<string> {
  try {
    const kind = str(payload, 'kind') as EventKind;
    const date = str(payload, 'date');
    if (!recordable.includes(kind)) return `kind must be one of ${recordable.join(', ')}.`;
    // a letter's contents decide the checks (right of appeal, reasons, right to be accompanied); a date alone would
    // replace a fuller record, so these are recorded on the panel, whose form asks what the letter said
    if (kind === 'decision_sent' || kind === 'notice_sent' || kind === 'grievance_outcome_sent') {
      return `Not recorded: record this letter on the case's Procedure panel, which asks what it said (reasons, right of appeal, right to be accompanied). The checks depend on that.`;
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return 'date must be YYYY-MM-DD.';
    const { issue, stored } = await caseFor(str(payload, 'issueKey'));
    // recording changes the case: the person asking must be able to edit it, not only see it
    if (!(await userCanEdit(String(issue.id)))) return `Not recorded: you can see ${stored.meta.issueKey} but not change it. Ask someone who can edit it.`;
    const actor = payload.context?.accountId ?? 'rovo';
    await addEvent(issue.id, { id: `ev-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`, kind, on: date, source: 'rovo', recordedBy: actor }, actor);
    // the step is saved; a failed verdict refresh must not make Rovo record it again
    const e = await syncVerdict(issue.id, null, 'rovo').catch(() => null);
    return `Recorded ${kind} on ${formatDay(date)} for ${stored.meta.issueKey}. Status now: ${e?.statusLabel ?? 'unknown'}.`;
  } catch (err) {
    return fail(err);
  }
}
