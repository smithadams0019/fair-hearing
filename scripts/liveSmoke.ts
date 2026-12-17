// Live-site smoke test against the development install. Drives Jira over REST as the site admin and the app's
// development web trigger, and checks what Jira itself does: refusals, allowed transitions, JQL, properties, audit.
// Usage: FH_HARNESS=<web trigger url> FH_SITE=https://<site>.atlassian.net npx tsx scripts/liveSmoke.ts
// Needs FORGE_EMAIL and FORGE_API_TOKEN in the environment (never printed).

const harness = process.env.FH_HARNESS ?? '';
const site = process.env.FH_SITE ?? '';
const auth = `Basic ${Buffer.from(`${process.env.FORGE_EMAIL}:${process.env.FORGE_API_TOKEN}`).toString('base64')}`;
const lead = process.env.FH_LEAD ?? '';
let failures = 0;
let step = 0;

function check(name: string, ok: boolean, detail = ''): void {
  step += 1;
  if (!ok) failures += 1;
  console.log(`${String(step).padStart(2, '0')} ${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ` — ${detail}` : ''}`);
}

async function jira(path: string, init: RequestInit = {}): Promise<{ status: number; body: any }> {
  const res = await fetch(`${site}${path}`, { ...init, headers: { Authorization: auth, Accept: 'application/json', 'Content-Type': 'application/json', ...(init.headers ?? {}) } });
  const text = await res.text();
  let body: unknown = text;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    /* plain text */
  }
  return { status: res.status, body };
}

/** Jira's search index catches up a few seconds after a write. */
async function search(jql: string, tries = 8): Promise<number> {
  for (let i = 0; i < tries; i += 1) {
    const r = await jira(`/rest/api/3/search/jql?jql=${encodeURIComponent(jql)}`);
    const n = r.body?.issues?.length ?? 0;
    if (n > 0) return n;
    await new Promise((res) => setTimeout(res, 3000));
  }
  return 0;
}

async function hx(op: string, query: Record<string, string> = {}, body?: unknown): Promise<any> {
  const qs = new URLSearchParams({ op, ...query }).toString();
  const res = await fetch(`${harness}?${qs}`, body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {});
  return res.json();
}

async function transition(key: string, name: string): Promise<{ status: number; body: any }> {
  const t = await jira(`/rest/api/3/issue/${key}/transitions`);
  const hit = (t.body.transitions as { id: string; name: string }[]).find((x) => x.name === name);
  if (!hit) return { status: 0, body: `no transition ${name}` };
  return jira(`/rest/api/3/issue/${key}/transitions`, { method: 'POST', body: JSON.stringify({ transition: { id: hit.id } }) });
}

async function walkToReview(key: string): Promise<void> {
  for (const name of ['Start Assessment', 'Start Investigation', 'Send for Review']) await transition(key, name);
}

const held = {
  caseType: 'disciplinary',
  nation: 'england-and-wales',
  ruleSetId: 'UK-ACAS-DG-2015',
  parties: [
    { id: 'p-emp', role: 'subject', label: 'The employee' },
    { id: 'p-b', role: 'hearing_officer', label: 'Manager B' },
  ],
  events: [
    { id: 's1', kind: 'concern_raised', on: '2026-12-01', source: 'rail' },
    { id: 's2', kind: 'notice_sent', on: '2026-12-03', source: 'rail', notice: { concern: true, evidence: true, timeAndVenue: true, rightToBeAccompanied: true } },
    { id: 's3', kind: 'hearing_held', on: '2026-12-10', by: 'p-b', source: 'rail' },
    { id: 's4', kind: 'decision_sent', on: '2026-12-14', by: 'p-b', outcome: 'dismissal', decision: { inWriting: true, reasons: true }, source: 'rail' },
  ],
};

async function newRequest(summary: string): Promise<{ key: string; id: string }> {
  const desks = await jira('/rest/servicedeskapi/servicedesk?limit=100');
  const desk = (desks.body.values as { id: string; projectKey: string }[]).find((d) => d.projectKey === 'FAIRH');
  const types = await jira(`/rest/servicedeskapi/servicedesk/${desk?.id}/requesttype?limit=100`);
  const type = (types.body.values as { id: string; name: string }[]).find((t) => t.name === 'Report a workplace concern or incident');
  const r = await jira('/rest/servicedeskapi/request', {
    method: 'POST',
    body: JSON.stringify({ serviceDeskId: desk?.id, requestTypeId: type?.id, requestFieldValues: { summary, description: 'Created by the Fair Hearing live smoke test.' } }),
  });
  return { key: r.body.issueKey, id: String(r.body.issueId) };
}

async function main(): Promise<void> {
  if (!harness || !site || !lead) throw new Error('Set FH_HARNESS, FH_SITE and FH_LEAD');

  const g1 = await hx('guard', { lead });
  const g2 = await hx('guard', { lead });
  check('the app owns its HR space and its guard', g1.project === 'FAIRH' && g1.guard?.attached === true, JSON.stringify(g1.guard?.transitions));
  check('attaching the guard twice changes nothing', g2.created === false && g2.guard?.attached === true && JSON.stringify(g2.guard.transitions) === JSON.stringify(g1.guard.transitions));

  const plain = await newRequest('Smoke: not a Fair Hearing case');
  await walkToReview(plain.key);
  const p1 = await transition(plain.key, 'Determine Outcome');
  check('a work item that is not a case is not held', p1.status === 204, String(p1.status));

  const c = await newRequest('Smoke: dismissal letter without the right of appeal');
  const nextNotCase = await hx('action', { name: 'nextStep' }, { issueKey: c.key });
  check('Rovo/MCP on a work item that is not a case says so', /isn't a Fair Hearing case/.test(nextNotCase.answer), nextNotCase.answer);
  const s1 = await hx('start', { key: c.key }, { facts: held });
  check('a case with a dismissal letter and no right of appeal is Held ¶22', s1.status === 'Held ¶22', s1.status);
  const s2 = await hx('start', { key: c.key }, { facts: { ...held, parties: [], events: held.events.map((e) => ({ ...e, id: `${e.id}b` })) } });
  check('recording the same steps twice keeps the same verdict', s2.status === 'Held ¶22', s2.status);
  await walkToReview(c.key);
  const r1 = await transition(c.key, 'Determine Outcome');
  check('Jira refuses Determine Outcome with ¶22', r1.status === 400 && /¶22/.test(JSON.stringify(r1.body)), JSON.stringify(r1.body).slice(0, 160));
  const r1b = await transition(c.key, 'Determine Outcome');
  check('and refuses again on a second try', r1b.status === 400);

  const prop = await jira(`/rest/api/3/issue/${c.key}/properties/fairhearing.verdict`);
  check('the verdict property carries the block', prop.body?.value?.blocks?.includes('DG2015-dismissal-appeal'), JSON.stringify(prop.body?.value?.blocks));
  check('JQL procedureStatus = "held" finds it', (await search(`procedureStatus = "held" AND key = ${c.key}`)) === 1);
  const fn = await hx('jql');
  check('the procedureAtRisk() function lists the case', String(fn.jql).includes(c.key), fn.jql);
  // Jira applies a pushed JQL function answer within about a minute.
  check('JQL issue in procedureAtRisk() finds it', (await search(`issue in procedureAtRisk() AND key = ${c.key}`, 25)) === 1);

  const a1 = await hx('action', { name: 'checkStep' }, { issueKey: c.key, step: 'outcome' });
  check('the Automation/Rovo check gives the same refusal', /^REFUSE \(DG2015-dismissal-appeal\)/.test(a1.answer), a1.answer?.slice(0, 120));
  const a1n = await hx('action', { name: 'checkStep' }, { inputs: { issueKey: c.key, step: 'outcome' } });
  check('the check reads inputs nested the Automation way', /^REFUSE/.test(a1n.answer));
  const a2 = await hx('action', { name: 'checkStep' }, { issueKey: c.key, step: 'teleport' });
  check('an unknown step is explained, not crashed on', /Step must be one of/.test(a2.answer));
  const a3 = await hx('action', { name: 'recordEvent' }, { issueKey: c.key, kind: 'party', date: '2026-12-15' });
  check('recording an unknown kind of step is refused', /kind must be one of/.test(a3.answer));
  const a4 = await hx('action', { name: 'recordEvent' }, { issueKey: c.key, kind: 'appeal_offered', date: '15/12/2026' });
  check('recording with a malformed date is refused', /YYYY-MM-DD/.test(a4.answer));
  const a5 = await hx('action', { name: 'explain' }, { ruleId: 'DG2015-dismissal-appeal' });
  check('explain quotes the Code', /their right of appeal/.test(a5.answer));
  const a6 = await hx('action', { name: 'explain' }, { ruleId: 'nope' });
  check('explain on an unknown rule says so', a6.answer === 'No such rule.');
  const a7 = await hx('action', { name: 'companionWindow' }, { proposedDate: '2026-12-24', nation: 'scotland' });
  check('the s.10 window over Christmas in Scotland ends Wed 6 Jan 2027', /end Wed 6 Jan 2027/.test(a7.answer));
  const a8 = await hx('action', { name: 'checkStep' }, { issueKey: 'FAIRH-999999', step: 'outcome' });
  check('a missing work item gives a clear error', /couldn't answer/.test(a8.answer), a8.answer?.slice(0, 100));

  const rec = await hx('action', { name: 'recordEvent' }, { issueKey: c.key, kind: 'appeal_offered', date: '2026-12-15' });
  check('recording the appeal offer through the action', /Status now: On track|Status now: Next/.test(rec.answer), rec.answer);
  const r2 = await transition(c.key, 'Determine Outcome');
  check('Jira now lets Determine Outcome through', r2.status === 204, String(r2.status));
  const r3 = await transition(c.key, 'Closed');
  check('closing with no appeal lodged is allowed', r3.status === 204, String(r3.status));

  await jira(`/rest/api/3/issue/${c.key}/comment`, { method: 'POST', body: JSON.stringify({ body: { type: 'doc', version: 1, content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Smoke comment' }] }] } }) });
  await hx('event', { id: c.id });
  const after = await jira(`/rest/api/3/issue/${c.key}/properties/fairhearing.verdict`);
  check('an issue event refreshes the verdict', after.body?.value?.status !== 'held', after.body?.value?.status);
  const roll = await hx('roll');
  check('the daily roll runs over every case', roll.ok === true);

  const v = await hx('verify');
  check('the audit chain is intact', v.check?.ok === true, `${v.entries} entries`);

  console.log(failures ? `\n${failures} of ${step} steps failed` : `\nAll ${step} steps passed`);
  process.exit(failures ? 1 : 0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
