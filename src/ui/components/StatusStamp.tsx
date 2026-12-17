import styles from './StatusStamp.module.css';

export type CaseState = 'blocked' | 'on_track' | 'closed' | 'not_covered';

const words: Record<CaseState, string> = { blocked: 'Blocked', on_track: 'On track', closed: 'Closed', not_covered: 'Not covered' };
const spoken: Record<CaseState, string> = {
  blocked: 'Blocked: Jira will refuse the next step until this is fixed',
  on_track: 'On track',
  closed: 'Closed',
  not_covered: 'Not covered by the Code',
};

/** Fair Hearing's signature: the case's state, stamped. Used once per screen. */
export function StatusStamp({ state, large = false }: { state: CaseState; large?: boolean }) {
  return (
    <span className={`${styles.stamp} ${styles[state]} ${large ? styles.large : ''}`} role="img" aria-label={spoken[state]}>
      {words[state]}
    </span>
  );
}
