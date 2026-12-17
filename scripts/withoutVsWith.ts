// The same move on two HR spaces on one site: a plain JSM HR space (no guard on its workflow) and the HR space Fair
// Hearing manages. Both cases have a dismissal letter with no right of appeal on record. Prints what Jira does.
// Usage: FH_HARNESS=<dev web trigger> FH_SITE=https://<site> npx tsx scripts/withoutVsWith.ts   (FORGE_EMAIL/FORGE_API_TOKEN set)

const site = process.env.FH_SITE ?? '';
const harness = process.env.FH_HARNESS ?? '';
const auth = `Basic ${Buffer.from(`${process.env.FORGE_EMAIL}:${process.env.FORGE_API_TOKEN}`).toString('base64')}`;

async function jira(path: string, init: RequestInit = {}) {
  const res = await fetch(`${site}${path}`, { ...init, headers: { Authorization: auth, Accept: 'application/json', 'Content-Type': 'application/json' } });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null };
}

async function raise(projectKey: string, summary: string) {
  const desks = await jira('/rest/servicedeskapi/servicedesk?limit=100');
  const desk = desks.body.values.find((d: { projectKey: string }) => d.projectKey === projectKey);
  const types = await jira(`/rest/servicedeskapi/servicedesk/${desk.id}/requesttype?limit=100`);
  const type = types.body.values.find((t: { name: string }) => t.name === 'Report a workplace concern or incident');
  const r = await jira('/rest/servicedeskapi/request', {
    method: 'POST',
    body: JSON.stringify({ serviceDeskId: desk.id, requestTypeId: type.id, requestFieldValues: { summary, description: 'Dismissal letter sent with no right of appeal.' } }),
  });
  return { key: r.body.issueKey as string, id: String(r.body.issueId) };
}

async function moveTo(key: string, name: string) {
  const t = await jira(`/rest/api/3/issue/${key}/transitions`);
  const hit = t.body.transitions.find((x: { name: string }) => x.name === name);
  return jira(`/rest/api/3/issue/${key}/transitions`, { method: 'POST', body: JSON.stringify({ transition: { id: hit.id } }) });
}

const facts = {
  caseType: 'disciplinary',
  nation: 'england-and-wales',
  ruleSetId: 'UK-ACAS-DG-2015',
  parties: [{ id: 'p-emp', role: 'subject', label: 'The employee' }],
  events: [
    { id: 'w1', kind: 'concern_raised', on: '2026-11-02', source: 'rail' },
    { id: 'w2', kind: 'notice_sent', on: '2026-11-04', source: 'rail', notice: { concern: true, evidence: true, timeAndVenue: true, rightToBeAccompanied: true } },
    { id: 'w3', kind: 'hearing_held', on: '2026-11-11', source: 'rail' },
    { id: 'w4', kind: 'decision_sent', on: '2026-11-13', source: 'rail', outcome: 'dismissal', decision: { inWriting: true, reasons: true, rightOfAppeal: false } },
  ],
};

async function main() {
  const lines: string[] = [`Run ${new Date().toISOString()} on ${site}`, ''];
  for (const [project, label] of [
    ['FHSB', 'Without Fair Hearing (plain JSM HR space, no guard on the workflow)'],
    ['FAIRH', 'With Fair Hearing (its HR space, guard on the workflow)'],
  ] as const) {
    const c = await raise(project, 'Dismissal letter with no right of appeal (comparison run)');
    if (project === 'FAIRH') {
      await fetch(`${harness}?op=start&key=${c.key}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ facts }) });
    }
    for (const step of ['Start Assessment', 'Start Investigation', 'Send for Review']) await moveTo(c.key, step);
    const r = await moveTo(c.key, 'Determine Outcome');
    const after = await jira(`/rest/api/3/issue/${c.key}?fields=status`);
    lines.push(`## ${label}`);
    lines.push(`Work item ${c.key}. Move "In Review" -> "Outcome Determination": HTTP ${r.status}.`);
    lines.push(r.status === 204 ? 'Jira let it through.' : `Jira refused: ${JSON.stringify(r.body?.errorMessages ?? r.body)}`);
    lines.push(`Status afterwards: ${after.body.fields.status.name}.`);
    lines.push('');
  }
  console.log(lines.join('\n'));
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
