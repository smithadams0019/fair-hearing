# Casebook replays: how they were chosen

Replays live in `src/casebook/r1.json`, `r2.json`, `r3.json` (and `r1g.json` if one exists; see below). All come from
the **training** split; `data-pipeline/casebook.py` refuses a held-out judgment. Each event quote is the full verbatim
sentence (or run of consecutive sentences) of the depersonalised facts span that holds the snippet in the spec, and the
builder re-reads every date from its own quote. People appear as "the Claimant" or "Manager X"; a step the findings
don't record is left out, never filled in. `npx tsx eval/replayCheck.ts` plays each one forward and prints the first
date the expected rule refuses; `test/evalReplays.test.ts` pins it.

Candidates came from `data-pipeline/replaySearch.py` (and two sharper scans for R3 and R1g) over the training split,
then by reading the facts of each shortlisted judgment.

## R1: ¶27, the appeal heard by someone already involved (headline)

**Chosen: 1601699/2018** (England and Wales, Swansea; decided 2019-06-26; uplift 25%).
Manager B ran the investigation meeting on 25 June 2018, chaired the disciplinary meeting on 26 June and told the
Claimant she was dismissed, then heard her appeal on 23 July; the outcome was confirmed on 14 August. The tribunal named
¶6, ¶11 and ¶27: "the appeal was not dealt with impartially by a manager who was not previously involved in the case –
paragraph 27", and "yet Manager B had been involved from the very outset". Replay: ¶27 refuses on 2018-07-23, the
appeal date, and not before.

Considered and not chosen:
- 4102300/2018 (Scotland, 10%): the appeal was considered by a consultant, but the outcome letter was signed by the
  dismissing manager as "my decision". Good facts, but the decision-maker is one step removed from the hearing; it led
  to engine request 1 (now done) rather than the headline.
- 4102759/2023 (Scotland, 15%): one manager investigated, decided and heard the appeal, but two people share a surname
  in the judgment and the pseudonyms come out inconsistent; not safe for a headline.
- 3315921/2019 (20%) and 1302132/2022 (15%): the appeal officer had earlier involvement, but the dated sequence was
  thinner than 1601699/2018.

## R2: no appeal offered and no hearing (¶9–12, ¶22)

**Chosen: 1301985/2016** (England and Wales; decided 2017-05-30; uplift 15%).
The owner posted a dismissal letter on or around 12 April 2016 (dated 8 April); "The letter did not inform the claimant
that she had a right of appeal." No meeting was held. The tribunal: "This failure related to every stage of the
process: there was no proper investigation (paragraph 5 of the Code), the claimant was not afforded the right to a
hearing or to answer the allegations against her (paragraphs 9-17), and there was no right of appeal (paragraph
26-29)." Replay: ¶22 (no right of appeal) refuses on 2016-04-12, with the notice and hearing rules, and not before.

Considered: 2603993/2020 (20%, "The claimant was not offered the right of appeal"), 3307227/2018 (20%, "no appeal was
offered"), 4104585/2020 (25%). 1301985/2016 was picked because the tribunal ties the failures to paragraph numbers in
one sentence and the facts give the dismissal date.

## R3: s.10 companion postponement refused

**Chosen: 3313138/2020** (England and Wales; decided 2021-12-06; uplift 25%).
The disciplinary hearing "was then rescheduled for 21st July 2020 when the claimants chosen companion, Manager J, was
unavailable. The claimant requested that the disciplinary hearing be further rescheduled and reminded the respondent
that its disciplinary policy made provision for a hearing to be rescheduled where an individual’s companion was
unavailable." He did not attend; he was dismissed by letter on 24 July 2020. The tribunal: the manager's "refusal to
reschedule the meeting due to the claimant’s companion’s unavailability essentially deprived the claimant of an
opportunity to put his case at a disciplinary hearing".

What the replay can and cannot show: the findings give no alternative date proposed by the Claimant, so the s.10(4)
rule (which turns on that date) cannot be judged and is not invented. The replay refuses on ¶11–12 (a dismissal with no
hearing the Claimant could attend) on 2020-07-24. Engine request 4 asks for the s.10 rule to show as "silent" rather
than "not applicable" in this situation. The refusal itself is quoted from the tribunal's conclusions (marked in the
event note); the conclusions call the manager by a different pseudonym from the findings (two people in the judgment
share a surname), so the refusal event names nobody.

Considered and rejected after reading: 1602386/2019 (the companion was not an eligible worker), 2302095/2019 (the
refusal to reschedule was about pay, not a companion), 2601807/2017 (the employer did rearrange for the representative),
2603272/2023 (no refusal; no uplift).

## R1g: earlier involvement only through the investigation report or minutes

**None found; R1g is dropped (and with it the graph-flip claim).** Two searches over the training split: the
`replaySearch.py R1g` pattern, and a wider scan of every sentence (facts and conclusions) that mentions note-taking,
minute-taking, or reading, writing or receiving the investigation report, within a sentence of an appeal or hearing
role and an independence or involvement word. 14 judgments matched; read one by one:
- 3304188/2022 (25% uplift) is the nearest, and it is the opposite of R1g: "We find that KH had significant
  involvement in that; it is clear she was not just taking the minutes and we find this significant in terms of her
  subsequent role as the appeal officer as she was clearly not independent." The involvement was more than the minutes.
- The other 13 mention a note-taker or report author at a hearing or appeal with no finding that this made the appeal
  or hearing manager not independent (for example "A note-taker from the HR department is a usual and uncontroversial
  practice", 3300377/2017).
No training judgment has a tribunal finding that an appeal or hearing manager's only earlier involvement was through
the investigation report or minutes. Per the plan's rule, independence stays Jira-only.
