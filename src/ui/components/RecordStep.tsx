import { useState, type FormEvent } from 'react';
import Button from '@atlaskit/button/new';
import { Checkbox } from '@atlaskit/checkbox';
import { DatePicker } from '@atlaskit/datetime-picker';
import Select from '@atlaskit/select';
import SectionMessage from '@atlaskit/section-message';
import Textfield from '@atlaskit/textfield';
import type { CaseFacts, EventKind, Outcome, ProcEvent, StationId } from '../../engine/types';
import { recordLabel } from '../plainWords';
import styles from './RecordStep.module.css';

interface Props {
  station: StationId;
  facts: CaseFacts;
  today: string;
  onSave: (events: Partial<ProcEvent>[]) => Promise<void>;
  onCancel: () => void;
}

const simpleKind: Partial<Record<StationId, EventKind>> = {
  concern: 'concern_raised',
  fact_finding: 'investigation',
  appeal_offered: 'appeal_offered',
  appeal_outcome: 'appeal_outcome_sent',
  grievance_raised: 'grievance_raised',
  grievance_meeting: 'grievance_meeting',
};

/** What HR confirms, in the Code's terms, when it records a step that has no letter checklist of its own. */
export const statement: Partial<Record<StationId, string>> = {
  concern: 'The concern was raised with the employee or with HR on this date.',
  fact_finding: 'The facts were looked into before deciding whether there is a case to answer.',
  appeal_offered: 'The outcome letter gave the reasons and told the employee they can appeal, how and by when.',
  appeal_outcome: 'The appeal result was sent to the employee in writing.',
  grievance_raised: 'The grievance was given to a manager it is not about.',
  grievance_meeting: 'A grievance meeting was held, and the employee could bring a colleague or union rep.',
};

const disciplinaryOutcomes: { label: string; value: Outcome }[] = [
  { label: 'No action', value: 'no_action' },
  { label: 'Written warning', value: 'warning' },
  { label: 'Final written warning', value: 'final_warning' },
  { label: 'Dismissal', value: 'dismissal' },
];
const appealStages: { label: string; value: 'lodged' | 'arranged' | 'heard' }[] = [
  { label: 'The employee appealed', value: 'lodged' },
  { label: 'An appeal meeting was arranged', value: 'arranged' },
  { label: 'The appeal meeting took place', value: 'heard' },
];
const grievanceOutcomes: { label: string; value: Outcome }[] = [
  { label: 'Upheld', value: 'grievance_upheld' },
  { label: 'Not upheld, in whole or part', value: 'grievance_rejected' },
];

/** A short form that records one dated step. Nothing free-text about the case itself is stored. */
export function RecordStep({ station, facts, today, onSave, onCancel }: Props) {
  const [on, setOn] = useState(today);
  const [meetingOn, setMeetingOn] = useState('');
  const [meetingTime, setMeetingTime] = useState('');
  const [meetingPlace, setMeetingPlace] = useState('');
  // Nothing starts ticked: HR ticks what the letter actually said, and each tick goes into the record with their name.
  const [notice, setNotice] = useState({ concern: false, evidence: false, timeAndVenue: false, rightToBeAccompanied: false });
  const [decision, setDecision] = useState({ inWriting: false, reasons: false, rightOfAppeal: false });
  const [outcome, setOutcome] = useState<Outcome>(facts.caseType === 'grievance' ? 'grievance_rejected' : 'warning');
  const [absent, setAbsent] = useState(false);
  type AppealStage = 'lodged' | 'arranged' | 'heard';
  const [appealStage, setAppealStage] = useState<AppealStage>(facts.events.some((e) => e.kind === 'appeal_lodged') ? 'arranged' : 'lodged');
  const [confirmed, setConfirmed] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const officer = facts.parties.find((p) => p.role === 'appeal_officer')?.id;

  const build = (): Partial<ProcEvent>[] => {
    switch (station) {
      case 'written_notice':
        return [{ kind: 'notice_sent', on, notice }, ...(meetingOn ? [{ kind: 'hearing_proposed' as const, on, meetingOn, ...(meetingTime ? { meetingTime } : {}), ...(meetingPlace ? { meetingPlace } : {}) }] : [])];
      case 'hearing':
        return [absent ? { kind: 'employee_absent', on } : { kind: 'hearing_held', on }];
      case 'decision':
        return [{ kind: 'decision_sent', on, outcome, decision }];
      case 'grievance_decision':
        return [{ kind: 'grievance_outcome_sent', on, outcome, decision: { inWriting: decision.inWriting, rightOfAppeal: decision.rightOfAppeal } }];
      case 'appeal_heard':
        if (appealStage === 'lodged') return [{ kind: 'appeal_lodged', on }];
        if (appealStage === 'arranged') return meetingOn ? [{ kind: 'hearing_proposed', on, meetingOn, ...(meetingTime ? { meetingTime } : {}), ...(meetingPlace ? { meetingPlace } : {}) }] : [];
        return [{ kind: 'appeal_heard', on, ...(officer ? { by: officer } : {}) }];
      default: {
        const kind = simpleKind[station];
        return kind ? [{ kind, on, ...(statement[station] ? { note: `Confirmed: ${statement[station]}` } : {}) }] : [];
      }
    }
  };

  const submit = async (ev: FormEvent) => {
    ev.preventDefault();
    if (!on) return setError('Choose the date it happened.');
    if (on > today) return setError('That date is in the future. Record a step once it has happened.');
    if (statement[station] && !confirmed) return setError('Tick the statement to confirm what happened. It is kept in the case record with your name.');
    if (station === 'appeal_heard' && appealStage === 'arranged' && !meetingOn) return setError('Choose the date of the appeal meeting.');
    setSaving(true);
    setError(null);
    try {
      await onSave(build());
    } catch (err) {
      setError(err instanceof Error ? err.message : 'The step could not be saved. Try again.');
      setSaving(false);
    }
  };

  const box = (label: string, value: boolean, set: (v: boolean) => void) => (
    <Checkbox label={label} isChecked={value} onChange={(e) => set(e.target.checked)} />
  );
  const dateId = `on-${station}`;

  return (
    <form className={styles.form} onSubmit={submit} aria-label={recordLabel[station]}>
      {station === 'appeal_heard' ? (
        <div className={styles.field}>
          <label htmlFor={`stage-${station}`}>What happened?</label>
          <Select
            inputId={`stage-${station}`}
            options={appealStages}
            value={appealStages.find((o) => o.value === appealStage)}
            onChange={(o) => {
              if (o) setAppealStage(o.value);
            }}
          />
        </div>
      ) : null}
      <div className={styles.row}>
        <div className={styles.field}>
          <label htmlFor={dateId}>{station === 'written_notice' || station === 'decision' ? 'Date sent' : 'Date'}</label>
          <DatePicker id={dateId} value={on} maxDate={today} onChange={setOn} locale="en-GB" dateFormat="ddd D MMM YYYY" placeholder="Choose a date" />
        </div>
        {station === 'written_notice' || (station === 'appeal_heard' && appealStage === 'arranged') ? (
          <div className={styles.field}>
            <label htmlFor={`meeting-${station}`}>{station === 'written_notice' ? 'Meeting date in the letter' : 'Appeal meeting date'}</label>
            <DatePicker id={`meeting-${station}`} value={meetingOn} onChange={setMeetingOn} locale="en-GB" dateFormat="ddd D MMM YYYY" placeholder="Choose a date" />
          </div>
        ) : null}
        {station === 'written_notice' || (station === 'appeal_heard' && appealStage === 'arranged') ? (
          <>
            <div className={styles.field}>
              <label htmlFor={`time-${station}`}>Time</label>
              <Textfield id={`time-${station}`} value={meetingTime} placeholder="e.g. 10:00" onChange={(e) => setMeetingTime(e.currentTarget.value)} />
            </div>
            <div className={styles.field}>
              <label htmlFor={`place-${station}`}>Place</label>
              <Textfield id={`place-${station}`} value={meetingPlace} placeholder="e.g. Meeting room 2, Head Office" onChange={(e) => setMeetingPlace(e.currentTarget.value)} />
            </div>
          </>
        ) : null}
        {station === 'decision' || station === 'grievance_decision' ? (
          <div className={styles.field}>
            <label htmlFor={`outcome-${station}`}>Outcome</label>
            <Select
              inputId={`outcome-${station}`}
              options={station === 'decision' ? disciplinaryOutcomes : grievanceOutcomes}
              value={[...disciplinaryOutcomes, ...grievanceOutcomes].find((o) => o.value === outcome)}
              onChange={(o) => o && setOutcome(o.value)}
            />
          </div>
        ) : null}
      </div>
      {station === 'written_notice' ? (
        <fieldset className={styles.checks}>
          <legend>Tick what the letter says</legend>
          {box('explains the concern and what could happen', notice.concern, (v) => setNotice({ ...notice, concern: v }))}
          {box('includes copies of the evidence', notice.evidence, (v) => setNotice({ ...notice, evidence: v }))}
          {box('gives the time and place of the meeting', notice.timeAndVenue, (v) => setNotice({ ...notice, timeAndVenue: v }))}
          {box('says they can bring a colleague or union rep', notice.rightToBeAccompanied, (v) => setNotice({ ...notice, rightToBeAccompanied: v }))}
        </fieldset>
      ) : null}
      {station === 'hearing' ? box("The employee didn't come (record each missed meeting)", absent, setAbsent) : null}
      {station === 'decision' || station === 'grievance_decision' ? (
        <fieldset className={styles.checks}>
          <legend>Tick what the letter says</legend>
          {box('was sent in writing', decision.inWriting, (v) => setDecision({ ...decision, inWriting: v }))}
          {station === 'decision' ? box('gives the reasons', decision.reasons, (v) => setDecision({ ...decision, reasons: v })) : null}
          {box('tells them how to appeal', decision.rightOfAppeal, (v) => setDecision({ ...decision, rightOfAppeal: v }))}
        </fieldset>
      ) : null}
      {statement[station] ? (
        <fieldset className={styles.checks}>
          <legend>You confirm</legend>
          <Checkbox label={statement[station]} isChecked={confirmed} isRequired onChange={(e) => setConfirmed(e.target.checked)} />
        </fieldset>
      ) : null}
      <p className={styles.kept}>Kept in the case's tamper-evident record with your name and the time.</p>
      {error ? (
        <SectionMessage appearance="error">
          <p>{error}</p>
        </SectionMessage>
      ) : null}
      <div className={styles.actions}>
        <Button appearance="primary" type="submit" isLoading={saving} isDisabled={Boolean(statement[station]) && !confirmed}>
          Save
        </Button>
        <Button appearance="subtle" onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </form>
  );
}
