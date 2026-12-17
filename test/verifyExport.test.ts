import { createHash } from 'node:crypto';
import { canonical, entryText, GENESIS, verifyChain, type AuditEntry } from '../src/engine/auditChain';
import { CHAIN_JS } from '../src/ui/verifyExport';

const sha = (t: string) => createHash('sha256').update(t, 'utf8').digest('hex');
const offline = new Function(`${CHAIN_JS}; return { canonical, entryText };`)() as { canonical: typeof canonical; entryText: typeof entryText };

function chain(n: number): AuditEntry[] {
  const out: AuditEntry[] = [];
  let prev = GENESIS;
  for (let i = 1; i <= n; i += 1) {
    const payload = { kind: 'notice_sent', on: `2026-12-0${i}`, nested: { b: 2, a: [1, { z: null, y: 'x' }] } };
    const at = `2026-12-0${i}T10:00:00.000Z`;
    const sha256 = sha(entryText(prev, '10001', 'event_recorded', payload, at));
    out.push({ seq: i, issueId: '10001', kind: 'event_recorded', payload, at, prevSha256: prev, sha256 });
    prev = sha256;
  }
  return out;
}

describe('the offline verify page', () => {
  it('serialises exactly like the app', () => {
    const payload = { b: 1, a: { d: [3, 2, { y: 1, x: undefined }], c: 'é' }, u: undefined };
    expect(offline.canonical(payload)).toBe(canonical(payload));
    expect(offline.entryText('p', 'i', 'k', payload, 't')).toBe(entryText('p', 'i', 'k', payload, 't'));
  });
  it('accepts an intact chain', async () => {
    expect((await verifyChain(chain(5), sha)).ok).toBe(true);
  });
  it('names the first changed entry', async () => {
    const c = chain(5);
    (c[2]!.payload as { on: string }).on = '2026-12-31';
    const r = await verifyChain(c, sha);
    expect(r).toMatchObject({ ok: false, firstBroken: 3 });
  });
  it('notices a deleted entry', async () => {
    const c = chain(5);
    c.splice(1, 1);
    expect((await verifyChain(c, sha)).firstBroken).toBe(3);
  });
});

describe('chains are per case', () => {
  it('two interleaved cases each verify from their own start', async () => {
    const entries: AuditEntry[] = [];
    const prev: Record<string, string> = {};
    for (let i = 1; i <= 6; i += 1) {
      const issueId = i % 2 ? 'A' : 'B';
      const p = prev[issueId] ?? GENESIS;
      const at = `t${i}`;
      const sha256 = sha(entryText(p, issueId, 'k', { i }, at));
      entries.push({ seq: i, issueId, kind: 'k', payload: { i }, at, prevSha256: p, sha256 });
      prev[issueId] = sha256;
    }
    expect((await verifyChain(entries, sha)).ok).toBe(true);
    expect((await verifyChain(entries.filter((e) => e.issueId === 'B'), sha)).ok).toBe(true);
    expect((await verifyChain(entries.filter((e) => e.seq !== 3), sha)).firstBroken).toBe(5);
  });
});
