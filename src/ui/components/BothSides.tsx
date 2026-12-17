import { formatDay } from '../../engine/calendar/workingDays';
import { portalView } from '../../engine/portalView';
import type { CaseFacts, Evaluation } from '../../engine/types';
import { stateWord, stepLabel } from '../plainWords';
import styles from './BothSides.module.css';

/** The same moment from both seats. The employee never sees findings, allegations or what's blocked. */
export function BothSides({ facts, evaluation, asOf }: { facts: CaseFacts; evaluation: Evaluation; asOf: string }) {
  const portal = portalView(facts, asOf);
  return (
    <table className={styles.table}>
      <caption>On {formatDay(asOf)}. The employee's side never shows notes, findings or what is blocked.</caption>
      <thead>
        <tr>
          <th scope="col">The employee sees</th>
          <th scope="col">HR sees</th>
        </tr>
      </thead>
      <tbody>
        {evaluation.stations.map((s) => {
          const p = portal.stations.find((x) => x.id === s.id);
          return (
            <tr key={s.id}>
              <td data-side="The employee sees">
                <span className={styles.step}>{p?.label}</span>
                {p?.state === 'done' && p.on ? `${formatDay(p.on)}. ` : ''}
                <span className={styles.muted}>{p?.yourRight}</span>
                {p?.acknowledgedOn ? <span className={styles.muted}> Received {formatDay(p.acknowledgedOn)}.</span> : null}
              </td>
              <td data-side="HR sees">
                <span className={styles.step}>{stepLabel[s.id]}</span>
                <span className={s.state === 'missed' ? styles.blocked : styles.muted}>{stateWord[s.state]}</span>
                {s.on ? <span className={styles.muted}>, {formatDay(s.on)}</span> : null}
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}
