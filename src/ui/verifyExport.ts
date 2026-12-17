// "Download the record": the hash-chained audit trail plus a self-contained verify page that checks it with
// no network, opened straight from disk. The check is the same one the app runs (engine/auditChain.ts).

import { GENESIS, type AuditEntry } from '../engine/auditChain';

/** Plain JavaScript copy of engine/auditChain.ts canonical() and entryText(); test/verifyExport.test.ts proves they agree. */
export const CHAIN_JS = `function canonical(value) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value === undefined ? null : value);
  if (Array.isArray(value)) return '[' + value.map(canonical).join(',') + ']';
  const entries = Object.entries(value).filter(([, v]) => v !== undefined).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return '{' + entries.map(([k, v]) => JSON.stringify(k) + ':' + canonical(v)).join(',') + '}';
}
function entryText(prev, issueId, kind, payload, at) {
  return prev + '\\n' + issueId + '\\n' + kind + '\\n' + at + '\\n' + canonical(payload);
}`;

export function verifyPage(entries: AuditEntry[], exportedAt: string): string {
  const data = JSON.stringify(entries).replace(/</g, '\\u003c');
  const script = `
const GENESIS = ${JSON.stringify(GENESIS)};
${CHAIN_JS}
async function sha256(text) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
async function run() {
  const entries = JSON.parse(document.getElementById('data').textContent).sort((a, b) => a.seq - b.seq);
  const prevByCase = new Map();
  let broken = null, why = '';
  for (const e of entries) {
    const prev = prevByCase.get(e.issueId) || GENESIS;
    if (e.prevSha256 !== prev) { broken = e; why = 'it links to a different previous entry'; break; }
    const h = await sha256(entryText(e.prevSha256, e.issueId, e.kind, e.payload, e.at));
    if (h !== e.sha256) { broken = e; why = 'its content was changed after it was written'; break; }
    prevByCase.set(e.issueId, e.sha256);
  }
  const out = document.getElementById('result');
  out.textContent = broken
    ? 'Broken at entry ' + broken.seq + ' (' + broken.kind + ', ' + broken.at + '): ' + why + '.'
    : 'Intact: all ' + entries.length + ' entries link to the one before, and none was changed.';
  out.className = broken ? 'bad' : 'ok';
  const list = document.getElementById('list');
  for (const e of entries) {
    const li = document.createElement('li');
    li.textContent = e.seq + '  ' + e.at + '  ' + e.kind + '  ' + e.sha256.slice(0, 12);
    if (broken && e.seq === broken.seq) li.className = 'bad';
    list.appendChild(li);
  }
}
run();`;
  return `<!doctype html>
<html lang="en-GB"><head><meta charset="utf-8"><title>Fair Hearing record check</title>
<meta name="viewport" content="width=device-width, initial-scale=1">
<style>
body{font:16px/1.5 system-ui,sans-serif;max-width:52rem;margin:2rem auto;padding:0 1rem;color:#1b1e22;background:#f3f4f1}
h1{font-size:22px}#result{font-weight:700;padding:.75rem 1rem;border:2px solid}.ok{color:#1e5a3f}.bad{color:#8a1c2b}
ol{font:13px/1.6 ui-monospace,monospace;padding-left:0;list-style:none}li.bad{font-weight:700}
</style></head><body>
<h1>Fair Hearing: check the case record</h1>
<p>Exported ${exportedAt}. This page needs no network. It recomputes each entry's SHA-256 from the entry before it in the same case.</p>
<p id="result">Checking…</p>
<ol id="list"></ol>
<script type="application/json" id="data">${data}</script>
<script>${script}</script>
</body></html>`;
}

export function download(name: string, content: string, type: string): void {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 2000);
}
