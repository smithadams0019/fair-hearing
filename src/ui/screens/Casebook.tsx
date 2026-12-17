import { useCallback, useEffect, useMemo, useState } from 'react';
import Button from '@atlaskit/button/new';
import Heading from '@atlaskit/heading';
import Lozenge from '@atlaskit/lozenge';
import SectionMessage, { SectionMessageAction } from '@atlaskit/section-message';
import Spinner from '@atlaskit/spinner';
import Tabs, { Tab, TabList, TabPanel } from '@atlaskit/tabs';
import { casebook } from '../../casebook/index';
import type { CasebookEntry } from '../../casebook/casebookTypes';
import { formatDay } from '../../engine/calendar/workingDays';
import { replayFrames } from '../../engine/replay';
import { findRule } from '../../engine/ruleSets';
import type { RuleResult, StationId } from '../../engine/types';
import { call, openInJira } from '../bridge';
import { StatusStamp } from '../components/StatusStamp';
import { StepList } from '../components/StepList';
import { Track, type TrackStop } from '../components/Track';
import { WhyPanel } from '../components/WhyPanel';
import { nextWords, prepNote, problemFor, shortLabel, stepLabel, warningFor } from '../plainWords';
import { ScoreCard } from './ScoreCard';
import styles from './Casebook.module.css';

interface CaseRow {
  key: string;
  summary: string;
  caseType: 'disciplinary' | 'grievance';
  state: 'blocked' | 'on_track' | 'closed' | 'not_covered';
  blockedRuleId: string | null;
  blockedOn: string | null;
  nextStation: StationId | null;
  nextDate: string | null;
  stops?: TrackStop[];
}

interface Opened {
  issueKey: string;
  projectKey: string;
  projectCreated: boolean;
  guard: { attached: boolean; transitions: string[]; note: string | null };
  status?: string | null;
  replayId?: string;
}

function useOpenCase() {
  const [opening, setOpening] = useState<string | null>(null);
  const [opened, setOpened] = useState<Opened | null>(null);
  const [error, setError] = useState<string | null>(null);
  const open = async (replayId: string) => {
    setOpening(replayId);
    setError(null);
    try {
      setOpened({ ...(await call<Opened>('openAsCase', { replayId })), replayId });
    } catch (e) {
      setError(e instanceof Error ? e.message : 'The case could not be created.');
    } finally {
      setOpening(null);
    }
  };
  return { opening, opened, error, open };
}

/** The app's home: the customer's own cases first; published tribunal cases to learn from second. */
/** Where a case stands on its track, in words: the step it is at, and how far along. */
function trackWords(stops: TrackStop[]): string {
  const shown = stops.filter((s) => s.state !== 'not_applicable');
  const at = shown.findIndex((s) => s.state === 'due' || s.state === 'missed');
  if (at < 0) return shown.every((s) => s.state === 'done') ? 'Every step done' : '';
  return `${shortLabel[shown[at]!.id]} · step ${at + 1} of ${shown.length}`;
}

export function Casebook() {
  const [tab, setTab] = useState(0);
  const openCase = useOpenCase();
  return (
    <div className={styles.page}>
      <header className={styles.header}>
        <span className={styles.brand} aria-hidden="true">
          ¶
        </span>
        <div>
          <Heading size="large" as="h1">
            Fair Hearing
          </Heading>
          <p className={styles.lede}>Disciplinary and grievance cases, kept to a fair procedure.</p>
        </div>
      </header>
      <OpenResult {...openCase} />
      <Tabs id="fh-home-tabs" selected={tab} onChange={setTab}>
        <TabList>
          <Tab>Your cases</Tab>
          <Tab>Learn from tribunal cases</Tab>
        </TabList>
        <TabPanel>
          <YourCases onTry={() => first && void openCase.open(first.id)} trying={openCase.opening !== null} onLearn={() => setTab(1)} refresh={openCase.opened} />
        </TabPanel>
        <TabPanel>
          <Replays onOpen={(id) => void openCase.open(id)} opening={openCase.opening} />
        </TabPanel>
      </Tabs>
      <footer className={styles.footer}>
        Contains public sector information licensed under the Open Government Licence v3.0 (employment tribunal decisions, GOV.UK). Names removed from the app's text; people
        appear by role.
      </footer>
    </div>
  );
}

// The try-it case: the cleanest replay, where the first refusal is a step the tribunal itself penalised.
const first = casebook.find((c) => c.id === 'R2') ?? casebook[0];

/** What to try on the opened case: the step its tribunal penalised decides where Jira refuses. */
function nextTry(replayId?: string): string {
  const entry = casebook.find((c) => c.id === replayId);
  const station = entry ? findRule(entry.expected.ruleId)?.station : undefined;
  if (station === 'appeal_heard') {
    return "On its panel, choose yourself as appeal manager: you investigated, so the panel says why you can't hear it, and Jira won't close the case while you hold the appeal.";
  }
  return 'Move it to Outcome Determination and Jira will stop it and say why.';
}

function OpenResult({ opened, error }: ReturnType<typeof useOpenCase>) {
  if (error)
    return (
      <SectionMessage appearance="error" title="The case couldn't be created">
        <p>{error}</p>
      </SectionMessage>
    );
  if (!opened) return null;
  return (
    <SectionMessage
      appearance="success"
      title={`${opened.issueKey} is ready in ${opened.projectKey}`}
      actions={[
        <SectionMessageAction key="go" onClick={() => void openInJira(`/browse/${opened.issueKey}`)}>
          Open {opened.issueKey}
        </SectionMessageAction>,
      ]}
    >
      <p>
        The dates are moved to today{opened.status ? ` and it is waiting in ${opened.status}` : ''}.{' '}
        {opened.guard.attached ? nextTry(opened.replayId) : opened.guard.note}
      </p>
    </SectionMessage>
  );
}

function YourCases({ onTry, trying, onLearn, refresh }: { onTry: () => void; trying: boolean; onLearn: () => void; refresh: unknown }) {
  const [rows, setRows] = useState<CaseRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(() => {
    setError(null);
    call<{ cases: CaseRow[] }>('listCases')
      .then((r) => setRows(r.cases))
      .catch((e) => setError(e instanceof Error ? e.message : 'Could not load your cases.'));
  }, []);
  // Reload when a tribunal case has just been opened in the HR space, so it shows in the list straight away.
  useEffect(load, [load, refresh]);

  if (error)
    return (
      <div className={styles.tabBody}>
        <SectionMessage appearance="error" title="Your cases couldn't be loaded" actions={[<SectionMessageAction key="r" onClick={load}>Try again</SectionMessageAction>]}>
          <p>{error}</p>
        </SectionMessage>
      </div>
    );
  if (!rows)
    return (
      <div className={styles.loading}>
        <Spinner size="medium" label="Loading your cases" />
      </div>
    );
  const open = rows.filter((r) => r.state !== 'closed');
  const blocked = rows.filter((r) => r.state === 'blocked').length;
  const closed = rows.length - open.length;
  const firstBlocked = rows.find((r) => r.state === 'blocked');

  if (!rows.length)
    return (
      <div className={styles.tabBody}>
        <section className={styles.welcome} aria-labelledby="fh-welcome">
          <Heading size="medium" as="h2" id="fh-welcome">
            No cases tracked yet
          </Heading>
          <p className={styles.p}>
            Open any disciplinary or grievance case in your HR space and choose <strong>Start tracking this case</strong> in its Fair Hearing panel. Fair Hearing adds its check to that space's case workflow, then each
            step is checked as it happens, and Jira stops a tracked case moving on when a step is missing.
          </p>
          <div className={styles.welcomeTrack} aria-hidden="true">
            <Track
              stops={(['concern', 'fact_finding', 'written_notice', 'hearing', 'decision', 'appeal_offered', 'appeal_heard', 'appeal_outcome'] as StationId[]).map((id, n) => ({
                id,
                state: n === 0 ? 'due' : 'waiting',
                on: null,
              }))}
              showDates={false}
            />
            <p className={styles.welcomeCaption}>The steps Fair Hearing checks on every disciplinary case, in the Code's order.</p>
          </div>
          <p className={styles.p}>Want to see it first? We can rebuild a published tribunal case in a new HR space on this site.</p>
          <div className={styles.actions}>
            <Button appearance="primary" isLoading={trying} onClick={onTry}>
              Try it on a tribunal case
            </Button>
            <Button appearance="subtle" onClick={onLearn}>
              See how it works
            </Button>
          </div>
        </section>
      </div>
    );

  return (
    <div className={styles.tabBody}>
      {firstBlocked ? (
        <section className={styles.hero} aria-labelledby="fh-hero">
          <Heading size="medium" as="h2" id="fh-hero">
            {blocked === 1 ? blockedTitle(firstBlocked) : `${blocked} cases are blocked`}
          </Heading>
          {/* the row below says what's wrong; the banner says what to do about it */}
          <p className={styles.heroLine}>
            {blocked === 1 && firstBlocked.blockedRuleId
              ? problemFor({ ruleId: firstBlocked.blockedRuleId, verdict: 'breached', reason: '', on: firstBlocked.blockedOn } as RuleResult).fix
              : rowLine(firstBlocked)}
          </p>
          <div>
            <Button appearance="primary" onClick={() => void openInJira(`/browse/${firstBlocked.key}`)}>
              Open {firstBlocked.key}
            </Button>
          </div>
        </section>
      ) : null}
      <div className={styles.summary}>
        <Heading size={firstBlocked ? 'small' : 'medium'} as={firstBlocked ? 'h3' : 'h2'}>
          {open.length} open {open.length === 1 ? 'case' : 'cases'}
        </Heading>
        <span className={styles.summaryLine}>
          {[blocked ? `${blocked} blocked` : '', open.length - blocked ? `${open.length - blocked} on track` : '', closed ? `${closed} closed, listed last` : ''].filter(Boolean).join(' · ')}
        </span>
      </div>
      <ul className={styles.caseList} aria-label="Cases">
        {rows.map((r) => (
          <li key={r.key} className={styles.caseRow}>
            <div className={styles.caseMain}>
              <a href={`/browse/${r.key}`} onClick={(e) => { e.preventDefault(); void openInJira(`/browse/${r.key}`); }} className={styles.caseKey}>
                {r.key}
              </a>
              <span className={styles.caseSummary}>{r.summary}</span>
              <span className={styles.caseLine}>{rowLine(r)}</span>
            </div>
            {r.stops ? (
              <div className={styles.caseTrack}>
                <Track stops={r.stops} size="mini" />
                <span className={styles.trackLabel}>{trackWords(r.stops)}</span>
              </div>
            ) : null}
            <span className={styles.caseState}>
              {r.state === 'blocked' ? (
                <Lozenge appearance="removed">Blocked</Lozenge>
              ) : r.state === 'on_track' ? (
                <Lozenge appearance="success">On track</Lozenge>
              ) : r.state === 'closed' ? (
                <Lozenge>Closed</Lozenge>
              ) : (
                <Lozenge>Not covered</Lozenge>
              )}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** What Jira will refuse, in the stage's own words: an appeal problem stops the appeal, not the outcome. */
function blockedTitle(r: CaseRow): string {
  const station = r.blockedRuleId ? findRule(r.blockedRuleId)?.station : undefined;
  return station === 'appeal_heard' || station === 'appeal_outcome' ? `${r.key}'s appeal can't go ahead yet` : `${r.key} can't move to an outcome yet`;
}

function rowLine(r: CaseRow): string {
  if (r.state === 'blocked' && r.blockedRuleId) {
    const p = problemFor({ ruleId: r.blockedRuleId, verdict: 'breached', reason: '', on: r.blockedOn } as RuleResult).problem;
    return r.blockedOn ? `${p} Since ${formatDay(r.blockedOn, false)}.` : p;
  }
  if (r.state === 'closed') return 'Every step is on record.';
  if (r.nextStation) return `Next: ${nextWords[r.nextStation]}${r.nextDate ? `, ${formatDay(r.nextDate, false)}` : ''}.`;
  return r.caseType === 'disciplinary' ? 'Disciplinary' : 'Grievance';
}

function Replays({ onOpen, opening }: { onOpen: (id: string) => void; opening: string | null }) {
  const [selected, setSelected] = useState(casebook[0]?.id ?? '');
  const entry = casebook.find((c) => c.id === selected);
  return (
    <div className={`${styles.tabBody} ${styles.layout}`}>
      <nav aria-label="Tribunal cases" className={styles.nav}>
        <p className={styles.navIntro}>Published employment tribunal cases, replayed step by step. Each opens on the day the employer took the step the tribunal penalised.</p>
        <ul>
          {casebook.map((c) => (
            <li key={c.id}>
              <button type="button" className={styles.navItem} aria-current={c.id === selected ? 'true' : undefined} onClick={() => setSelected(c.id)}>
                <span className={styles.navTitle}>{c.title}</span>
                <span className={styles.navMeta}>
                  {c.tribunal.replace(/^Employment Tribunal,?\s*/, '').replace(/^\((.*)\)$/, '$1') || 'Employment tribunal'}, {new Date(`${c.decisionDate}T00:00:00Z`).getUTCFullYear()}
                </span>
              </button>
            </li>
          ))}
        </ul>
        <ScoreCard />
      </nav>
      <div className={styles.main}>{entry ? <Replay key={entry.id} entry={entry} onOpen={() => onOpen(entry.id)} opening={opening === entry.id} /> : null}</div>
    </div>
  );
}

function Replay({ entry, onOpen, opening }: { entry: CasebookEntry; onOpen: () => void; opening: boolean }) {
  const frames = useMemo(() => replayFrames(entry.facts), [entry]);
  const expectedIndex = frames.findIndex((f) => f.on === entry.expected.refuseOn && f.refusal);
  const penalised = expectedIndex >= 0 ? expectedIndex : frames.findIndex((f) => f.refusal);
  const [i, setI] = useState(Math.max(0, penalised));
  const [why, setWhy] = useState(false);
  useEffect(() => setWhy(false), [i]);
  const frame = frames[i];
  if (!frame) return null;
  const refusedRule = frame.refusal ? findRule(frame.refusal.ruleIds[0] ?? '') : undefined;
  const refusedResult = frame.refusal ? frame.evaluation.breaches.find((b) => b.ruleId === frame.refusal?.ruleIds[0]) : undefined;
  const otherBlocks = frame.evaluation.breaches.filter((b) => b.ruleId !== refusedResult?.ruleId && findRule(b.ruleId)?.severity === 'refuse');
  const quotes = [...new Set(frame.events.map((e) => e.quote).filter((q): q is string => Boolean(q)))];
  const happened = quotes.filter((q) => !quotes.some((o) => o !== q && o.includes(q)));
  const isPenalisedDay = i === penalised;

  return (
    <article className={styles.replay}>
      <header>
        <Heading size="small" as="h3">
          {entry.title}
        </Heading>
        <p className={styles.meta}>
          Case {entry.caseNo}, decided {formatDay(entry.decisionDate)}.{' '}
          <a href={entry.url} target="_blank" rel="noreferrer">
            Read the judgment
          </a>
        </p>
      </header>

      <div className={styles.stepper}>
        <Button spacing="compact" isDisabled={i === 0} onClick={() => setI(i - 1)}>
          Earlier
        </Button>
        <span className={styles.stepperLabel} aria-live="polite">
          <strong>{formatDay(frame.on)}</strong>, day {i + 1} of {frames.length}
        </span>
        <Button spacing="compact" isDisabled={i === frames.length - 1} onClick={() => setI(i + 1)}>
          Later
        </Button>
      </div>

      <Track
        stops={frame.evaluation.stations.map((x) => ({
          id: x.id,
          state: x.state === 'due' && frame.evaluation.status === 'closed' ? 'waiting' : x.state,
          on: x.on,
          warn: frame.evaluation.breaches.some((b) => findRule(b.ruleId)?.station === x.id && findRule(b.ruleId)?.severity === 'warn'),
        }))}
      />

      {frame.refusal && refusedResult && refusedRule ? (
        <div className={styles.refusal}>
          <div className={styles.refusalHead}>
            <StatusStamp state="blocked" large />
            <Heading size="xsmall" as="h4">
              Fair Hearing would have stopped this
            </Heading>
          </div>
          <p className={styles.p}>{problemFor(refusedResult).problem}</p>
          {otherBlocks.length ? <p className={styles.p}>Also missing by then: {otherBlocks.map((b) => problemFor(b).problem.replace(/\.$/, '').toLowerCase()).join('; ')}.</p> : null}
          {isPenalisedDay && entry.upliftPct ? <p className={styles.tribunal}>The tribunal later raised the award by {entry.upliftPct}% for the employer’s failures to follow the Code, this one among them.</p> : null}
          <div>
            <Button appearance="subtle" spacing="compact" onClick={() => setWhy(!why)} aria-expanded={why}>
              {why ? 'Hide why' : 'Why?'}
            </Button>
          </div>
          {why ? (
            <>
              {isPenalisedDay ? (
                <div className={styles.quoteBox}>
                  <span className={styles.quoteLabel}>The tribunal's words</span>
                  <blockquote>{entry.findingSentence}</blockquote>
                  {entry.upliftSentence ? <blockquote>{entry.upliftSentence}</blockquote> : null}
                </div>
              ) : null}
              <WhyPanel rule={refusedRule} />
            </>
          ) : null}
        </div>
      ) : null}

      {happened.length ? (
        <details className={styles.happened}>
          <summary>What the tribunal found happened that day</summary>
          {happened.map((q, n) => (
            <blockquote key={n}>{q}</blockquote>
          ))}
        </details>
      ) : null}

      <StepList
        steps={frame.evaluation.stations.map((s) => {
          const warn = frame.evaluation.breaches.find((b) => findRule(b.ruleId)?.station === s.id && findRule(b.ruleId)?.severity === 'warn');
          return {
            id: s.id,
            label: stepLabel[s.id],
            state: s.state === 'due' && frame.evaluation.status === 'closed' ? 'waiting' : s.state,
            on: s.on,
            note: s.id === 'hearing' && s.state === 'done' ? prepNote(frame.evaluation.stations, entry.facts.nation) : null,
            warning: warn ? warningFor(warn.ruleId) : null,
          };
        })}
      />

      <div className={styles.actions}>
        <Button isLoading={opening} onClick={onOpen}>
          Open this case in my HR space
        </Button>
      </div>
    </article>
  );
}
