import type { StationId, StationState } from '../../engine/types';
import { formatDay } from '../../engine/calendar/workingDays';
import { shortLabel } from '../plainWords';
import styles from './Track.module.css';

export interface TrackStop {
  id: StationId;
  state: StationState;
  on: string | null;
  /** Done, but with a warning on it: drawn amber, as the step list below marks it. */
  warn?: boolean;
}

const spoken: Record<StationState, string> = {
  done: 'done',
  due: 'next',
  missed: 'blocked',
  not_applicable: 'not needed',
  waiting: 'later',
  unrecorded: 'not recorded',
};

/** The fair-process track: every step of the procedure on one teal line, where the case stands at a glance. */
export function Track({ stops, size = 'large', showDates = true }: { stops: TrackStop[]; size?: 'large' | 'mini'; showDates?: boolean }) {
  // A step the case doesn't need isn't drawn: a closed grievance with no appeal shows a complete track.
  stops = stops.filter((s) => s.state !== 'not_applicable');
  const summary = stops.map((s) => `${shortLabel[s.id]}: ${spoken[s.state]}`).join(', ');
  // The track keeps the Code's order. A step done before one that comes ahead of it on the track says so, so the dates never seem to run backwards.
  const early = new Map<StationId, StationId>();
  let latest: TrackStop | null = null;
  for (const s of stops) {
    if (s.state !== 'done' || !s.on) continue;
    if (latest?.on && s.on < latest.on) early.set(s.id, latest.id);
    else latest = s;
  }
  return (
    <div className={styles.wrap}>
      <ol className={`${styles.track} ${styles[size]}`} aria-label={size === 'mini' ? `Procedure: ${summary}` : 'Procedure'}>
        {stops.map((s) => (
          <li key={s.id} className={`${styles.stop} ${styles[s.state] ?? ''} ${s.warn && s.state === 'done' ? styles.warned : ''}`} aria-current={s.state === 'due' || s.state === 'missed' ? 'step' : undefined}>
            <span className={styles.dot} aria-hidden="true">
              {size === 'large' ? (s.state === 'done' ? (s.warn ? '!' : '✓') : s.state === 'missed' ? '!' : '') : ''}
            </span>
            {size === 'large' ? (
              <>
                <span className={styles.label}>
                  {shortLabel[s.id]}
                  <span className="visually-hidden">, {s.warn && s.state === 'done' ? 'done, with a warning' : spoken[s.state]}</span>
                </span>
                {showDates && s.on && s.state === 'done' ? (
                  <span className={styles.date}>
                    {formatDay(s.on, false).replace(/^\w+ /, '')}
                    {early.get(s.id) ? <span className={styles.early}> · before {shortLabel[early.get(s.id)!].toLowerCase()}</span> : null}
                  </span>
                ) : null}
              </>
            ) : null}
          </li>
        ))}
      </ol>
    </div>
  );
}
