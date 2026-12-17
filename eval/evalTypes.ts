// Shapes of the files the benchmark reads. Produced by data-pipeline/buildEval.py; no judgment text beyond short
// verified quotes, and people appear by role or pseudonym only.

import type { CaseFacts, IsoDate, Nation } from '../src/engine/types';

export type Split = 'training' | 'heldout';
export type Variant = 'masked' | 'unmasked';

export interface ExtractionRun {
  facts: CaseFacts;
  grievanceFacts: CaseFacts | null;
  /** Rule ids the keyword baseline (c) flags on the same facts text. */
  keywordFlags: string[];
}

export interface Extraction {
  judgmentId: string;
  url: string;
  caseNo: string;
  decisionDate: IsoDate;
  nation: Nation;
  split: Split;
  canonSha256: string;
  maskerVersion: string;
  extractorVersion: string;
  factsSentences: number;
  maskedSentences: number;
  masked: ExtractionRun;
  unmasked: ExtractionRun;
}

export interface LabelQuote {
  /** A rule id, or "uplift". */
  about: string;
  verdict: 'found' | 'rejected' | 'applied';
  text: string;
  /** The judgment the quote is from (a joined remedy judgment can carry the uplift). */
  sourceJudgmentId: string;
  ok: boolean;
}

export interface GoldLabel {
  judgmentId: string;
  caseNo: string;
  url: string;
  split: Split;
  decisionDate: IsoDate;
  upliftConsidered: boolean;
  upliftApplied: boolean;
  upliftPct: number | null;
  codeBreachesFound: string[];
  breachesRejected: string[];
  quotes: LabelQuote[];
  labeller: string;
}
