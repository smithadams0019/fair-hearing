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
import type { AuditEntry } from '../../engine/auditChain';
import { call } from '../bridge';
import { download, verifyPage } from '../verifyExport';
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
    const changed = compareTo && r.sameAs && compareTo.rules.find((x) => x.id === r.sameAs?.[compareTo.ruleSetId])?.citation.quote !== r.citation.quote;
    return (
      <li key={key} className={styles.rule}>
        <button type="button" className={styles.ruleRow} aria-expanded={open === key} onClick={() => setOpen(open === key ? null : key)}>
          <span className={styles.what}>{r.next.replace(/\.$/, '')}</span>
          <span className={styles.tags}>
            {isNew ? <Lozenge appearance="new">New</Lozenge> : changed ? <Lozenge appearance="moved">Reworded</Lozenge> : null}
            {r.severity === 'refuse' ? <Lozenge appearance="removed">Stops the case</Lozenge> : <Lozenge>Warning</Lozenge>}
          </span>
          <span className={styles.chevron} aria-hidden="true">
            {open === key ? '−' : '+'}
          </span>
        </button>
        {open === key ? (
          <div className={styles.source}>
            <blockquote>{r.citation.quote}</blockquote>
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

function Record() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <div className={styles.panel}>
      <p className={styles.intro}>
        Every recorded step, refusal, reason and check is kept in a tamper-evident record for each case. Download it with a page that checks it on your own
        computer, without a network.
      </p>
      <div>
        <Button
          appearance="primary"
          isLoading={busy}
          onClick={async () => {
            setBusy(true);
            setError(null);
            try {
              const r = await call<{ entries: AuditEntry[]; exportedAt: string }>('auditExport');
              download('fair-hearing-record.html', verifyPage(r.entries, r.exportedAt), 'text/html');
            } catch (e) {
              setError(e instanceof Error ? e.message : 'The record could not be downloaded.');
            } finally {
              setBusy(false);
            }
          }}
        >
          Download the record
        </Button>
      </div>
      {error ? (
        <SectionMessage appearance="error">
          <p>{error}</p>
        </SectionMessage>
      ) : null}
    </div>
  );
}
