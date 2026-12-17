// Shape of a replayed judgment in src/casebook/<id>.json. Facts are the tribunal's findings with real dates;
// people appear by role or as consistent pseudonyms; every quote is verbatim from the published judgment.

import type { CaseFacts, IsoDate } from '../engine/types';

export interface CasebookEntry {
  /** R1, R1g, R2, R3 */
  id: string;
  /** One line on what the replay shows, e.g. "The appeal was heard by the manager who investigated". */
  title: string;
  caseNo: string;
  tribunal: string;
  decisionDate: IsoDate;
  /** gov.uk page of the decision */
  url: string;
  /** The tribunal's own sentence on the uplift (verbatim). */
  upliftSentence: string | null;
  upliftPct: number | null;
  /** The tribunal's own sentence(s) on the failure the replay shows (verbatim). */
  findingSentence: string;
  facts: CaseFacts;
  /** The date and rule at which Fair Hearing should refuse in the replay. */
  expected: { refuseOn: IsoDate; ruleId: string };
  /**
   * For "Open as a case": the id of the last event to copy into the live case. Events after it are left for the
   * person trying the app to record. Optional; defaults to the event before the expected refusal.
   */
  liveCutAfter?: string;
}
