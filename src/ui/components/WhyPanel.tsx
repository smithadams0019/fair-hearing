import { useState } from 'react';
import { statFor } from '../../engine/band';
import { formatDay } from '../../engine/calendar/workingDays';
import type { Rule } from '../../engine/types';
import styles from './WhyPanel.module.css';

/** The "Why?" drawer: the rule's own words, where they come from, and what tribunals have done about it. */
export function WhyPanel({ rule }: { rule: Rule }) {
  const [showCases, setShowCases] = useState(false);
  const stat = statFor(rule.id);
  const para = rule.citation.para.startsWith('s.') ? rule.citation.para : `paragraph ${rule.citation.para}`;
  return (
    <div className={styles.panel}>
      <section>
        <h3 className={styles.heading}>What the rules say</h3>
        <blockquote className={styles.quote}>{rule.citation.quote}</blockquote>
        <p className={styles.source}>
          <a href={rule.citation.url} target="_blank" rel="noreferrer">
            {rule.citation.instrument}
          </a>
          , {para}
        </p>
      </section>
      <section>
        <h3 className={styles.heading}>If this reached a tribunal</h3>
        {stat && stat.nUplift > 0 && stat.p25 !== null && stat.p75 !== null ? (
          <>
            <p className={styles.p}>
              In {stat.nUplift} of {stat.nJudgments} published judgments our automatic reader tagged with this failure, the tribunal raised the award
              {stat.median !== null ? `, by ${Math.round(stat.median)}% at the median` : ''}
              {stat.nUplift > 1 && stat.p25 !== stat.p75 ? ` (the middle half of those uplifts: ${Math.round(stat.p25)}–${Math.round(stat.p75)}%)` : ''}.
            </p>
            <div className={styles.band} role="img" aria-label={`The middle half of uplifts, ${Math.round(stat.p25)} to ${Math.round(stat.p75)} per cent of a possible 25`}>
              <div className={styles.bandTrack}>
                <span className={styles.bandRange} style={{ left: `${(stat.p25 / 25) * 100}%`, width: `${Math.max(2, ((stat.p75 - stat.p25) / 25) * 100)}%` }} />
                {stat.median !== null ? <span className={styles.bandMedian} style={{ left: `${(stat.median / 25) * 100}%` }} /> : null}
              </div>
              <div className={styles.bandScale} aria-hidden="true">
                <span>0%</span>
                <span>the most a tribunal can add: 25%</span>
              </div>
            </div>
            <button type="button" className="fh-link-button" onClick={() => setShowCases(!showCases)} aria-expanded={showCases}>
              {showCases ? 'Hide the judgments' : 'See the judgments'}
            </button>
            {showCases ? (
              <ul className={styles.cases}>
                {stat.judgments.slice(0, 8).map((j) => (
                  <li key={j.judgmentId}>
                    <a href={j.url} target="_blank" rel="noreferrer">
                      {j.caseNo}
                    </a>
                    , decided {formatDay(j.decisionDate)}
                    {j.upliftPct !== null ? `, ${j.upliftPct}% added` : ''}
                  </li>
                ))}
              </ul>
            ) : null}
          </>
        ) : (
          <p className={styles.p}>Tribunals can add up to 25% to an award when an employer unreasonably skips a step the Acas Code asks for.</p>
        )}
      </section>
    </div>
  );
}
