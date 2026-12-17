// Thin wrappers over Jira REST. asApp for the app's own bookkeeping; asUser wherever a person is asking,
// so Jira's own permissions (including work item security on HR cases) decide what they can see.

import api, { route } from '@forge/api';

export const londonToday = (): string => new Date().toLocaleDateString('en-CA', { timeZone: 'Europe/London' });

export class JiraError extends Error {
  constructor(
    readonly status: number,
    readonly body: string,
  ) {
    super(`Jira ${status}: ${body.slice(0, 300)}`);
  }
}

type Who = 'app' | 'user';

async function call<T>(who: Who, path: ReturnType<typeof route>, init?: RequestInit): Promise<T> {
  const client = who === 'app' ? api.asApp() : api.asUser();
  const res = await client.requestJira(path, {
    ...init,
    headers: { Accept: 'application/json', 'Content-Type': 'application/json', ...(init?.headers ?? {}) },
  } as never);
  const text = await res.text();
  if (!res.ok) throw new JiraError(res.status, text);
  return (text ? JSON.parse(text) : null) as T;
}

export const asApp = <T>(path: ReturnType<typeof route>, init?: RequestInit) => call<T>('app', path, init);
export const asUser = <T>(path: ReturnType<typeof route>, init?: RequestInit) => call<T>('user', path, init);

export interface IssueSummary {
  id: string;
  key: string;
  fields: {
    summary: string;
    status: { id: string; name: string };
    reporter?: { accountId: string; displayName: string } | null;
    assignee?: { accountId: string; displayName: string } | null;
    project: { id: string; key: string; name: string };
    issuetype: { name: string };
  };
}

/** Throws unless the calling user can browse the issue. */
export function userCanSee(issueIdOrKey: string): Promise<IssueSummary> {
  return asUser<IssueSummary>(route`/rest/api/3/issue/${issueIdOrKey}?fields=summary,status,reporter,assignee,project,issuetype`);
}

export function appGetIssue(issueIdOrKey: string): Promise<IssueSummary> {
  return asApp<IssueSummary>(route`/rest/api/3/issue/${issueIdOrKey}?fields=summary,status,reporter,assignee,project,issuetype`);
}

export async function setIssueProperty(issueIdOrKey: string, key: string, value: unknown): Promise<void> {
  await asApp(route`/rest/api/3/issue/${issueIdOrKey}/properties/${key}`, { method: 'PUT', body: JSON.stringify(value) });
}

export async function addComment(issueIdOrKey: string, text: string, internal: boolean, who: Who = 'app'): Promise<void> {
  const body = {
    body: { type: 'doc', version: 1, content: text.split('\n\n').map((p) => ({ type: 'paragraph', content: [{ type: 'text', text: p }] })) },
    ...(internal ? { properties: [{ key: 'sd.public.comment', value: { internal: true } }] } : {}),
  };
  await call(who, route`/rest/api/3/issue/${issueIdOrKey}/comment`, { method: 'POST', body: JSON.stringify(body) });
}

export async function statusName(statusId: string): Promise<string> {
  const s = await asApp<{ name: string }>(route`/rest/api/3/status/${statusId}`);
  return s.name;
}

/** Whether the person asking administers the work item's project: only they can record an exception to a stopping rule. */
export async function userAdministersProject(projectId: string): Promise<boolean> {
  const res = await asUser<{ permissions?: Record<string, { havePermission?: boolean }> }>(
    route`/rest/api/3/mypermissions?projectId=${projectId}&permissions=ADMINISTER_PROJECTS`,
  ).catch(() => null);
  return Boolean(res?.permissions?.ADMINISTER_PROJECTS?.havePermission);
}

/** Whether the person asking is a Jira administrator: site-wide settings and the whole record are theirs. */
export async function userIsJiraAdmin(): Promise<boolean> {
  const res = await asUser<{ permissions?: Record<string, { havePermission?: boolean }> }>(route`/rest/api/3/mypermissions?permissions=ADMINISTER`).catch(() => null);
  return Boolean(res?.permissions?.ADMINISTER?.havePermission);
}

/** Whether the person asking can edit this work item: recording steps changes the case. */
export async function userCanEdit(issueId: string): Promise<boolean> {
  const res = await asUser<{ permissions?: Record<string, { havePermission?: boolean }> }>(
    route`/rest/api/3/mypermissions?issueId=${issueId}&permissions=EDIT_ISSUES`,
  ).catch(() => null);
  return Boolean(res?.permissions?.EDIT_ISSUES?.havePermission);
}

/** A user's display name, read by the app (the person recording may not be allowed to browse users). */
export async function appUser(accountId: string): Promise<{ accountId: string; displayName: string }> {
  return asApp<{ accountId: string; displayName: string }>(route`/rest/api/3/user?accountId=${accountId}`);
}
