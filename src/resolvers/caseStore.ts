// The procedural record of a case: who holds which role and what happened when. Events are append-only;
// a correction is a new event that supersedes the old one.

import { getRuleSet } from '../engine/ruleSets';
import type { CaseFacts, CaseType, Nation, Override, Party, ProcEvent, RuleSetId } from '../engine/types';
import { appendAudit } from './audit';
import { query, run } from './db';

export interface CaseMeta {
  issueId: string;
  issueKey: string;
  replayOf: string | null;
  /** In one-account play the judge holds every role; their account id is stored here. */
  playAccount: string | null;
  openedOn: string;
}

export interface StoredCase {
  meta: CaseMeta;
  facts: CaseFacts;
}

interface CaseRow {
  issue_id: string;
  issue_key: string;
  case_type: CaseType;
  nation: Nation;
  rule_set_id: RuleSetId;
  opened_on: string;
  replay_of: string | null;
  play_account: string | null;
  flags_json: string | null;
  [k: string]: unknown;
}

const dateOnly = (v: unknown): string | null => (v === null || v === undefined ? null : String(v).slice(0, 10));

export async function loadCase(issueId: string): Promise<StoredCase | null> {
  const [row] = await query<CaseRow>('SELECT * FROM fh_case WHERE issue_id = ?', issueId);
  if (!row) return null;
  const parties = await query<{ party_id: string; role: Party['role']; account_id: string | null; label: string }>(
    'SELECT party_id, role, account_id, label FROM fh_party WHERE issue_id = ?',
    issueId,
  );
  const events = await query<{ id: string; kind: ProcEvent['kind']; occurred_on: unknown; body_json: string; source: ProcEvent['source']; recorded_by: string | null }>(
    'SELECT id, kind, occurred_on, body_json, source, recorded_by FROM fh_event WHERE issue_id = ? ORDER BY occurred_on, created_at',
    issueId,
  );
  const overrides = await query<{ rule_id: string; reason: string; actor: string; at: unknown; excused: string | null }>(
    'SELECT rule_id, reason, actor, at, excused FROM fh_override WHERE issue_id = ?',
    issueId,
  );
  const flags = row.flags_json ? (JSON.parse(row.flags_json) as Partial<CaseFacts>) : {};
  const facts: CaseFacts = {
    caseType: row.case_type,
    nation: row.nation,
    ruleSetId: row.rule_set_id,
    parties: parties.map((p) => ({ id: p.party_id, role: p.role, label: p.label, ...(p.account_id ? { accountId: p.account_id } : {}) })),
    events: events.map((e) => ({
      ...(JSON.parse(e.body_json) as Omit<ProcEvent, 'id' | 'kind' | 'on' | 'source'>),
      id: e.id,
      kind: e.kind,
      on: dateOnly(e.occurred_on),
      source: e.source,
      ...(e.recorded_by ? { recordedBy: e.recorded_by } : {}),
    })),
    overrides: overrides.map<Override>((o) => ({ ruleId: o.rule_id, reason: o.reason, actor: o.actor, at: dateOnly(o.at) as string, ...(o.excused ? { excused: o.excused } : {}) })),
    ...flags,
  };
  return {
    meta: {
      issueId: row.issue_id,
      issueKey: row.issue_key,
      replayOf: row.replay_of,
      playAccount: row.play_account,
      openedOn: dateOnly(row.opened_on) as string,
    },
    facts,
  };
}

export interface NewCase {
  issueId: string;
  issueKey: string;
  caseType: CaseType;
  nation: Nation;
  ruleSetId: RuleSetId;
  openedOn: string;
  replayOf?: string;
  playAccount?: string;
  flags?: Pick<CaseFacts, 'grossMisconduct' | 'redundancy' | 'collective' | 'policy'>;
}

export async function createCase(c: NewCase, actor: string): Promise<void> {
  const version = getRuleSet(c.ruleSetId).version;
  await run(
    `INSERT INTO fh_case (issue_id, issue_key, case_type, nation, rule_set_id, rule_set_version, opened_on, replay_of, play_account, flags_json, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NOW())`,
    c.issueId,
    c.issueKey,
    c.caseType,
    c.nation,
    c.ruleSetId,
    version,
    c.openedOn,
    c.replayOf ?? null,
    c.playAccount ?? null,
    JSON.stringify(c.flags ?? {}),
  );
  await appendAudit(c.issueId, 'case_opened', { ...c, ruleSetVersion: version, actor });
}

export async function updateCaseSettings(issueId: string, patch: { nation?: Nation; ruleSetId?: RuleSetId; caseType?: CaseType; flags?: NewCase['flags'] }, actor: string): Promise<void> {
  if (patch.nation) await run('UPDATE fh_case SET nation = ? WHERE issue_id = ?', patch.nation, issueId);
  if (patch.caseType) await run('UPDATE fh_case SET case_type = ? WHERE issue_id = ?', patch.caseType, issueId);
  if (patch.ruleSetId) {
    await run('UPDATE fh_case SET rule_set_id = ?, rule_set_version = ? WHERE issue_id = ?', patch.ruleSetId, getRuleSet(patch.ruleSetId).version, issueId);
  }
  if (patch.flags) await run('UPDATE fh_case SET flags_json = ? WHERE issue_id = ?', JSON.stringify(patch.flags), issueId);
  await appendAudit(issueId, 'case_settings', { ...patch, actor });
}

export async function setParty(issueId: string, party: Party, actor: string): Promise<void> {
  await run('DELETE FROM fh_party WHERE issue_id = ? AND party_id = ?', issueId, party.id);
  await run(
    'INSERT INTO fh_party (issue_id, party_id, role, account_id, label) VALUES (?, ?, ?, ?, ?)',
    issueId,
    party.id,
    party.role,
    party.accountId ?? null,
    party.label,
  );
  await appendAudit(issueId, 'party_set', { ...party, actor });
}

export async function addEvent(issueId: string, event: ProcEvent, actor: string): Promise<void> {
  const { id, kind, on, source, recordedBy, ...body } = event;
  await run(
    'INSERT INTO fh_event (id, issue_id, kind, occurred_on, body_json, source, recorded_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, NOW())',
    id,
    issueId,
    kind,
    on,
    JSON.stringify(body),
    source,
    recordedBy ?? actor,
  );
  // a step counts only with its entry in the case's record: if that can't be written, the step is taken back out
  try {
    await appendAudit(issueId, 'event_recorded', { ...event, actor });
  } catch (err) {
    await run('DELETE FROM fh_event WHERE id = ?', id).catch(() => undefined);
    throw new Error(`The step could not be saved just now (${String(err).slice(0, 80)}). Try again.`);
  }
}

export async function addOverride(issueId: string, override: Override & { id: string }): Promise<void> {
  await run(
    'INSERT INTO fh_override (id, issue_id, rule_id, reason, actor, at, excused) VALUES (?, ?, ?, ?, ?, ?, ?)',
    override.id,
    issueId,
    override.ruleId,
    override.reason,
    override.actor,
    override.at,
    override.excused ?? null,
  );
  await appendAudit(issueId, 'override_recorded', override);
}

export async function listCaseIssueIds(): Promise<{ issue_id: string; issue_key: string }[]> {
  return query<{ issue_id: string; issue_key: string }>('SELECT issue_id, issue_key FROM fh_case');
}
