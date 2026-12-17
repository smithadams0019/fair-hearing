// Hash chain over each case's record. Each entry's hash covers the previous entry of the same case, so changing or
// deleting any earlier entry breaks every later one. The same check runs in the app and in the offline verify page.

export interface AuditEntry {
  seq: number;
  issueId: string;
  kind: string;
  payload: unknown;
  at: string;
  prevSha256: string;
  sha256: string;
}

export const GENESIS = '0'.repeat(64);

/** JSON with sorted keys, so the same payload always hashes the same way. */
export function canonical(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value ?? null);
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, v]) => v !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonical(v)}`).join(',')}}`;
}

export function entryText(prevSha256: string, issueId: string, kind: string, payload: unknown, at: string): string {
  return `${prevSha256}\n${issueId}\n${kind}\n${at}\n${canonical(payload)}`;
}

export type Hasher = (text: string) => Promise<string> | string;

export interface ChainCheck {
  ok: boolean;
  checked: number;
  firstBroken: number | null;
  why: string | null;
}

export async function verifyChain(entries: AuditEntry[], sha256: Hasher): Promise<ChainCheck> {
  const prevByCase = new Map<string, string>();
  const sorted = [...entries].sort((a, b) => a.seq - b.seq);
  for (const e of sorted) {
    const prev = prevByCase.get(e.issueId) ?? GENESIS;
    if (e.prevSha256 !== prev) return { ok: false, checked: sorted.length, firstBroken: e.seq, why: 'links to a different previous entry' };
    const h = await sha256(entryText(e.prevSha256, e.issueId, e.kind, e.payload, e.at));
    if (h !== e.sha256) return { ok: false, checked: sorted.length, firstBroken: e.seq, why: 'its content was changed after it was written' };
    prevByCase.set(e.issueId, e.sha256);
  }
  return { ok: true, checked: sorted.length, firstBroken: null, why: null };
}
