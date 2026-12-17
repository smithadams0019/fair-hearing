import { useEffect, useState } from 'react';
import Button from '@atlaskit/button/new';
import Heading from '@atlaskit/heading';
import Lozenge from '@atlaskit/lozenge';
import SectionMessage from '@atlaskit/section-message';
import Select from '@atlaskit/select';
import Spinner from '@atlaskit/spinner';
import Tabs, { Tab, TabList, TabPanel } from '@atlaskit/tabs';
import { nationLabel } from '../../engine/calendar/workingDays';
import { allRuleSets } from '../../engine/ruleSets';
import type { Nation, Rule, RuleSet, StationId } from '../../engine/types';
import { verifyChain, type AuditEntry, type ChainCheck } from '../../engine/auditChain';
import { call } from '../bridge';
import { download, verifyPage } from '../verifyExport';
import { wordDiff } from '../wordDiff';
import styles from './RuleBook.module.css';

/** Settings: the one choice an admin makes, what Fair Hearing checks, and the tamper-evident record. */
export function RuleBook() {
  const [s2015, sDraft] = allRuleSets() as [RuleSet, RuleSet];
  return (
    <div className={styles.page}>
      <header className={styles.header}>
        <Heading size="large" as="h1">
          Fair Hearing settings
        </Heading>
      </header>
      <Tabs id="fh-settings-tabs">
        <TabList>
          <Tab>Defaults</Tab>
          <Tab>What's checked</Tab>
          <Tab>Draft 2026 Code</Tab>
          <Tab>The record</Tab>
        </TabList>
        <TabPanel>
          <DefaultsTab />
        </TabPanel>
        <TabPanel>
          <Checks set={s2015} />
        </TabPanel>
        <TabPanel>
          <Checks set={sDraft} compareTo={s2015} />
        </TabPanel>
        <TabPanel>
          <Record />
        </TabPanel>
      </Tabs>
    </div>
  );
}

function DefaultsTab() {
  const [nation, setNation] = useState<Nation | null>(null);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    call<{ nation: Nation }>('getDefaults')
      .then((d) => setNation(d.nation))
      .catch(() => setNation('england-and-wales'));
  }, []);
  if (!nation)
    return (
      <div className={styles.panel}>
        <Spinner size="small" label="Loading" />
      </div>
    );
  return (
    <div className={styles.panel}>
      <div className={styles.field}>
        <label htmlFor="fh-default-nation">Where most of your employees work</label>
        <Select
          inputId="fh-default-nation"
          options={(['england-and-wales', 'scotland'] as Nation[]).map((n) => ({ label: nationLabel[n], value: n }))}
          value={{ label: nationLabel[nation], value: nation }}
          onChange={async (o) => {
            if (!o) return;
            setNation(o.value);
            setSaved(false);
            setError(null);
            try {
              await call('setDefaults', { nation: o.value });
              setSaved(true);
            } catch (e) {
              setError(e instanceof Error ? e.message : 'Could not save.');
            }
          }}
        />
        <p className={styles.hint}>New cases start with this. It sets which bank holidays count when Fair Hearing works out deadlines. Each case can change it.</p>
      </div>
      {saved ? (
        <SectionMessage appearance="success">
          <p>Saved.</p>
        </SectionMessage>
      ) : null}
      {error ? (
        <SectionMessage appearance="error">
          <p>{error}</p>
        </SectionMessage>
      ) : null}
    </div>
  );
}

const stages: { key: string; title: string; sub?: string; stations: StationId[]; type: 'disciplinary' | 'grievance' }[] = [
  { key: 'before', title: 'Before the meeting', stations: ['concern', 'fact_finding', 'written_notice'], type: 'disciplinary' },
  { key: 'meeting', title: 'The meeting', stations: ['hearing'], type: 'disciplinary' },
  { key: 'decision', title: 'The decision', stations: ['decision', 'appeal_offered'], type: 'disciplinary' },
  { key: 'appeal', title: 'The appeal', sub: 'Disciplinary', stations: ['appeal_heard', 'appeal_outcome'], type: 'disciplinary' },
  { key: 'grievance', title: 'Grievances', stations: ['grievance_raised', 'grievance_meeting', 'grievance_decision'], type: 'grievance' },
  { key: 'g-appeal', title: 'The appeal', sub: 'Grievance', stations: ['appeal_heard', 'appeal_outcome'], type: 'grievance' },
];

function Checks({ set, compareTo }: { set: RuleSet; compareTo?: RuleSet }) {
  const [open, setOpen] = useState<string | null>(null);
  const [changes, setChanges] = useState<{ issueKey: string; from: string; to: string }[] | null>(null);
  useEffect(() => {
    if (compareTo) call<{ issueKey: string; from: string; to: string }[]>('compareRuleSets').then(setChanges).catch(() => setChanges([]));
  }, [compareTo]);
  const unique = set.rules.filter((r, i, all) => all.findIndex((x) => x.next === r.next) === i);
  const blocks = unique.filter((r) => r.severity === 'refuse');
  const warns = unique.filter((r) => r.severity === 'warn');

  const row = (r: Rule) => {
    const key = r.id;
    const isNew = compareTo && !r.sameAs;
    const before = compareTo && r.sameAs ? compareTo.rules.find((x) => x.id === r.sameAs?.[compareTo.ruleSetId])?.citation.quote : undefined;
    const changed = Boolean(compareTo && r.sameAs && before !== r.citation.quote);
    return (
      <li key={key} className={styles.rule}>
        <button type="button" className={styles.ruleRow} aria-expanded={open === key} onClick={() => setOpen(open === key ? null : key)}>
          <span className={styles.what}>{r.next.replace(/\.$/, '')}</span>
          <span className={styles.tags}>
            {compareTo ? (
              // Comparing Codes: one marker per row, for what changed. Whether it stops a case is in the counts above and in the source.
              isNew ? <Lozenge appearance="new">New</Lozenge> : changed ? <Lozenge appearance="moved">Reworded</Lozenge> : <span className={styles.same}>Same as 2015</span>
            ) : r.severity === 'refuse' ? (
              <Lozenge appearance="removed">Stops the case</Lozenge>
            ) : (
              <Lozenge>Warning</Lozenge>
            )}
          </span>
          <span className={styles.chevron} aria-hidden="true">
            {open === key ? '−' : '+'}
          </span>
        </button>
        {open === key ? (
          <div className={styles.source}>
            {changed && before ? (
              <>
                <p className={styles.diffKey}>
                  Changes from 2015: <del>struck out</del> words are gone, <ins>marked</ins> words are new.
                </p>
                <blockquote className={styles.diff}>
                  {wordDiff(before, r.citation.quote).map((p, i) =>
                    p.kind === 'same' ? <span key={i}>{p.text} </span> : p.kind === 'gone' ? <del key={i}>{p.text} </del> : <ins key={i}>{p.text} </ins>,
                  )}
                </blockquote>
              </>
            ) : (
              <blockquote>{r.citation.quote}</blockquote>
            )}
            <p>
              <a href={r.citation.url} target="_blank" rel="noreferrer">
                {r.citation.instrument}
              </a>
              , {r.citation.para.startsWith('s.') ? r.citation.para : `paragraph ${r.citation.para}`}
            </p>
          </div>
        ) : null}
      </li>
    );
  };

  return (
    <div className={styles.panel}>
      <div className={styles.summary}>
        <Heading size="medium" as="h2">
          {unique.length} checks
        </Heading>
        <span className={styles.summaryLine}>
          {blocks.length} stop a case moving on, {warns.length} warn
        </span>
      </div>
      <p className={styles.intro}>
        {compareTo
          ? "A preview of Acas's draft Code (consultation closed 23 September 2026). Switch one case to it under Case settings to see what would change."
          : 'From the Acas Code of Practice on disciplinary and grievance procedures (2015) and the Employment Relations Act 1999. Open a check to read the words it comes from.'}
      </p>
      {compareTo && changes ? (
        <p className={styles.intro}>
          {changes.length ? `Open cases that would change under the draft: ${changes.map((c) => `${c.issueKey} (${c.from} → ${c.to})`).join(', ')}.` : 'No open case would change under the draft.'}
        </p>
      ) : null}
      {stages.map((stage) => {
        const rules = unique.filter((r) => stage.stations.includes(r.station) && r.caseTypes.includes(stage.type));
        if (!rules.length) return null;
        return (
          <section key={stage.title} className={styles.group} aria-labelledby={`${set.ruleSetId}-${stage.key}`}>
            <div className={styles.stageHead}>
              <span className={styles.stageDot} aria-hidden="true" />
              <Heading size="xsmall" as="h3" id={`${set.ruleSetId}-${stage.key}`}>
                {stage.title}
                {stage.sub ? <span className={styles.stageSub}> · {stage.sub}</span> : null}
              </Heading>
            </div>
            <ul className={styles.rules}>{rules.map(row)}</ul>
          </section>
        );
      })}
    </div>
  );
}

const entryWords: Record<string, string> = {
  case_opened: 'Case tracked',
  case_settings: 'Case settings changed',
  party_set: 'Person given a role',
  event_recorded: 'Step recorded',
  override_recorded: 'Exception recorded',
  independence_checked: 'Appeal manager checked',
  transition_allowed: 'Jira let the case move on',
  transition_refused: 'Jira refused to move the case',
};
const stepWords: Record<string, string> = {
  concern_raised: 'concern raised',
  investigation: 'facts looked into',
  notice_sent: 'written invitation sent',
  hearing_proposed: 'meeting date set',
  hearing_held: 'meeting held',
  employee_absent: 'employee did not attend',
  decision_sent: 'decision letter sent',
  appeal_offered: 'right of appeal given',
  appeal_lodged: 'employee appealed',
  appeal_heard: 'appeal heard',
  appeal_outcome_sent: 'appeal result sent',
  grievance_raised: 'grievance raised',
  grievance_meeting: 'grievance meeting held',
  grievance_outcome_sent: 'grievance decision sent',
};

async function sha256Hex(text: string): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

function describe(e: AuditEntry): string {
  const what = entryWords[e.kind] ?? e.kind.replace(/_/g, ' ');
  const kind = (e.payload as { kind?: string } | null)?.kind;
  return e.kind === 'event_recorded' && kind ? `${what}: ${stepWords[kind] ?? kind.replace(/_/g, ' ')}` : what;
}

/** The tamper-evident record: choose a case, see its record checked here, download it with an offline checker. */
function Record() {
  const [cases, setCases] = useState<{ key: string; issueId: string; summary: string }[] | null>(null);
  const [chosen, setChosen] = useState<string>('');
  const [record, setRecord] = useState<{ entries: AuditEntry[]; exportedAt: string } | null>(null);
  const [check, setCheck] = useState<ChainCheck | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    call<{ cases: { key: string; issueId: string; summary: string }[] }>('listCases')
      .then((r) => setCases(r.cases))
      .catch(() => setCases([]));
  }, []);
  useEffect(() => {
    setRecord(null);
    setCheck(null);
    setError(null);
    call<{ entries: AuditEntry[]; exportedAt: string }>('auditExport', chosen ? { issueKey: chosen } : {})
      .then(async (r) => {
        setRecord(r);
        setCheck(await verifyChain(r.entries, sha256Hex));
      })
      .catch((e) => setError(e instanceof Error ? e.message : 'The record could not be read.'));
  }, [chosen]);

  const keyOf = new Map((cases ?? []).map((c) => [c.issueId, c.key]));
  const options = [{ label: 'Every tracked case', value: '' }, ...(cases ?? []).map((c) => ({ label: `${c.key} · ${c.summary}`, value: c.key }))];
  const recent = record ? [...record.entries].sort((a, b) => b.seq - a.seq).slice(0, 8) : [];

  return (
    <div className={styles.panel}>
      <p className={styles.intro}>
        Every step, refusal, exception and check is written to a record for each case. Each entry carries a fingerprint of the one before it, so a changed or
        missing entry shows. The download includes a page that checks it on your own computer, with no network.
      </p>
      <div className={styles.recordBar}>
        <div className={styles.field}>
          <label htmlFor="fh-record-case">Case</label>
          <Select inputId="fh-record-case" options={options} value={options.find((o) => o.value === chosen) ?? options[0]} onChange={(o) => setChosen(o?.value ?? '')} />
        </div>
        <Button
          appearance="primary"
          isDisabled={!record || record.entries.length === 0}
          onClick={() => record && download(`fair-hearing-${chosen || 'all-cases'}-record.html`, verifyPage(record.entries, record.exportedAt), 'text/html')}
        >
          Download the record
        </Button>
      </div>
      {error ? (
        <SectionMessage appearance="error">
          <p>{error}</p>
        </SectionMessage>
      ) : !record || !check ? (
        <Spinner size="small" label="Checking the record" />
      ) : record.entries.length === 0 ? (
        <p className={styles.hint}>Nothing recorded yet. Entries appear as soon as a case is tracked.</p>
      ) : (
        <>
          <div className={check.ok ? styles.recordOk : styles.recordBroken} role="status">
            <strong>{check.ok ? `All ${check.checked} entries check out` : `Entry ${check.firstBroken} doesn't check out`}</strong>
            <span>{check.ok ? 'Checked just now, in this browser.' : `It ${check.why}.`}</span>
          </div>
          <table className={styles.recordTable}>
            <caption className="visually-hidden">Latest entries</caption>
            <thead>
              <tr>
                <th scope="col">When</th>
                {chosen ? null : <th scope="col">Case</th>}
                <th scope="col">What</th>
              </tr>
            </thead>
            <tbody>
              {recent.map((e) => (
                <tr key={e.seq}>
                  <td>{new Date(e.at).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</td>
                  {chosen ? null : <td>{keyOf.get(e.issueId) ?? '—'}</td>}
                  <td>{describe(e)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {record.entries.length > recent.length ? <p className={styles.hint}>The latest {recent.length} of {record.entries.length}. The download has them all.</p> : null}
        </>
      )}
    </div>
  );
}
