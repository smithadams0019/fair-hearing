// Jira-side evidence that a person was involved in a case: comments, edits, reporter and assignee history,
// on the case and on the work items linked to it.

import { route } from '@forge/api';
import type { Involvement } from '../engine/independence';
import type { CaseFacts, IsoDate } from '../engine/types';
import { asApp } from './jira';

interface Comment {
  id: string;
  author?: { accountId: string };
  created: string;
  body?: unknown;
}
interface ChangelogEntry {
  author?: { accountId: string };
  created: string;
  items: { field: string; from?: string | null; to?: string | null }[];
}

const MONTHS: Record<string, string> = { jan: '01', feb: '02', mar: '03', apr: '04', may: '05', jun: '06', jul: '07', aug: '08', sep: '09', oct: '10', nov: '11', dec: '12' };

export function plainText(adf: unknown): string {
  const out: string[] = [];
  const walk = (n: unknown) => {
    if (!n || typeof n !== 'object') return;
    const node = n as { text?: string; content?: unknown[] };
    if (typeof node.text === 'string') out.push(node.text);
    node.content?.forEach(walk);
  };
  walk(adf);
  return out.join(' ').replace(/\s+/g, ' ').trim();
}

/** "Investigation note, Thu 3 Dec 2026: …" → { label, date }. Comments created by a replay carry the date they record. */
export function noteHeading(text: string): { label: string; on: string } | null {
  const m = /^([A-Z][a-z]+(?: [a-z]+)? note), (?:[A-Z][a-z]{2} )?(\d{1,2}) ([A-Z][a-z]{2}) (\d{4})/.exec(text);
  if (!m) return null;
  const mon = MONTHS[m[3]!.toLowerCase()];
  if (!mon) return null;
  return { label: m[1]!.toLowerCase(), on: `${m[4]}-${mon}-${m[2]!.padStart(2, '0')}` };
}

/**
 * The day the appeal stage began: the appeal being lodged, or failing that the decision it is against. Jira activity by the
 * appeal manager from that day on is the appeal itself (being assigned it, writing its notes), not earlier involvement.
 */
export function appealCutoff(facts: CaseFacts): IsoDate | null {
  const happened = (k: string) => facts.events.filter((e) => e.kind === k && e.happened !== false && e.on).map((e) => e.on as string).sort();
  return happened('appeal_lodged')[0] ?? happened('decision_sent').slice(-1)[0] ?? null;
}

/** Only involvement dated before the cut-off counts; undated involvement (such as raising the request) always does. */
export function beforeCutoff(found: Involvement[], cutoff: IsoDate | null): Involvement[] {
  return cutoff ? found.filter((x) => !x.on || x.on < cutoff) : found;
}

/** Jira evidence about the case's appeal manager, as every check uses it: the validator, Rovo, MCP, Automation, JQL and the panel. */
export async function appealOfficerEvidence(
  stored: { facts: CaseFacts; meta: { issueKey: string; playAccount?: string | null } },
  siteUrl?: string,
): Promise<Involvement[]> {
  const officer = stored.facts.parties.find((p) => p.role === 'appeal_officer');
  if (!officer?.accountId) return [];
  const found = await jiraInvolvement(stored.meta.issueKey, officer.accountId, { playMode: Boolean(stored.meta.playAccount), ...(siteUrl ? { siteUrl } : {}) });
  return beforeCutoff(found, appealCutoff(stored.facts));
}

export async function jiraInvolvement(issueKey: string, accountId: string, opts: { playMode: boolean; siteUrl?: string }): Promise<Involvement[]> {
  const out: Involvement[] = [];
  const keys = [issueKey];
  const issue = await asApp<{ fields: { reporter?: { accountId: string }; issuelinks?: { outwardIssue?: { key: string }; inwardIssue?: { key: string } }[]; subtasks?: { key: string }[] } }>(
    route`/rest/api/3/issue/${issueKey}?fields=reporter,issuelinks,subtasks`,
  );
  for (const l of issue.fields.issuelinks ?? []) {
    const k = l.outwardIssue?.key ?? l.inwardIssue?.key;
    if (k) keys.push(k);
  }
  for (const s of issue.fields.subtasks ?? []) keys.push(s.key);

  if (issue.fields.reporter?.accountId === accountId) {
    out.push({
      source: 'jira',
      what: opts.playMode ? 'raised this request (you are also playing the employee)' : 'raised this request',
      on: null,
      weight: opts.playMode ? 'caution' : 'fail',
    });
  }

  for (const key of keys) {
    const link = opts.siteUrl ? `${opts.siteUrl}/browse/${key}` : undefined;
    // only the case itself is critical: a linked work item the app can't read (secured, deleted, busy) is skipped
    let comments: { comments: Comment[] };
    try {
      comments = await asApp<{ comments: Comment[] }>(route`/rest/api/3/issue/${key}/comment?maxResults=100`);
    } catch (err) {
      if (key === issueKey) throw err;
      console.warn('involvement: skipped linked work item', key, String(err));
      continue;
    }
    for (const c of comments.comments) {
      if (c.author?.accountId !== accountId) continue;
      const text = plainText(c.body);
      const heading = noteHeading(text);
      out.push({
        source: 'jira',
        what: heading ? `wrote the comment recording the ${heading.label.replace(' note', '')}` : `commented on ${key === issueKey ? 'this case' : key}`,
        on: heading?.on ?? c.created.slice(0, 10),
        ref: text.slice(0, 160),
        ...(link ? { url: `${link}?focusedCommentId=${c.id}` } : {}),
        weight: 'fail',
      });
    }
    const log = await asApp<{ values: ChangelogEntry[] }>(route`/rest/api/3/issue/${key}/changelog?maxResults=100`).catch((err) => {
      if (key === issueKey) throw err;
      return { values: [] as ChangelogEntry[] };
    });
    const edits = log.values.filter((v) => v.author?.accountId === accountId);
    const assigned = log.values.find((v) => v.items.some((i) => i.field === 'assignee' && i.to === accountId));
    if (assigned) out.push({ source: 'jira', what: `was assigned ${key === issueKey ? 'this case' : key}`, on: assigned.created.slice(0, 10), weight: 'fail', ...(link ? { url: link } : {}) });
    if (edits.length && !opts.playMode) {
      out.push({ source: 'jira', what: `edited ${key === issueKey ? 'this case' : key} ${edits.length} time${edits.length > 1 ? 's' : ''}`, on: edits[0]!.created.slice(0, 10), weight: 'fail', ...(link ? { url: link } : {}) });
    }
  }
  return out;
}
