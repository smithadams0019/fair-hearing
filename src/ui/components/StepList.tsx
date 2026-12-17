import { useState, type ReactNode } from 'react';
import { formatDay } from '../../engine/calendar/workingDays';
import type { StationId, StationState } from '../../engine/types';
import styles from './StepList.module.css';


export interface StepItem {
  id: StationId;
  label: string;
  state: StationState;
  on: string | null;
  /** Short extra line under the label (e.g. "Only if they appeal"). */
  note?: string | null;
  /** A concern the Code raises about a step that is done (shown in amber; it doesn't block). */
  warning?: string | null;
}

const words: Record<StationState, string> = {
  done: 'Done',
  due: 'Next',
  missed: 'Blocked',
  not_applicable: 'Not needed',
  waiting: 'Later',
  unrecorded: 'Not recorded',
};

function Icon({ state, warned = false }: { state: StationState; warned?: boolean }) {
  // The same stops as the track: filled teal with a tick when done, a red ring with "!" when blocked.
  if (state === 'done' && warned) return <span className={`${styles.stop} ${styles.stopWarn}`}>!</span>;
  if (state === 'done') return <span className={`${styles.stop} ${styles.stopDone}`}>✓</span>;
  if (state === 'missed') return <span className={`${styles.stop} ${styles.stopBlocked}`}>!</span>;
  if (state === 'due') return <span className={styles.nextDot} />;
  if (state === 'not_applicable' || state === 'unrecorded') return <span className={styles.dash} />;
  return <span className={styles.dot} />;
}

/** Done steps in the order they happened (a letter can go out before the facts are gathered); the rest in Code order. */
export function orderSteps(steps: StepItem[]): StepItem[] {
  const done = steps.filter((s) => s.state === 'done').slice().sort((a, b) => (a.on ?? '').localeCompare(b.on ?? ''));
  return [...done, ...steps.filter((s) => s.state !== 'done')];
}

interface Props {
  steps: StepItem[];
  side?: (s: StepItem) => ReactNode;
  below?: (s: StepItem) => ReactNode;
  large?: boolean;
  /** Fold the finished steps into one line so the current step stays in view. */
  collapseDone?: boolean;
}

/** The procedure as a checklist: one line per step, its state in words and, when done, its date. */
export function StepList({ steps, side, below, large = false, collapseDone = false }: Props) {
  const [showDone, setShowDone] = useState(false);
  const ordered = orderSteps(steps);
  const doneCount = ordered.filter((s) => s.state === 'done').length;
  const fold = collapseDone && doneCount > 1 && !showDone;
  const visible = fold ? ordered.filter((s) => s.state !== 'done') : ordered;
  return (
    <ol className={`${styles.list} ${large ? styles.large : ''}`} aria-label="Steps">
      {fold ? (
        <li className={styles.step}>
          <span className={styles.icon} aria-hidden="true">
            <Icon state="done" />
          </span>
          <div className={styles.body}>
            <div className={styles.label}>
              {doneCount} steps done.{' '}
              <button type="button" className="fh-link-button" onClick={() => setShowDone(true)}>
                Show
              </button>
            </div>
          </div>
          <div className={styles.side} />
        </li>
      ) : null}
      {visible.map((s) => {
        const tone = s.state === 'missed' ? styles.blocked : s.state === 'due' ? styles.current : s.state === 'done' ? '' : styles.muted;
        const meta = s.state === 'done' && s.on ? `Done on ${formatDay(s.on)}${s.note ? `, ${s.note}` : ''}` : s.note ? `${words[s.state]}: ${s.note}` : words[s.state];
        const warned = Boolean(s.warning) && s.state === 'done';
        return (
          <li key={s.id} className={`${styles.step} ${tone}`} aria-current={s.state === 'due' || s.state === 'missed' ? 'step' : undefined}>
            <span className={styles.icon} aria-hidden="true">
              <Icon state={s.state} warned={warned} />
            </span>
            <div className={styles.body}>
              <div className={styles.label}>{s.label}</div>
              <div className={styles.meta}>{meta}</div>
              {warned ? <div className={styles.warning}>{s.warning}</div> : null}
            </div>
            <div className={styles.side}>{side?.(s)}</div>
            {below ? <div className={styles.below}>{below(s)}</div> : null}
          </li>
        );
      })}
      {collapseDone && showDone && doneCount > 1 ? (
        <li className={styles.step}>
          <span className={styles.icon} aria-hidden="true" />
          <div className={styles.body}>
            <button type="button" className="fh-link-button" onClick={() => setShowDone(false)}>
              Hide finished steps
            </button>
          </div>
          <div className={styles.side} />
        </li>
      ) : null}
    </ol>
  );
}
