import { useCallback, useEffect, useState } from 'react';
import Button from '@atlaskit/button/new';
import Heading from '@atlaskit/heading';
import SectionMessage from '@atlaskit/section-message';
import Select from '@atlaskit/select';
import Spinner from '@atlaskit/spinner';
import { formatDay, nationLabel, workingDaysBetween } from '../../engine/calendar/workingDays';
import { getRuleSet } from '../../engine/ruleSets';
import type { AuditEntry } from '../../engine/auditChain';
import type { CaseType, Evaluation, Nation, ProcEvent, Rule, RuleSetId, StationId } from '../../engine/types';
import { call, openInNewTab, watchCase } from '../bridge';
import { AppealManager } from '../components/AppealManager';
import { BothSides } from '../components/BothSides';
import { StatusStamp, type CaseState } from '../components/StatusStamp';
import { ClockIcon, DownloadIcon, EyeOpenIcon, SettingsIcon } from '../icons';
import { RecordStep } from '../components/RecordStep';
import { StepList, type StepItem } from '../components/StepList';
import { Track } from '../components/Track';
import { WhyPanel } from '../components/WhyPanel';
import { nextWords, prepNote, problemFor, recordLabel, stepLabel, warningFor } from '../plainWords';
import type { CaseView } from '../types';
import { download, verifyPage } from '../verifyExport';
import styles from './Panel.module.css';

const recordable = new Set<StationId>(Object.keys(recordLabel) as StationId[]);

interface Headline {
  tone: 'blocked' | 'next' | 'closed' | 'na';
  /** The hero line. */
  hero: string;
  /** The date the blocking failure happened, for "Blocked since". */
  since?: string | null;
  title: string;
  body: string | null;
  action: StationId | null;
  rule: Rule | null;
}

/** What the headline says, and which step its one button records. */
function headline(e: Evaluation, rules: Rule[]): Headline {
  if (!e.applies) return { tone: 'na', hero: "The Acas Code doesn't cover this case", title: e.notApplicableReason?.replace(/ \(¶\d+\)/, '') ?? "The Acas Code doesn't apply to this case.", body: null, action: null, rule: null };
  const held = e.breaches.find((b) => rules.find((r) => r.id === b.ruleId)?.severity === 'refuse');
  if (held) {
    const rule = rules.find((r) => r.id === held.ruleId) ?? null;
    const p = problemFor(held);
    const station = rule?.station ?? null;
    const action = station && rule?.kind !== 'independence' && station !== 'grievance_raised' ? station : null;
    const gate = rule?.station === 'appeal_heard' || rule?.station === 'appeal_outcome' ? 'close' : 'move to an outcome';
    return { tone: 'blocked', hero: `This case can't ${gate} yet`, title: p.problem, body: p.fix, action, rule, since: held.on };
  }
  if (e.status === 'closed') return { tone: 'closed', hero: 'This case is closed', title: 'Every step is on record.', body: null, action: null, rule: null };
  const due = e.stations.find((s) => s.state === 'due');
  if (!due) return { tone: 'next', hero: 'Nothing is due right now', title: 'Every step so far is on record.', body: null, action: null, rule: null };
  const rule = rules.find((r) => r.station === due.id && r.severity === 'refuse') ?? rules.find((r) => r.station === due.id) ?? null;
  const nextLine = `Next: ${nextWords[due.id]}`;
  return {
    tone: 'next',
    hero: e.nextDate ? `${nextLine}, ${formatDay(e.nextDate, false)}` : nextLine,
    title: rule ? `${rule.next.replace(/\.$/, '')}.` : stepLabel[due.id],
    body: null,
    action: recordable.has(due.id) ? due.id : null,
    rule,
  };
}


/** Warnings (rules that don't block) per step, in plain words. */
function warningsByStation(e: Evaluation, rules: Rule[]): Map<StationId, string> {
  const out = new Map<StationId, string>();
  for (const b of e.breaches) {
    const rule = rules.find((r) => r.id === b.ruleId);
    if (!rule || rule.severity !== 'warn') continue;
    const words = warningFor(rule.id);
    if (words && !out.has(rule.station)) out.set(rule.station, words);
  }
  return out;
}

export function ProcedurePanel() {
  const [view, setView] = useState<CaseView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [recording, setRecording] = useState<StationId | null>(null);
  const [guardNote, setGuardNote] = useState<string | null>(null);
  const [settingsError, setSettingsError] = useState<string | null>(null);
  const [saveNote, setSaveNote] = useState<string | null>(null);
  const [why, setWhy] = useState(false);
  const [bothSides, setBothSides] = useState(false);
  const [settings, setSettings] = useState(false);
  const [liveNote, setLiveNote] = useState('');
  const [showSteps, setShowSteps] = useState(false);

  const load = useCallback(async () => {
    try {
      setView(await call<CaseView>('getCase'));
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not read the case.');
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);
  useEffect(() => {
    if (!view?.channel) return;
    return watchCase(view.channel, () => {
      setLiveNote('Updated just now');
      void load();
    });
  }, [view?.channel, load]);

  if (error)
    return (
      <div className={styles.panel}>
        <SectionMessage appearance="error" title="Fair Hearing couldn't load this case">
          <p>{error}</p>
          <Button onClick={() => void load()}>Try again</Button>
        </SectionMessage>
      </div>
    );
  if (!view)
    return (
      <div className={styles.loading}>
        <Spinner size="medium" label="Loading the case" />
      </div>
    );
  if (!view.stored || !view.evaluation) {
    return (
      <StartCase
        onStart={async (p) => {
          const v = await call<CaseView & { guard?: { attached: boolean; note: string | null } | null }>('startCase', p);
          // tracked, but Jira's own check isn't on this space's workflow: say so, the panel's promise depends on it
          if (!v.guard?.attached) setGuardNote(v.guard?.note ?? 'Jira will not refuse a missing step on this case until a project administrator opens it once, which puts the check on the workflow.');
          setView(v);
        }}
      />
    );
  }

  const { facts, meta } = view.stored;
  const e = view.evaluation;
  const ruleSet = getRuleSet(facts.ruleSetId);
  const rules = ruleSet.rules.filter((r) => r.caseTypes.includes(facts.caseType));
  const officer = facts.parties.find((p) => p.role === 'appeal_officer') ?? null;
  const h = headline(e, rules);
  const firstReason = view.appealCheck?.reasons[0];
  if (h.tone === 'blocked' && h.rule?.kind === 'independence' && officer && firstReason) {
    const isYou = Boolean(officer.accountId && officer.accountId === view.viewer);
    const who = isYou ? 'You' : officer.label;
    const when = firstReason.on ? ` on ${formatDay(firstReason.on, false)}` : '';
    h.title = `${who} ${firstReason.what}${when}, so ${isYou ? "you shouldn't" : "they shouldn't"} hear the appeal.`;
    h.hero = "This appeal needs someone who wasn't involved";
  }
  const appealRule = rules.find((r) => r.id.endsWith('appeal-independent'));
  const overridden = e.results.some((r) => r.verdict === 'overridden' && r.ruleId === appealRule?.id);
  // The appeal manager matters once an appeal has been offered or asked for, not while the right of appeal is still missing.
  const appealRelevant =
    facts.events.some((ev) => ev.kind === 'appeal_offered' || ev.kind === 'appeal_lodged' || ((ev.kind === 'decision_sent' || ev.kind === 'grievance_outcome_sent') && ev.decision?.rightOfAppeal === true)) ||
    Boolean(officer);

  const warned = warningsByStation(e, rules);
  const steps: StepItem[] = e.stations.map((s) => ({
    id: s.id,
    label: stepLabel[s.id],
    state: s.state,
    on: s.on,
    note: s.state === 'waiting' && s.note ? s.note.replace(/\.$/, '') : s.id === 'hearing' && s.state === 'done' ? prepNote(e.stations, facts.nation) : null,
    warning: warned.get(s.id) ?? null,
  }));

  const save = async (events: (Partial<ProcEvent> & { byAccountId?: string })[]) => {
    setSaveNote(null);
    let latest = view;
    // several events from one form (an invitation and its meeting date): if a later one fails, say what was saved,
    // so a retry doesn't record the first one twice
    for (const [i, ev] of events.entries()) {
      try {
        latest = await call<CaseView>('recordEvent', { event: ev });
      } catch (err) {
        if (i === 0) throw err;
        setView(latest);
        setRecording(null);
        setSaveNote(`The first part was saved; the rest wasn't (${err instanceof Error ? err.message : 'try again'}). Record the meeting date on its own.`);
        return;
      }
    }
    setRecording(null);
    setView(latest);
  };
  const exportRecord = async () => {
    const r = await call<{ entries: AuditEntry[]; exportedAt: string }>('auditExport');
    download(`fair-hearing-${meta.issueKey}-record.html`, verifyPage(r.entries, r.exportedAt), 'text/html');
  };
  const state: CaseState = h.tone === 'blocked' ? 'blocked' : h.tone === 'closed' ? 'closed' : h.tone === 'na' ? 'not_covered' : 'on_track';
  const asOf = view.asOf ?? e.asOf;
  const timeLine =
    h.tone === 'blocked' && h.since
      ? `Blocked since ${formatDay(h.since, false)}, ${Math.max(0, workingDaysBetween(h.since, asOf, facts.nation))} working days`
      : e.nextDate
        ? `Date to keep: ${formatDay(e.nextDate)}`
        : (() => {
            const due = e.stations.find((x) => x.state === 'due');
            return due?.elapsedWorkingDays !== undefined ? `${due.elapsedWorkingDays} working days since the last step` : null;
          })();

  return (
    <div className={styles.panel}>
      {saveNote ? (
        <SectionMessage appearance="warning">
          <p>{saveNote}</p>
        </SectionMessage>
      ) : null}
      {guardNote ? (
        <SectionMessage appearance="warning" title="Jira isn't checking this case yet">
          <p>{guardNote}</p>
        </SectionMessage>
      ) : null}
      <section className={`${styles.status} ${h.tone === 'blocked' ? styles.statusBlocked : ''}`} aria-labelledby="fh-headline">
        <div className={styles.statusTop}>
          <StatusStamp state={state} />
          <span className={styles.caseKind}>{facts.caseType === 'disciplinary' ? 'Disciplinary' : 'Grievance'} procedure</span>
          {timeLine ? (
            <span className={styles.time}>
              <ClockIcon label="" size="small" color="currentColor" />
              {timeLine}
            </span>
          ) : null}
        </div>
        <Heading size="large" as="h2" id="fh-headline">
          {h.hero}
        </Heading>
        <p className={styles.lead}>{h.title}</p>
        {h.body ? <p className={styles.body}>{h.body}</p> : null}
        <div className={styles.actions}>
          {h.action && recording !== h.action ? (
            <Button appearance="primary" onClick={() => setRecording(h.action)}>
              {recordLabel[h.action]}
            </Button>
          ) : null}
          {h.tone === 'blocked' && h.rule?.kind === 'independence' ? (
            <Button appearance="primary" onClick={() => document.getElementById('appeal-search')?.focus()}>
              Choose another appeal manager
            </Button>
          ) : null}
          {h.rule && recording !== h.action ? (
            <Button appearance="subtle" onClick={() => setWhy(!why)} aria-expanded={why}>
              {why ? 'Hide why' : 'Why?'}
            </Button>
          ) : null}
        </div>
        {why && h.rule ? <WhyPanel rule={h.rule} /> : null}
        {h.action && recording === h.action ? <RecordStep station={h.action} facts={facts} today={view.asOf ?? ''} onSave={save} onCancel={() => setRecording(null)} /> : null}
        <div className={styles.track}>
          <Track stops={e.stations.map((x) => ({ id: x.id, state: x.state, on: x.on }))} />
        </div>
        <p className={styles.live} aria-live="polite">
          {liveNote}
        </p>
      </section>

      {showSteps || (recording && recording !== h.action) ? (
        <section className={styles.section} aria-labelledby="fh-steps">
        <Heading size="xsmall" as="h3" id="fh-steps">
          Steps and dates
        </Heading>
        <StepList
          collapseDone
          steps={steps}
          side={(s) =>
            recordable.has(s.id) && (s.state === 'due' || s.state === 'missed') && !(s.state === 'missed' && h.rule?.kind === 'independence') && s.id !== h.action && recording !== s.id ? (
              <Button appearance="subtle" spacing="compact" onClick={() => setRecording(s.id)} aria-label={recordLabel[s.id]}>
                Record
              </Button>
            ) : null
          }
          below={(s) =>
            recording === s.id && s.id !== h.action ? <RecordStep station={s.id} facts={facts} today={view.asOf ?? ''} onSave={save} onCancel={() => setRecording(null)} /> : null
          }
        />
      </section>

      ) : null}
      {appealRelevant ? (
        <section className={styles.section} aria-labelledby="fh-appeal">
          <Heading size="xsmall" as="h3" id="fh-appeal">
            Who will hear an appeal
          </Heading>
          <AppealManager
            officer={officer}
            check={view.appealCheck}
            playMode={Boolean(meta.playAccount)}
            viewer={view.viewer ?? null}
            overridden={overridden}
            exception={facts.overrides?.find((o) => o.ruleId === appealRule?.id) ?? null}
            quiet={h.rule?.kind === 'independence'}
            onChoose={async (person) => setView(await call<CaseView>('setParty', { role: 'appeal_officer', accountId: person.accountId, label: person.label }))}
            onOverride={async (reason) => {
              if (appealRule) setView(await call<CaseView>('addOverride', { ruleId: appealRule.id, reason }));
            }}
          />
        </section>
      ) : null}

      {bothSides ? (
        <section className={styles.section} aria-labelledby="fh-both">
          <Heading size="xsmall" as="h3" id="fh-both">
            What the employee sees
          </Heading>
          <BothSides facts={facts} evaluation={e} asOf={view.asOf ?? e.asOf} />
          <div>
            <Button
              appearance="subtle"
              onClick={async () => {
                const r = await call<{ url: string | null }>('portalLink');
                if (r.url) await openInNewTab(r.url);
              }}
            >
              Open the employee's page in the portal
            </Button>
          </div>
        </section>
      ) : null}

      {settings ? (
        <section className={styles.section} aria-labelledby="fh-settings">
          <Heading size="xsmall" as="h3" id="fh-settings">
            Case settings
          </Heading>
          <div className={styles.settings}>
            <div className={styles.field}>
              <label htmlFor="fh-nation">Where the employee works (sets bank holidays)</label>
              <Select
                inputId="fh-nation"
                options={(['england-and-wales', 'scotland'] as Nation[]).map((n) => ({ label: nationLabel[n], value: n }))}
                value={{ label: nationLabel[facts.nation], value: facts.nation }}
                onChange={async (o) => {
                  if (!o) return;
                  setSettingsError(null);
                  try {
                    setView(await call<CaseView>('updateCase', { nation: o.value }));
                  } catch (err) {
                    setSettingsError(err instanceof Error ? err.message : 'That change could not be saved.');
                  }
                }}
              />
            </div>
            <div className={styles.field}>
              <label htmlFor="fh-rules">Rules</label>
              <Select
                inputId="fh-rules"
                options={[
                  { label: 'Acas Code 2015 (in force)', value: 'UK-ACAS-DG-2015' as RuleSetId },
                  { label: 'Draft Acas Code 2026 (preview)', value: 'UK-ACAS-DG-2026-DRAFT' as RuleSetId },
                ]}
                value={facts.ruleSetId === 'UK-ACAS-DG-2015' ? { label: 'Acas Code 2015 (in force)', value: facts.ruleSetId } : { label: 'Draft Acas Code 2026 (preview)', value: facts.ruleSetId }}
                onChange={async (o) => {
                  if (!o) return;
                  setSettingsError(null);
                  try {
                    setView(await call<CaseView>('updateCase', { ruleSetId: o.value }));
                  } catch (err) {
                    setSettingsError(err instanceof Error ? err.message : 'That change could not be saved.');
                  }
                }}
              />
            </div>
          </div>
          {settingsError ? (
            <SectionMessage appearance="error">
              <p>{settingsError}</p>
            </SectionMessage>
          ) : null}
        </section>
      ) : null}

      <footer className={styles.footer}>
        <Button appearance="subtle" iconBefore={ClockIcon} onClick={() => setShowSteps(!showSteps)} aria-expanded={showSteps}>
          {showSteps ? 'Hide steps and dates' : 'Steps and dates'}
        </Button>
        <Button appearance="subtle" iconBefore={EyeOpenIcon} onClick={() => setBothSides(!bothSides)} aria-expanded={bothSides}>
          {bothSides ? 'Hide the employee view' : 'Employee view'}
        </Button>
        <Button appearance="subtle" iconBefore={SettingsIcon} onClick={() => setSettings(!settings)} aria-expanded={settings}>
          Case settings
        </Button>
        <Button appearance="subtle" iconBefore={DownloadIcon} onClick={() => void exportRecord()}>
          Download record
        </Button>
      </footer>
    </div>
  );
}

function StartCase({ onStart }: { onStart: (p: { caseType: CaseType; nation: Nation; ruleSetId: RuleSetId }) => Promise<void> }) {
  const [caseType, setCaseType] = useState<CaseType>('disciplinary');
  const [nation, setNation] = useState<Nation>('england-and-wales');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    call<{ nation: Nation }>('getDefaults')
      .then((d) => setNation(d.nation))
      .catch(() => undefined);
  }, []);
  return (
    <div className={styles.panel}>
      <section className={styles.status} aria-labelledby="fh-start">
        <Heading size="large" as="h2" id="fh-start">
          Keep this case on a fair procedure
        </Heading>
        <p className={styles.body}>
          You'll get a checklist of the steps the Acas Code asks for. Each step is checked as you record it, and Jira won't let the case reach an outcome
          while one is missing.
        </p>
        <div className={styles.track} aria-hidden="true">
          <Track
            showDates={false}
            stops={(caseType === 'disciplinary'
              ? (['concern', 'fact_finding', 'written_notice', 'hearing', 'decision', 'appeal_offered', 'appeal_heard', 'appeal_outcome'] as StationId[])
              : (['grievance_raised', 'grievance_meeting', 'grievance_decision', 'appeal_offered', 'appeal_heard', 'appeal_outcome'] as StationId[])
            ).map((id, n) => ({ id, state: n === 0 ? 'due' : 'waiting', on: null }))}
          />
        </div>
        <div className={styles.settings}>
          <div className={styles.field}>
            <label htmlFor="fh-type">Type of case</label>
            <Select
              inputId="fh-type"
              options={[
                { label: 'Disciplinary', value: 'disciplinary' as CaseType },
                { label: 'Grievance', value: 'grievance' as CaseType },
              ]}
              value={caseType === 'disciplinary' ? { label: 'Disciplinary', value: caseType } : { label: 'Grievance', value: caseType }}
              onChange={(o) => {
                if (o) setCaseType(o.value);
              }}
            />
          </div>
          <div className={styles.field}>
            <label htmlFor="fh-where">Where the employee works</label>
            <Select
              inputId="fh-where"
              options={(['england-and-wales', 'scotland'] as Nation[]).map((n) => ({ label: nationLabel[n], value: n }))}
              value={{ label: nationLabel[nation], value: nation }}
              onChange={(o) => {
                if (o) setNation(o.value);
              }}
            />
          </div>
        </div>
        <div className={styles.actions}>
          <Button
            appearance="primary"
            isLoading={busy}
            onClick={async () => {
              setBusy(true);
              setError(null);
              try {
                await onStart({ caseType, nation, ruleSetId: 'UK-ACAS-DG-2015' });
              } catch (err) {
                setError(err instanceof Error ? err.message : 'The case could not be started. Try again.');
              } finally {
                setBusy(false);
              }
            }}
          >
            Start tracking this case
          </Button>
        </div>
        {error ? (
          <SectionMessage appearance="error">
            <p>{error}</p>
          </SectionMessage>
        ) : null}
      </section>
    </div>
  );
}
