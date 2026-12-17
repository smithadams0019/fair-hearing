import { useEffect, useState } from 'react';
import Spinner from '@atlaskit/spinner';
import { getRuleSet } from '../../engine/ruleSets';
import { call } from '../bridge';
import { StatusStamp, type CaseState } from '../components/StatusStamp';
import { Track } from '../components/Track';
import { nextWords, problemFor } from '../plainWords';
import type { CaseView } from '../types';
import styles from './Glance.module.css';

/** The verdict where HR already looks: the work item's right-hand panel. */
export function Glance() {
  const [view, setView] = useState<CaseView | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    call<CaseView>('getCase').then(setView).catch(() => setFailed(true));
  }, []);
  if (failed) return <p className={styles.glance}>Couldn't load. Open the Procedure panel on this work item.</p>;
  if (!view)
    return (
      <div className={styles.glance}>
        <Spinner size="small" label="Loading" />
      </div>
    );
  const e = view.evaluation;
  if (!e || !view.stored) return <p className={styles.glance}>Not tracked yet. Open the Procedure panel on this work item and choose "Start tracking this case".</p>;
  const rules = getRuleSet(view.stored.facts.ruleSetId).rules;
  const held = e.breaches.find((b) => rules.find((r) => r.id === b.ruleId)?.severity === 'refuse');
  const due = e.stations.find((s) => s.state === 'due');
  const position = e.stations.findIndex((s) => s.state === 'due' || s.state === 'missed');
  const state: CaseState = !e.applies ? 'not_covered' : held ? 'blocked' : e.status === 'closed' ? 'closed' : 'on_track';
  return (
    <div className={styles.glance}>
      <div className={styles.top}>
        <StatusStamp state={state} />
        {position >= 0 ? (
          <span className={styles.position}>
            Step {position + 1} of {e.stations.length}
          </span>
        ) : null}
      </div>
      <Track stops={e.stations.map((x) => ({ id: x.id, state: x.state, on: x.on }))} size="mini" />
      <p className={styles.line}>{held ? problemFor(held).problem : due ? `Next: ${nextWords[due.id]}.` : 'Every step is on record.'}</p>
      <p className={styles.hint}>Open the Procedure panel on this work item to act on it.</p>
    </div>
  );
}
