import published from '../heldOutScore.json';
import styles from './ScoreCard.module.css';

interface Published {
  heldOut?: {
    nJudgments: number;
    found: number;
    named: number;
    recallPct: number;
    ciLow: number;
    ciHigh: number;
    unaddressedFlags: number;
  } | null;
  repoUrl?: string | null;
}

/** The held-out result, once it has been run. Shown only with real numbers; absent until then. */
export function ScoreCard() {
  const p = published as Published;
  const h = p.heldOut;
  if (!h) return null;
  return (
    <section className={styles.card} aria-labelledby="score-h">
      <h2 id="score-h">Tested on judgments it hadn’t seen</h2>
      <p>
        On {h.nJudgments} published judgments, with the tribunal’s own judging language removed, Fair Hearing found <strong>{h.found}</strong> of the{' '}
        <strong>{h.named}</strong> procedure failures the tribunals named ({h.recallPct}%, 95% CI {h.ciLow}–{h.ciHigh}%). It also flagged {h.unaddressedFlags}{' '}
        steps the tribunals didn’t address.
      </p>
      {p.repoUrl ? (
        <a href={p.repoUrl} target="_blank" rel="noreferrer">
          The misses, and how to re-run it
        </a>
      ) : null}
    </section>
  );
}
