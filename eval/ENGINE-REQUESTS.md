# Engine requests from the benchmark and the replays

Changes the data side would like in `src/engine/`. The data builder does not edit the engine; each item says what,
why, and a judgment that shows it. Ids are `judgmentId` (first 12 hex of sha256 of the GOV.UK path).

## 1. ¶27: also check who decided the appeal, not only who heard it

**What.** In `judgeRule.ts`, case `appeal-independent` / `g-appeal-independent` takes the officer from
`f.last('appeal_heard').by`. Please also run the independence check on the `by` of the last `appeal_outcome_sent`
(the person who decided or signed the appeal outcome) and breach if either is involved earlier.

**Why.** Tribunals treat the person who decides the appeal as the appeal manager, even when someone else held the
meeting. Without this the engine says "independent" when the hearing was delegated but the decision came back to the
dismissing manager.

**Example.** `d5132d9cf91b`, the Claimant v the Respondent, 4102300/2018
(https://www.gov.uk/employment-tribunal-decisions/ms-p-benton-v-queens-house-kelso-ltd-4102300-2018). A consultant
considered the appeal on 4 October 2017; the outcome letter of 19 October was "signed by Manager D stating 'Please find
attached the report of the consultant which represents my decision.'" Manager D had taken the dismissal decision
("Please find attached their report, which represents my decision", 18 September). The tribunal: "The respondent did
not deal with the appeal of the claimant in an impartial manner, given that Manager E did not give any consideration
to the grounds of appeal and Manager D was involved in the decision to dismiss the appeal." Uplift applied: 10%.

**Done (lead builder, 2026-12-16):** `appeal-independent` now checks everyone who heard or decided the appeal (the `by` of the last
`appeal_heard`, the `by` of the last `appeal_outcome_sent`, and any `appeal_officer` party) and breaches if any was involved
earlier; the reason names the decider ("…, who decided the appeal, took the original decision"). Test in test/evaluate.test.ts.

## 2. Right to be accompanied (and evidence) stated without a recorded notice

**What.** `right-accompanied` and `evidence` return `not_applicable` when no `notice_sent` event exists. Tribunal facts
often say "the claimant was not told of her right to be accompanied" with no sentence about the notice itself. Please
accept a content-only status fact, e.g. an event `{ kind: 'notice_sent', on: null, happened: undefined, notice:
{ rightToBeAccompanied: false }, note: 'content only' }` marked so that it does not count as a written notice for
`written-notice` (a flag such as `contentOnly: true`), and breach `right-accompanied` on it in findings mode.

**Why.** The extractor will not invent a notice: if it did, `written-notice` would read "met" in the very cases where
the tribunal found no proper notice. Today this family is unscorable for most judgments that found it (65 training
judgments found a ¶10/¶13 right-to-be-accompanied failure; almost all are "silent" for the engine).

**Example.** Training judgments whose facts say the claimant "was not notified of his right to be accompanied" or
"was not offered the right to be accompanied": see `eval/out/misses.json` → `training/masked`, rule
`DG2015-right-accompanied`, kind `missed_silent`.

## 3. Note, not a request: ¶5 "necessary investigations" is about adequacy

Tribunals usually find ¶5 failed because the investigation was inadequate, not absent. The engine marks
`DG2015-investigate` "met" once any investigation is recorded, so these show as `missed_met`. That matches what a
procedure engine can know from dates and steps; the benchmark reports it per family instead of changing the rule.

**#2 done (lead builder):** `ProcEvent.contentOnly?: boolean`. A `notice_sent` with `contentOnly: true` feeds the content rules
(`right-accompanied`, `evidence`) and never counts as the written notice or completes the written-notice step. Also: a content
detail left unstated on an event with `source: 'replay'` is now silent in record mode too, so a live case opened from a replay never
shows a failure the tribunal didn't find.

## 4. s.10 postponement refused, with no alternative date in the findings

**What.** `companion-postpone` returns `not_applicable` unless `companion_postponement_requested` has both `meetingOn`
and `alternativeOn`. Please return `silent` (not `not_applicable`) when a request and a `companion_postponement_refused`
are recorded but no alternative date is, so the benchmark counts the step as addressed-but-unscorable, and consider a
findings-mode note on the card ("the worker's proposed time is not recorded").

**Why.** Tribunals often record that the employee asked to rearrange because the companion was unavailable and that the
employer refused, without the date the worker proposed. s.10(4)–(5) turns on that date, so the engine is right not to
breach without it; but `not_applicable` hides that the duty was in play. Replay R3 therefore refuses on ¶11–12 (no
hearing the claimant could attend), not on s.10.

**Example.** `fc48d6c2d6c0`, 3313138/2020 (replay R3): "It was then rescheduled for 21st July 2020 when the claimants
chosen companion, Manager J, was unavailable. The claimant requested that the disciplinary hearing be further
rescheduled and reminded the respondent that its disciplinary policy made provision for a hearing to be rescheduled
where an individual’s companion was unavailable."
