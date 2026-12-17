import { useCallback, useEffect, useState } from 'react';
import Button from '@atlaskit/button/new';
import { DatePicker } from '@atlaskit/datetime-picker';
import Heading from '@atlaskit/heading';
import SectionMessage from '@atlaskit/section-message';
import Spinner from '@atlaskit/spinner';
import TextArea from '@atlaskit/textarea';
import { addDays, formatDay } from '../../engine/calendar/workingDays';
import type { PortalView } from '../../engine/portalView';
import { call } from '../bridge';
import { StepList } from '../components/StepList';
import { Track } from '../components/Track';
import styles from './Portal.module.css';

interface PortalResponse {
  active: boolean;
  requestKey?: string;
  view?: PortalView;
}

/** "Your process": the employee's side. Dates and rights in plain words; never notes, findings or allegations. */
export function PortalPanel() {
  const [data, setData] = useState<PortalResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [moving, setMoving] = useState(false);
  const [alt, setAlt] = useState('');
  const [answer, setAnswer] = useState<{ inside: boolean; message: string } | null>(null);
  const [asking, setAsking] = useState(false);
  const [question, setQuestion] = useState('');
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [acked, setAcked] = useState<string | null>(null);
  // a failed action shows beside it; only a failed load replaces the page
  const [formError, setFormError] = useState<string | null>(null);
  const tryAction = async (fn: () => Promise<void>, fallback: string) => {
    if (busy) return;
    setBusy(true);
    setFormError(null);
    try {
      await fn();
    } catch (e) {
      setFormError(e instanceof Error ? e.message : fallback);
    } finally {
      setBusy(false);
    }
  };

  const load = useCallback(() => {
    call<PortalResponse>('portalView')
      .then(setData)
      .catch((e) => setError(e instanceof Error ? e.message : 'Could not load your process.'));
  }, []);
  useEffect(load, [load]);

  if (error)
    return (
      <div className={styles.portal}>
        <SectionMessage appearance="error" title="We couldn't load your process">
          <p>{error}</p>
          <Button appearance="subtle" onClick={() => { setError(null); load(); }}>
            Try again
          </Button>
        </SectionMessage>
      </div>
    );
  if (!data)
    return (
      <div className={styles.loading}>
        <Spinner size="medium" label="Loading your process" />
      </div>
    );
  if (!data.active || !data.view) return <p className={styles.portal}>Your HR team hasn't started a process on this request yet.</p>;
  const v = data.view;
  const toAck = v.stations.find((s) => s.canAcknowledge);

  const askToMove = async () => {
    if (!alt) return;
    setBusy(true);
    try {
      const r = await call<{ inside: boolean; message: string; view: PortalView }>('portalCompanion', { alternativeOn: alt });
      setAnswer(r);
      setData({ ...data, view: r.view });
      setMoving(false);
    } catch (e) {
      setFormError(e instanceof Error ? e.message : 'Your request could not be sent.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className={styles.portal}>
      {formError ? (
        <SectionMessage appearance="error">
          <p>{formError}</p>
        </SectionMessage>
      ) : null}
      <section className={styles.card} aria-labelledby="fh-your-next">
        <span className={styles.kicker}>Your next step</span>
        {v.meeting ? (
          <>
            <Heading size="large" as="h2" id="fh-your-next">
              Meeting on {formatDay(v.meeting.on, false)}
              {v.meeting.time ? `, ${v.meeting.time}` : ''}
            </Heading>
            <p className={styles.lead}>
              {v.meeting.place ? `${v.meeting.place}. ` : ''}You can bring a colleague or a union representative.
            </p>
          </>
        ) : (
          <Heading size="medium" as="h2" id="fh-your-next">
            {v.nextLine ?? 'Your process'}
          </Heading>
        )}
        <p className={styles.reassure}>This page shows your dates and your rights. Notes about the case aren't shown here.</p>
        {acked ? (
          <SectionMessage appearance="success">
            <p>Thank you. HR can see you've received the {acked}.</p>
          </SectionMessage>
        ) : null}
        {answer ? (
          <SectionMessage appearance={answer.inside ? 'success' : 'information'}>
            <p>{answer.message} Your HR team can see your request.</p>
          </SectionMessage>
        ) : null}
        <div className={styles.actions}>
          {toAck ? (
            <Button
              appearance="primary"
              isLoading={busy}
              onClick={() =>
                tryAction(async () => {
                  setData(await call<PortalResponse>('portalAcknowledge', { station: toAck.id }));
                  setAcked(toAck.id === 'written_notice' ? 'invitation' : 'letter');
                }, 'That could not be recorded. Try again.')
              }
            >
              I've received the {toAck.id === 'written_notice' ? 'invitation' : 'letter'}
            </Button>
          ) : null}
          {v.meeting && !moving && !v.meeting.postponementAsked ? (
            <Button appearance={toAck ? 'default' : 'primary'} onClick={() => setMoving(true)}>
              My companion can't make that date
            </Button>
          ) : null}
        </div>
        {v.meeting?.postponementAsked && !answer ? (
          <p className={styles.p}>
            You asked to move the meeting to <strong>{formatDay(v.meeting.postponementAsked)}</strong>. Your HR team can see your request.
          </p>
        ) : null}
        {moving && v.meeting ? (
          <div className={styles.form}>
            <p className={styles.p}>
              Suggest a time that suits you and the person coming with you. If it's on or before <strong>{formatDay(v.meeting.companionWindowEnds)}</strong>,
              your employer must move the meeting.
            </p>
            <label htmlFor="fh-alt" className={styles.label}>
              New date
            </label>
            <DatePicker id="fh-alt" value={alt} minDate={addDays(v.meeting.on, 1)} onChange={setAlt} locale="en-GB" dateFormat="ddd D MMM YYYY" placeholder="Choose a date" />
            <div className={styles.actions}>
              <Button appearance="primary" isDisabled={!alt} isLoading={busy} onClick={askToMove}>
                Ask to move the meeting
              </Button>
              <Button appearance="subtle" onClick={() => setMoving(false)}>
                Cancel
              </Button>
            </div>
          </div>
        ) : null}
        <div className={styles.track}>
          <Track stops={v.stations.map((x) => ({ id: x.id, state: x.state === 'in_progress' ? 'due' : x.state, on: x.on }))} />
        </div>
      </section>

      <section aria-labelledby="fh-steps-portal" className={styles.section}>
        <Heading size="xsmall" as="h3" id="fh-steps-portal">
          What happens, step by step
        </Heading>
        <StepList
          large
          collapseDone
          steps={v.stations.map((s) => ({
            id: s.id,
            label: s.label,
            state: s.state === 'in_progress' ? 'due' : s.state,
            on: s.on,
            note: s.state !== 'done' ? s.yourRight : s.acknowledgedOn ? `you confirmed you received it on ${formatDay(s.acknowledgedOn, false)}` : null,
          }))}
        />
      </section>

      <section aria-labelledby="fh-ask" className={styles.section}>
        {sent ? (
          <SectionMessage appearance="success">
            <p>Your question was sent to HR. You'll see their reply on this request.</p>
          </SectionMessage>
        ) : asking ? (
          <div className={styles.form}>
            <label htmlFor="fh-question" className={styles.label} id="fh-ask">
              Your question for HR
            </label>
            <TextArea id="fh-question" value={question} onChange={(e) => setQuestion(e.currentTarget.value)} minimumRows={3} />
            <div className={styles.actions}>
              <Button
                appearance="primary"
                isDisabled={!question.trim()}
                isLoading={busy}
                onClick={() =>
                  tryAction(async () => {
                    await call('portalAsk', { text: question });
                    setSent(true);
                  }, 'Your question could not be sent. Try again.')
                }
              >
                Send
              </Button>
              <Button appearance="subtle" onClick={() => setAsking(false)}>
                Cancel
              </Button>
            </div>
          </div>
        ) : (
          <div className={styles.actions}>
            <Button onClick={() => setAsking(true)} id="fh-ask">
              Ask HR a question
            </Button>
          </div>
        )}
      </section>
    </div>
  );
}
