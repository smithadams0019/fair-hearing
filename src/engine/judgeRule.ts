// One verdict per rule. Each rule's duty is read from the recorded events; in "findings" mode a step the
// facts never mention is silent rather than missed, so the benchmark doesn't count absence as evidence.

import { formatDay, s10Window } from './calendar/workingDays';
import { independence } from './independence';
import type { EvaluateOptions } from './evaluate';
import type { CaseFacts, EventKind, IsoDate, ProcEvent, Rule, RuleResult, Verdict } from './types';

export class Facts {
  constructor(
    readonly events: ProcEvent[],
    readonly mode: 'record' | 'findings',
  ) {}
  /** The latest event of this kind that happened. */
  last(kind: EventKind): ProcEvent | undefined {
    const hits = this.events.filter((e) => e.kind === kind && e.happened !== false);
    return hits[hits.length - 1];
  }
  first(kind: EventKind): ProcEvent | undefined {
    return this.events.find((e) => e.kind === kind && e.happened !== false);
  }
  denied(kind: EventKind): ProcEvent | undefined {
    return this.events.find((e) => e.kind === kind && e.happened === false);
  }
  all(kind: EventKind): ProcEvent[] {
    return this.events.filter((e) => e.kind === kind && e.happened !== false);
  }
  /** Verdict for a step that should exist: met, breached (denied), or absent (silent or breached by mode). */
  /**
   * A step or detail with no record. In findings mode, or when the event came from a replayed judgment whose findings
   * don't say, that is silence, not a failure: the app never invents a failure the tribunal didn't find.
   */
  absent(about?: ProcEvent): Verdict {
    if (about?.source === 'replay') return 'silent';
    return this.mode === 'record' ? 'breached' : 'silent';
  }
}

function result(ruleId: string, verdict: Verdict, reason: string, on: IsoDate | null = null): RuleResult {
  return { ruleId, verdict, reason, on };
}

function suffix(rule: Rule): string {
  return rule.id.slice(rule.id.indexOf('-') + 1);
}

function possibleDismissal(facts: CaseFacts, f: Facts): boolean {
  return Boolean(facts.grossMisconduct) || f.last('decision_sent')?.outcome === 'dismissal';
}

/** Judge one rule. */
export function judge(rule: Rule, facts: CaseFacts, f: Facts, opts: EvaluateOptions): RuleResult {
  const id = rule.id;
  const decision = f.last('decision_sent');
  const outcome = decision?.outcome;
  switch (suffix(rule)) {
    case 'investigate': {
      const inv = f.first('investigation');
      if (inv) return result(id, 'met', 'Investigation recorded.', inv.on);
      if (f.denied('investigation')) return result(id, 'breached', 'The facts say no investigation was carried out.');
      if (decision && opts.mode !== 'findings') return result(id, 'silent', 'No investigation recorded; it may have been the collation of evidence.');
      return result(id, 'silent', 'No investigation recorded yet.');
    }
    case 'separate-investigator': {
      const inv = f.first('investigation');
      const hearing = f.last('hearing_held');
      if (!inv?.by || !hearing?.by) return result(id, hearing ? 'silent' : 'not_applicable', 'Investigator or hearing manager not recorded.');
      const a = facts.parties.find((p) => p.id === inv.by);
      const b = facts.parties.find((p) => p.id === hearing.by);
      const same = inv.by === hearing.by || Boolean(a?.accountId && a.accountId === b?.accountId);
      return same
        ? result(id, 'breached', `${b?.label ?? 'The hearing manager'} also carried out the investigation.`, hearing.on)
        : result(id, 'met', 'Different people investigated and heard the case.', hearing.on);
    }
    case 'written-notice': {
      const notice = f.events.find((e) => e.kind === 'notice_sent' && e.happened !== false && !e.contentOnly);
      const held = f.first('hearing_held');
      // on the live record an invitation dated after the meeting it invites to isn't notice (benchmark scoring is unchanged)
      if (notice && held?.on && notice.on && notice.on > held.on && opts.mode !== 'findings')
        return result(id, 'breached', `The written invitation (${formatDay(notice.on)}) is dated after the meeting (${formatDay(held.on)}).`, held.on);
      if (notice) return result(id, 'met', 'Written notice recorded.', notice.on);
      if (f.denied('notice_sent')) return result(id, 'breached', 'The facts say no written notice was given.');
      const hearing = f.first('hearing_held');
      if (hearing || decision || opts.decidingOn) return result(id, f.absent(), 'No written notice is recorded before the hearing.', hearing?.on ?? decision?.on ?? opts.decidingOn ?? null);
      return result(id, 'not_applicable', 'Not due until a hearing is called.');
    }
    case 'evidence':
    case 'right-accompanied': {
      // on the live record a re-sent invitation replaces the earlier one, so what counts is what the latest one
      // said; a tribunal's findings are about the first, so benchmark scoring reads that (published figures unchanged)
      const notice = opts.mode === 'findings' ? f.first('notice_sent') : f.last('notice_sent');
      if (!notice) return result(id, 'not_applicable', 'No notice yet.');
      const flag = suffix(rule) === 'evidence' ? notice.notice?.evidence : notice.notice?.rightToBeAccompanied;
      const what = suffix(rule) === 'evidence' ? 'the written evidence' : 'the right to be accompanied';
      if (flag === true) return result(id, 'met', `The notice included ${what}.`, notice.on);
      if (flag === false) return result(id, 'breached', `The notice did not include ${what}.`, notice.on);
      return result(id, f.absent(notice), `The notice is not recorded as including ${what}.`, notice.on);
    }
    case 'hearing': {
      const hearing = f.first('hearing_held');
      if (hearing) return result(id, 'met', 'Hearing recorded.', hearing.on);
      // two missed meetings, not one recorded twice: on the live record they must fall on different days
      const absent = f.all('employee_absent');
      const missed = opts.mode === 'findings' ? absent.length : new Set(absent.map((e) => e.on ?? e.id)).size;
      if (missed >= 2) {
        return result(id, 'not_applicable', 'The employee did not attend twice; the Code allows a decision on the evidence available.');
      }
      if (f.denied('hearing_held')) return result(id, 'breached', 'The facts say no hearing was held.');
      if (decision) return result(id, f.absent(), 'A decision is recorded with no hearing before it.', decision.on);
      if (opts.decidingOn) return result(id, f.absent(), 'No hearing is recorded before this decision.', opts.decidingOn);
      return result(id, 'not_applicable', 'Not due until a decision is taken.');
    }
    case 'companion-postpone':
    case 'companion-longer': {
      const req = f.last('companion_postponement_requested');
      if (!req?.meetingOn || !req.alternativeOn) return result(id, 'not_applicable', 'No postponement request recorded.');
      const window = s10Window(req.meetingOn, facts.nation);
      const inside = req.alternativeOn <= window.lastDay;
      const refused = f.last('companion_postponement_refused');
      const hearing = f.last('hearing_held');
      const wentAhead = Boolean(refused) || Boolean(hearing && hearing.on && hearing.on < req.alternativeOn);
      if (suffix(rule) === 'companion-postpone') {
        if (!inside) return result(id, 'not_applicable', `The new time (${formatDay(req.alternativeOn)}) is after the window, which ended ${formatDay(window.lastDay)}.`);
        if (wentAhead) return result(id, 'breached', `The employee proposed ${formatDay(req.alternativeOn)}, inside the window ending ${formatDay(window.lastDay)}, and the meeting was not moved.`, refused?.on ?? hearing?.on ?? null);
        return result(id, 'met', `Must move to ${formatDay(req.alternativeOn)} if asked (window ends ${formatDay(window.lastDay)}).`, req.on);
      }
      if (inside || !possibleDismissal(facts, f)) return result(id, 'not_applicable', 'Only for longer postponements in cases that could end in dismissal.');
      return wentAhead
        ? result(id, 'breached', 'A longer postponement was refused in a case that could end in dismissal.', refused?.on ?? hearing?.on ?? null)
        : result(id, 'met', 'A longer postponement may be reasonable here.', req.on);
    }
    case 'decision-writing': {
      if (!decision) return result(id, 'not_applicable', 'No decision yet.');
      // on the live record a decision dated before the meeting wasn't made at it: decide again after the meeting (benchmark scoring is unchanged)
      const met = f.last('hearing_held');
      if (met?.on && decision.on && decision.on < met.on && opts.mode !== 'findings')
        return result(id, 'breached', `The decision (${formatDay(decision.on)}) was sent before the meeting (${formatDay(met.on)}).`, met.on);
      if (decision.decision?.inWriting === false) return result(id, 'breached', 'The decision was not given in writing.', decision.on);
      if (decision.decision?.inWriting === true || opts.mode === 'record') return result(id, 'met', 'Decision sent in writing.', decision.on);
      return result(id, 'silent', 'The facts do not say whether the decision was in writing.', decision.on);
    }
    case 'dismissal-appeal':
    case 'appeal-any': {
      const wantsDismissal = suffix(rule) === 'dismissal-appeal';
      if (!decision || !outcome) return result(id, 'not_applicable', 'No decision yet.');
      const applies = wantsDismissal ? outcome === 'dismissal' : outcome === 'warning' || outcome === 'final_warning';
      if (!applies) return result(id, 'not_applicable', `Does not apply to this outcome.`);
      // on the live record a dismissal letter must give the reasons as well as the right of appeal (¶22), whatever else
      // is on record (benchmark scoring keeps the original order, published figures unchanged)
      if (wantsDismissal && decision.decision?.reasons === false && opts.mode !== 'findings') {
        return result(id, 'breached', 'The dismissal letter did not give the reasons.', decision.on);
      }
      const offered = f.first('appeal_offered') ?? f.first('appeal_lodged');
      if (offered || decision.decision?.rightOfAppeal === true) return result(id, 'met', 'The right of appeal was given.', offered?.on ?? decision.on);
      if (f.denied('appeal_offered') || decision.decision?.rightOfAppeal === false) {
        return result(id, 'breached', 'No right of appeal was given.', decision.on);
      }
      if (wantsDismissal && decision.decision?.reasons === false) return result(id, 'breached', 'No reasons for the dismissal were given.', decision.on);
      return result(id, f.absent(decision), 'No right of appeal is recorded.', decision.on);
    }
    case 'appeal-delay': {
      const lodged = f.first('appeal_lodged');
      const heard = f.first('appeal_heard');
      if (!lodged) return result(id, 'not_applicable', 'No appeal lodged.');
      if (heard) return result(id, 'met', 'Appeal heard.', heard.on);
      return result(id, 'silent', 'Appeal lodged and waiting to be heard.', lodged.on);
    }
    case 'appeal-independent':
    case 'g-appeal-independent': {
      // The appeal manager is whoever heard the appeal and whoever decided it (they can differ: a delegated
      // hearing whose outcome letter the dismissing manager signs is still that manager's decision).
      const heard = f.last('appeal_heard');
      const decided = f.last('appeal_outcome_sent');
      const ids = [heard?.by, decided?.by, facts.parties.find((p) => p.role === 'appeal_officer')?.id].filter((x): x is string => Boolean(x));
      const officers = [...new Set(ids)].map((pid) => facts.parties.find((p) => p.id === pid)).filter((p): p is NonNullable<typeof p> => Boolean(p));
      if (!officers.length) return result(id, heard ? 'silent' : 'not_applicable', 'No appeal manager chosen yet.');
      const on = heard?.on ?? decided?.on ?? null;
      for (const officer of officers) {
        const check = independence(
          facts,
          { partyId: officer.id, ...(officer.accountId ? { accountId: officer.accountId } : {}), label: officer.label },
          'appeal_officer',
          officer.role === 'appeal_officer' ? (opts.appealOfficerEvidence ?? []) : [],
        );
        if (check.verdict === 'independent') continue;
        const why = check.reasons[0];
        const when = why?.on ? ` (${formatDay(why.on)})` : '';
        const role = decided?.by === officer.id && heard?.by !== officer.id ? ', who decided the appeal,' : '';
        return result(id, 'breached', `${officer.label}${role} ${why?.what ?? 'was involved earlier'}${when}.`, on);
      }
      return result(id, 'met', `No earlier involvement found for ${officers.map((o) => o.label).join(' or ')}.`, on);
    }
    case 'appeal-result':
    case 'g-appeal-result': {
      const heard = f.last('appeal_heard');
      const lodged = f.first('appeal_lodged');
      // closing a case with an appeal still open: it must be heard and its result sent first
      if (!heard && lodged && opts.closing) return result(id, 'breached', 'An appeal was lodged and has not been heard.', lodged.on);
      if (!heard) return result(id, 'not_applicable', 'No appeal heard yet.');
      const out = f.last('appeal_outcome_sent');
      if (out) return result(id, 'met', 'Appeal result sent in writing.', out.on);
      if (f.denied('appeal_outcome_sent')) return result(id, 'breached', 'The appeal result was not given in writing.');
      if (opts.closing) return result(id, 'breached', 'The appeal result has not been sent in writing.', heard.on);
      return result(id, 'silent', 'Appeal result not yet sent.', heard.on);
    }
    case 'g-handler': {
      const handler = facts.parties.find((p) => p.role === 'grievance_handler');
      if (!handler) return result(id, 'silent', 'No grievance handler named yet.');
      const isSubject = facts.parties.some(
        (p) => p.role === 'subject' && (p.id === handler.id || Boolean(p.accountId && p.accountId === handler.accountId)),
      );
      return isSubject
        ? result(id, 'breached', `${handler.label} is the subject of the grievance.`)
        : result(id, 'met', `${handler.label} is not the subject of the grievance.`);
    }
    case 'g-meeting': {
      const meeting = f.first('grievance_meeting');
      if (meeting) return result(id, 'met', 'Grievance meeting recorded.', meeting.on);
      if (f.denied('grievance_meeting')) return result(id, 'breached', 'The facts say no grievance meeting was held.');
      const out = f.first('grievance_outcome_sent');
      if (out) return result(id, f.absent(), 'A decision is recorded with no meeting before it.', out.on);
      if (opts.decidingOn) return result(id, f.absent(), 'No grievance meeting is recorded before this decision.', opts.decidingOn);
      return result(id, 'not_applicable', 'Not due until a decision is taken.');
    }
    case 'g-decision': {
      const out = f.last('grievance_outcome_sent');
      if (!out) return result(id, 'not_applicable', 'No decision yet.');
      if (out.decision?.inWriting === false || out.decision?.rightOfAppeal === false) {
        return result(id, 'breached', 'The decision was not in writing or gave no right of appeal.', out.on);
      }
      if (out.decision?.rightOfAppeal === true || f.first('appeal_offered')) return result(id, 'met', 'Decision in writing with the right of appeal.', out.on);
      return result(id, f.absent(out), 'The decision is not recorded as giving the right of appeal.', out.on);
    }
    default:
      return result(id, 'not_applicable', 'Rule not evaluated.');
  }
}

