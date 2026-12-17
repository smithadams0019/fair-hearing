// Forge SQL: one database per installation. Tables are created by numbered migrations that run once.

import { migrationRunner, sql } from '@forge/sql';

const migrations: [string, string][] = [
  [
    '001_case',
    `CREATE TABLE IF NOT EXISTS fh_case (
      issue_id VARCHAR(32) PRIMARY KEY,
      issue_key VARCHAR(64) NOT NULL,
      case_type VARCHAR(16) NOT NULL,
      nation VARCHAR(24) NOT NULL,
      rule_set_id VARCHAR(40) NOT NULL,
      rule_set_version VARCHAR(16) NOT NULL,
      opened_on DATE NOT NULL,
      replay_of VARCHAR(80) NULL,
      play_account VARCHAR(128) NULL,
      flags_json TEXT NULL,
      created_at DATETIME NOT NULL
    )`,
  ],
  [
    '002_party',
    `CREATE TABLE IF NOT EXISTS fh_party (
      issue_id VARCHAR(32) NOT NULL,
      party_id VARCHAR(40) NOT NULL,
      role VARCHAR(24) NOT NULL,
      account_id VARCHAR(128) NULL,
      label VARCHAR(120) NOT NULL,
      PRIMARY KEY (issue_id, party_id)
    )`,
  ],
  [
    '003_event',
    `CREATE TABLE IF NOT EXISTS fh_event (
      id VARCHAR(40) PRIMARY KEY,
      issue_id VARCHAR(32) NOT NULL,
      kind VARCHAR(48) NOT NULL,
      occurred_on DATE NULL,
      body_json TEXT NOT NULL,
      source VARCHAR(16) NOT NULL,
      recorded_by VARCHAR(128) NULL,
      created_at DATETIME NOT NULL,
      KEY fh_event_issue (issue_id)
    )`,
  ],
  [
    '004_override',
    `CREATE TABLE IF NOT EXISTS fh_override (
      id VARCHAR(40) PRIMARY KEY,
      issue_id VARCHAR(32) NOT NULL,
      rule_id VARCHAR(64) NOT NULL,
      reason TEXT NOT NULL,
      actor VARCHAR(128) NOT NULL,
      at DATE NOT NULL,
      KEY fh_override_issue (issue_id)
    )`,
  ],
  [
    '005_audit',
    `CREATE TABLE IF NOT EXISTS fh_audit (
      seq BIGINT PRIMARY KEY AUTO_INCREMENT,
      issue_id VARCHAR(32) NOT NULL,
      kind VARCHAR(40) NOT NULL,
      payload_json TEXT NOT NULL,
      prev_sha256 CHAR(64) NOT NULL,
      sha256 CHAR(64) NOT NULL,
      at VARCHAR(32) NOT NULL,
      KEY fh_audit_issue (issue_id)
    )`,
  ],
  [
    '006_verdict',
    `CREATE TABLE IF NOT EXISTS fh_verdict (
      issue_id VARCHAR(32) PRIMARY KEY,
      issue_key VARCHAR(64) NOT NULL,
      as_of DATE NOT NULL,
      status VARCHAR(24) NOT NULL,
      next_date DATE NULL,
      blocks_json TEXT NOT NULL,
      engine_version VARCHAR(16) NOT NULL
    )`,
  ],
  [
    '007_policy',
    `CREATE TABLE IF NOT EXISTS fh_policy (
      k VARCHAR(64) PRIMARY KEY,
      v TEXT NOT NULL,
      set_by VARCHAR(128) NOT NULL,
      at VARCHAR(32) NOT NULL
    )`,
  ],
  [
    // One hash chain per case. TiDB's AUTO_INCREMENT isn't ordered across nodes, so entries carry their own position n.
    // The unique (issue_id, prev_sha256) key stops two writers linking to the same previous entry: the loser retries.
    '008_chain',
    `CREATE TABLE IF NOT EXISTS fh_chain (
      n BIGINT PRIMARY KEY,
      issue_id VARCHAR(32) NOT NULL,
      kind VARCHAR(40) NOT NULL,
      payload_json TEXT NOT NULL,
      prev_sha256 CHAR(64) NOT NULL,
      sha256 CHAR(64) NOT NULL,
      at VARCHAR(32) NOT NULL,
      UNIQUE KEY fh_chain_link (issue_id, prev_sha256)
    )`,
  ],
  // what an override excused (the appeal manager, or the breach as it stood), so it doesn't silence later breaches
  ['009_override_excused', 'ALTER TABLE fh_override ADD COLUMN excused TEXT NULL'],
];

let migrated: Promise<void> | null = null;

export function ensureSchema(): Promise<void> {
  if (!migrated) {
    let runner = migrationRunner;
    for (const [name, ddl] of migrations) runner = runner.enqueue(name, ddl);
    migrated = runner.run().then(() => undefined);
    migrated.catch(() => {
      migrated = null;
    });
  }
  return migrated;
}

export type Row = Record<string, unknown>;

export async function query<T extends Row = Row>(text: string, ...params: unknown[]): Promise<T[]> {
  await ensureSchema();
  const statement = sql.prepare<T>(text);
  const result = await (params.length ? statement.bindParams(...params) : statement).execute();
  return result.rows as T[];
}

export async function run(text: string, ...params: unknown[]): Promise<void> {
  await query(text, ...params);
}
