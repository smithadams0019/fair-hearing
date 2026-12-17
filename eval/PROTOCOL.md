# Fair Hearing benchmark protocol (pre-registered)

This file is committed in the same commit as `eval/heldout.ids.txt` and `eval/heldout.sha256`. That commit is the
freeze. Nothing in this file changes after it; any later change to the engine, extractor or labeller that touches the
held-out numbers is reported as "post-freeze".

## Question

From the tribunal's findings of fact, with judging language removed, does the Fair Hearing engine flag the Acas Code
failures the tribunal itself found, and is it right about whether an uplift was applied?

Inputs are the tribunal's findings of fact with judging language removed, not the employer's own file. Tribunals record
the steps that were argued over, so scored pairs lean towards contested steps. The unaddressed-flags count is shown
beside recall for that reason.

## Corpus and split

- **Corpus.** GOV.UK Search API, `filter_format=employment_tribunal_decision`, queries `"207A"`, `"not previously
  involved"`, `"right to be accompanied"`; union deduplicated by link: 4,401 decisions. A supplementary `"uplift"` query
  is used only to find remedy judgments that share a case number with a corpus judgment.
- **Text.** Content API at no more than 4 requests a second; text = the longer of `hidden_indexable_content` and every PDF
  attachment concatenated (`pdftotext -layout`). Canonical text = page furniture removed (`fhtext.canonical`). People are
  replaced by consistent pseudonyms per judgment ("the Claimant", "Manager A", ...) by the deterministic
  `fhtext.depersonalise`; every committed quote is a whitespace-normalised substring of that depersonalised text.
- **Scope.** England and Wales or Scotland; decision date 2016-01-01 or later; canonical text of at least 8,000
  characters with a REASONS heading; not a remedy, costs, reconsideration or preliminary-hearing judgment; not
  by-consent-only; not a redundancy-only claim.
- **Facts span.** `fhtext.split_sections` (a facts heading up to the next law / submissions / conclusions / remedy
  heading, at least 1,500 characters). Judgments with no facts span are not in the pool; their count is published in
  `eval/split.summary.json`.
- **Exclusions.** The 200 S8 judgments (`data-pipeline/out/s8.ids.txt`) were read by agents on day 1, and 20 of them
  (`out/s5.training.ids.txt`) tuned the extractor. All 200 are excluded from the held-out draw and belong to training.
- **Uplift strata** (from `data-pipeline/corpus.py`, regex v2, before any labeller tuning on the pool):
  *applied* (the tribunal applied a percentage in this judgment or in a judgment sharing its case number),
  *considered* (s.207A, the Acas Code or an uplift is discussed after the facts span but none applied), *none*.
- **Draw** (`data-pipeline/freeze.py`): 150 judgments: 60 applied, 45 considered, 45 none; inside a stratum, countries in
  proportion to the pool (largest remainder); `random.Random(20261217).sample` over the sorted links of each cell, cells
  in a fixed order (applied, considered, none; England and Wales, then Scotland). The uplift-applied stratum is
  over-sampled on purpose so that sensitivity has enough positives; accuracy is reported with that mix stated.
- **Training split** = every other in-scope judgment with a facts span (including the S8 ones). It is used for rule and
  extractor tuning, the corpus bands (`src/engine/corpusStats.json`), the impact counts and replay selection.

**Counts at the freeze** (`data-pipeline/out/corpus.summary.json`, `eval/split.summary.json`): 4,401 decisions fetched
(all HTTP 200); 3,041 in scope; 2,423 in scope with a facts span (618 in scope
without one are not in the pool). Pool after the S8/S5 exclusion: 2,317. Held-out: 150. Training: 2,273.

| Stratum / country | Pool | Drawn |
|---|---|---|
| applied/england-and-wales | 392 | 52 |
| applied/scotland | 59 | 8 |
| considered/england-and-wales | 958 | 38 |
| considered/scotland | 170 | 7 |
| none/england-and-wales | 628 | 38 |
| none/scotland | 110 | 7 |

**Remedy join, as found.** The case-number join is in place, but in this corpus it adds nothing to the pool: the 538
fetched decisions that apply an uplift but are out of scope (230 remedy judgments, 273 short judgments without
reasons, 35 other non-merits judgments) share no case number with an in-scope judgment that has a facts span (their
liability reasons are not among the 4,401). So `upliftApplied` in the pool comes from the liability judgment itself.

## Access rule

Held-out texts are not opened by anyone tuning the extractor, the masker or the labeller. Held-out labels and
extractions are produced once, by the frozen code, after tuning on training ends. Reading a held-out judgment's
conclusions to check a label is allowed only after that run and is listed in `eval/MISSES.md`.

## Masker (frozen: variant C with word boundaries)

Sentence level, over the facts span. A sentence is removed only on a List E match after two lead-in and allegation
strips; matching List F alone never removes it.

- **List E (removed):** `should have | ought to | unreasonabl* | unfair* | fair(ly|ness) | breach* | Code of Practice |
  Acas Code | 207A | uplift* | impartial* | not independent | lack(ed|s) independence | procedural(ly) | in our judgment |
  we find | we are satisfied | we conclude | it was not open to`, each with word boundaries (`fhtext.LIST_E`).
- **Lead-in strip (variant B):** `in our judgment | we find | we are satisfied | we conclude` are deleted from the
  sentence before List E is applied, so "We find that the letter was sent on 3 May" is kept.
- **Allegation strip (variant C):** "breach of contract" and an employer's allegation "breach of <policy | procedure |
  rules | code of conduct | confidentiality | instructions | standards | guidelines | protocol>" do not trigger removal.
- **List F (kept, plain factual negation):** `no appeal was offered | was not told | did not attend | was not invited |
  no notes were taken | did not receive`.
- `independen*` and plain `reasonabl*` are not on List E.
- **Fix made during validation, before the freeze:** the rev-4 regex had no word boundaries, so `ought to` fired inside
  "sought to". Every List E term now has word boundaries.

**Validation (before the freeze).** 30 sentences from the facts spans of S8 training judgments, drawn with
`random.Random(20261216)`: 5 that mention an appeal together with involved / investigat* / independen* / impartial
(¶27-type), 10 the masker removes, 15 it keeps. Each was tagged by hand as *evaluative* (an assessment, by anyone, of
whether conduct was fair, reasonable, right or compliant: remove) or *factual* (keep). Threshold: the masker must agree
on at least 28.

| # | Pool | Sentence (depersonalised) | Hand tag | Masker | Agree |
|---|---|---|---|---|---|
| 1 | para27 | C’s work involved logging the appeal with the Customer and Business Support team and populating the information in the appeal into R’s pro forma template. | keep | keep | yes |
| 2 | para27 | On 21 August 2019 the Claimant appealed to Manager D against the First Written Warning (258) on grounds that there was no evidence for it and his ‘counterclaims’ against Manager C were not investigated. | keep | keep | yes |
| 3 | para27 | I find that the Respondent has undertaken a fair and impartial appeal procedure, which was in my judgment reasonable. | remove | remove | yes |
| 4 | para27 | The respondent’s Disciplinary Policy provides for a formal process comprising: an investigation (under stage 1) with paid suspension in relation to “Clause 9 offences” i.e. serious / gross misconduct; a disciplinary hearing (under stage 2); and an appeal process (under stage 3). | keep | keep | yes |
| 5 | para27 | Strictly, following the ordinance, this was not an appeal but a request that Manager O informal outcome proceed to a formal grievance investigation. | keep | keep | yes |
| 6 | removed | The respondent should have confirmed that the current arrangements should be kept in place. f. | remove | remove | yes |
| 7 | removed | The context of the e-mail exchange pointed to a fairly obvious reason why Manager G took issue with the tone of the claimant’s e-mail. | keep | remove | **no** |
| 8 | removed | The claimant felt that this is what had happened, that it was unfair and that he was being singled out for additional surveillance which was not applied to other members of staff. | remove | remove | yes |
| 9 | removed | I am critical of the way in which the respondent handled the matter, which was not in accordance with the Acas Code of Practice on Disciplinary and Grievance Procedures. | remove | remove | yes |
| 10 | removed | “Unfair treatment and lack of support” with reference to the false student allegation against her and the lack of apology from CoLA. | remove | remove | yes |
| 11 | removed | It seems that although Manager F was not shocked or upset by the pregnancy, she did feel that it could have been mentioned sooner and she thought that the Claimant’s former Manager, Manager G should have told her. | remove | remove | yes |
| 12 | removed | C described this document as being cold and procedural and that she felt she was being reduced to a checklist with no compassion or human consideration. | remove | remove | yes |
| 13 | removed | You are aware that all young people who work with CYPT have to go on SWIFT so you should have, like all other CYPT employees have made the young people aware at the time of beginning your work with them. | remove | remove | yes |
| 14 | removed | As such the Tribunal does not consider this correspondence to be unreasonable or detrimental. | remove | remove | yes |
| 15 | removed | The claimant asserts that he should have had access to a laptop so that he could work from his own desk and not have to move around in this way. | remove | remove | yes |
| 16 | kept | On 8 April 2023, the Claimant submitted a grievance to the First Respondent, regarding concerns he had about the conduct of the Second Respondent. | keep | keep | yes |
| 17 | kept | They provide in effect that within the period of three months from the effective date of termination of employment EC must start, doing so then extends the period of time bar during EC itself, and is then extended by a further month for the presentation of the Claim Form to the Tribunal. | keep | keep | yes |
| 18 | kept | In the email exchanges which followed, the Claimant stated she would need to check her childcare arrangements and asked how long the training was envisaged to take. | keep | keep | yes |
| 19 | kept | The minority finding (Manager AV) was that Manager D did bang on the desk and in support of this noted paragraph 3 of claimant’s witness statement which said that in 2006 he slammed his hand his desk. | keep | keep | yes |
| 20 | kept | She says that Manager F responded saying “what are you going to do about working here”. | keep | keep | yes |
| 21 | kept | Manager F was responsible for the halls of residence overall. | keep | keep | yes |
| 22 | kept | The claimant was not subject to any formal disciplinary procedures at any point prior to the termination of her employment. | keep | keep | yes |
| 23 | kept | We find she sent her email to Manager AE and Manager X at a time when, it seems, Manager AE was on her extended leave. | keep | keep | yes |
| 24 | kept | In those circumstances the employee should be notified that a meeting to consider termination of employment will be arranged. | keep | keep | yes |
| 25 | kept | 9.6 [forename] informed me this statement had been made in front of Airline Representatives. | keep | keep | yes |
| 26 | kept | The Claimant was set her ways and reticent in following the guidelines set down by the Respondent as outlined by the Operations Director Manager F. The Claimant believed her way was best. | keep | keep | yes |
| 27 | kept | The Respondent has an access control policy, which provides that access to information must be shared across the Bank unless there is a ‘specific need to know’ restriction. | keep | keep | yes |
| 28 | kept | There are no photographs of any files on the chair and no reference to files in the WhatsApp messages. | keep | keep | yes |
| 29 | kept | Manager J manager asked him to carry out inquiries as to why that increase was happening. | keep | keep | yes |
| 30 | kept | She stated that the claimant would not necessarily have had a successor rights to the Head of Student Services role but this was a preliminary view because no one had as yet carried out an assessment of the two roles. | keep | keep | yes |

**Agreement: 29 of 30** (threshold 28): passed. The one disagreement is #7: "a fairly obvious reason" is removed because of `fairly`, though it assesses nothing. List E is left as is (the plan's list); the cost is one factual sentence in 30. #25 had a lone forename the depersonaliser missed; it is shown here as [forename], and committed event quotes are also screened for leftover names.

## Labels (what the tribunal decided)

From the conclusions and remedy text only (everything after the facts span, plus any remedy judgment sharing the case
number), never the facts span. Labeller `rules-v1` (`data-pipeline/labels.py`), no model:

- `upliftApplied`, `upliftPct`: regex v2 (`fhtext.uplift_awarded`), joined across judgments by case number. Kept only
  with a verified quote of the tribunal's sentence.
- `codeBreachesFound`: engine rule ids for which a tribunal-voice sentence (not a statute or Code recital, a party
  submission, a question or a citation) names the duty, carries a failure signal, and has the Acas Code, s.207A or an
  uplift within three sentences.
- `breachesRejected`: the same, with a compliance signal ("complied with", "no failure", "not unreasonable", "not well
  founded").
- Every label carries a quote that is a whitespace-normalised substring of the depersonalised text it came from
  (`ok: true`); a label whose quote fails is dropped, not kept.

No human labeller and no outside re-run (decision of 2026-12-15). A second-model agreement check, if run, is reported
only in `eval/AGREEMENT.md`, not in the headline.

## Extraction (what the employer did and when)

`data-pipeline/extractFacts.py` (`facts-v1`), rules only, over the masked facts (and, for comparison, the unmasked facts).
It emits engine `CaseFacts` (`src/engine/types.ts`), `source: 'replay'`, each event with its sentence as the quote.
Dates with a day are kept; a date known only to the month is stored as `on: null` with a note, so day-based deadline
rules don't fire on it. Undated sentences that state a status either way ("no appeal was offered", "was dismissed
without a hearing") become `happened: false` facts. Silence is never turned into a breach: the engine runs in
`mode: 'findings'`, where a step the facts never mention is "silent", not missed. `asOf` = the decision date.

## Metrics (recomputed by `npm run eval` from stored extractions and gold labels)

| Metric | Definition |
|---|---|
| Scored coverage (headline) | Share of (judgment, rule) pairs the tribunal addressed (found or rejected) where the engine returns met or breached, so the pair can be scored |
| Unaddressed flags (headline) | Engine breaches on rules the tribunal never addressed: count and mean per judgment, shown in the same table |
| Recall, precision, F1 per family | On scored pairs. TP = found and breached; FN = found and met; FP = rejected and breached. Wilson 95% CI. Masked (headline) and unmasked |
| Recall over all found | TP / every breach the tribunal found, counting silent pairs as misses (the end-to-end figure) |
| Scored pairs per family | Shown beside every recall figure; a family with fewer than 15 scored pairs is shown but not used in the headline sentence |
| Uplift-exposure accuracy | Engine exposure = any breach flagged, against `upliftApplied`. Accuracy, sensitivity, specificity with CIs |
| Band calibration | Held-out judgments with an applied uplift and an engine flag: share whose percentage lies inside the meter band (`upliftBand`, training-only corpus stats) |
| Lead time | Working days from the engine's breach date to the dated outcome, for true positives: median and IQR |
| Masker load | Facts sentences removed, as a share |

Families: notice (¶9–10), hearing (¶11–12), companion (s.10), investigation (¶5–6), decision (¶18), appeal (¶22, ¶26,
¶29, ¶4), independence (¶27, ¶43), grievance (¶32–40, ¶45). See `eval/families.ts`.

**Baselines, on the same facts:**
- (b) SLA timer (`eval/slaTimer.ts`): a JSM-style clock. Flags the hearing rule when the hearing comes more than 10
  working days after the first notice or proposed date (or never, while the record runs on), the appeal-delay rule for
  appeals, and the grievance-meeting rule for grievances. It reads no content, people or status facts.
- (c) Keyword rule (`buildEval.keyword_flags`): flags a rule when one facts sentence holds its keyword and a negation word.
- (a) Claude alone: optional; if run, its exact prompt is in `eval/baselines/PROMPT.md` and it is scored the same way.

**Extraction quality:** events on held-out judgments are checked by hand after the run (kind and date precision);
quotes are verbatim by construction.

## Stopping rule

One held-out run, after the extractor and labeller are frozen on training. It is published whatever it shows, with the
misses in `eval/MISSES.md`. No changes after that run; any later fix is reported as post-freeze, with both numbers.

## Licence

Contains public sector information licensed under the Open Government Licence v3.0 (employment tribunal decisions,
GOV.UK). Personal names removed; parties appear by role.
