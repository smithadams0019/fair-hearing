import { createHash } from 'node:crypto';
import { entryText, GENESIS, type AuditEntry } from '../engine/auditChain';
import { query, run } from './db';

export const sha256Hex = (text: string): string => createHash('sha256').update(text, 'utf8').digest('hex');

const MAX_TRIES = 6;

/**
 * One chain per case, so a case's record can be exported and checked on its own without exposing other cases.
 * A concurrent writer that linked to the same head first makes this insert fail, and we retry on the new head.
 */
export async function appendAudit(issueId: string, kind: string, payload: unknown): Promise<void> {
  const payloadJson = JSON.stringify(payload ?? null);
  for (let attempt = 1; attempt <= MAX_TRIES; attempt += 1) {
    const [head] = await query<{ n: number | string; sha256: string }>('SELECT n, sha256 FROM fh_chain WHERE issue_id = ? ORDER BY n DESC LIMIT 1', issueId);
    const [top] = await query<{ n: number | string }>('SELECT MAX(n) AS n FROM fh_chain');
    const n = Number(top?.n ?? 0) + 1;
    const prev = head?.sha256 ?? GENESIS;
    const at = new Date().toISOString();
    const sha = sha256Hex(entryText(prev, issueId, kind, JSON.parse(payloadJson), at));
    try {
      await run('INSERT INTO fh_chain (n, issue_id, kind, payload_json, prev_sha256, sha256, at) VALUES (?, ?, ?, ?, ?, ?, ?)', n, issueId, kind, payloadJson, prev, sha, at);
      return;
    } catch (err) {
      if (attempt === MAX_TRIES || !/duplicate|1062/i.test(String(err))) throw err;
      await new Promise((r) => setTimeout(r, 20 * attempt + Math.floor(Math.random() * 30)));
    }
  }
}

export async function readAudit(issueId?: string): Promise<AuditEntry[]> {
  const rows = await query<{ n: number | string; issue_id: string; kind: string; payload_json: string; prev_sha256: string; sha256: string; at: string }>(
    issueId ? 'SELECT * FROM fh_chain WHERE issue_id = ? ORDER BY n' : 'SELECT * FROM fh_chain ORDER BY n',
    ...(issueId ? [issueId] : []),
  );
  return rows.map((r) => ({
    seq: Number(r.n),
    issueId: r.issue_id,
    kind: r.kind,
    payload: JSON.parse(r.payload_json),
    at: r.at,
    prevSha256: r.prev_sha256,
    sha256: r.sha256,
  }));
}
