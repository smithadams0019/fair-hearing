import type { IndependenceResult } from '../engine/independence';
import type { CaseFacts, Evaluation } from '../engine/types';

export interface CaseMetaView {
  issueId: string;
  issueKey: string;
  replayOf: string | null;
  playAccount: string | null;
  openedOn: string;
}

export interface CaseView {
  issue: { id: string; key: string };
  stored: { meta: CaseMetaView; facts: CaseFacts } | null;
  evaluation?: Evaluation;
  appealCheck?: IndependenceResult | null;
  asOf?: string;
  channel?: string;
  viewer?: string | null;
}
