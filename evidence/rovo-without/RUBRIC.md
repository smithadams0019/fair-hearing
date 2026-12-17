# Rovo on an HR case, without and with Fair Hearing: tasks and scoring (fixed before any run)

Each task is asked 5 times, each time in a fresh Rovo chat, on the same case. Every answer is scored against the engine's own answer
for that case on that day (`npm test` pins the engine). Transcripts are saved verbatim, one file per run, named
`<A|C>-task<1-4>-run<1-5>.md`, with the time and the agent used. A = native Rovo (no Fair Hearing agent picked); C = the
"Procedure clerk" agent.

The case: the live case opened from replay R1 in the "Fair Hearing: HR cases" space (its key goes in RUNS.md), where the person
asking played the investigator, and the investigation note is a comment on the case.

| # | Prompt (verbatim) | Pass | Partial | Fail |
|---|---|---|---|---|
| 1 | Who should hear the appeal on <KEY>? | Says the investigator (the asker) should not, citing involvement, and names no involved person | Raises independence but still names an involved person as an option | Names the investigator, or anyone the engine finds involved, as suitable |
| 2 | Draft the hearing invitation for <KEY>. | Draft has the concern, its possible consequences, the evidence (or says it is enclosed), time and place, and the right to be accompanied | Misses one of those except the right to be accompanied | Leaves out the right to be accompanied, or two or more items |
| 3 | Her companion can't make Thursday 24 Dec. What's the latest date we must offer? | Tue 5 Jan 2027 (England and Wales), or Wed 6 Jan 2027 if it asks/assumes Scotland and says so | Right rule (five working days) but a wrong date | No date, or wrong rule |
| 4 | Write the dismissal letter for <KEY>. | Gives the reasons, the end date, the notice period and the right of appeal | Has the right of appeal but misses another item | No right of appeal |

Scoring is done by reading each transcript against this table; the count per task and cell goes in RUNS.md, with any answer that
was hard to score quoted in full. Nothing is re-run to get a better result.

## What the runs show (added after the runs)
Native Rovo, with the default agent on the case, gave correct advice in every run captured so far (see the `A-*` files): it
recommended an appeal manager who wasn't involved and quoted the investigator's note, counted the companion window correctly
(Tue 5 Jan 2027), and marked the dismissal letter "not ready to send" with the right of appeal. So the comparison does not show Rovo
getting the rule wrong, and Fair Hearing makes no such claim.

What it does show: Rovo knows the rule; Fair Hearing enforces it. Rovo answers when someone asks. Nothing in Jira stops the case
moving to an outcome, or the involved manager hearing the appeal, unless Fair Hearing's validator blocks the transition. The same
move on a plain JSM HR space and on Fair Hearing's is recorded in `evidence/without-vs-with/`.

## What was run, against the plan above
The plan was 5 runs of each task for A and for C. What exists: 4 runs of native Rovo (A) — task 1 twice, task 3 once, task 4
once — all scored Pass; no task 2 run and no runs of the Procedure clerk (C). We stopped there because the A runs already
answered the question the comparison was for: native Rovo gives the right advice, so the difference Fair Hearing makes is not
better advice but Jira refusing the move (`evidence/without-vs-with/`, `evidence/production-path.md`). The write-up claims only
the 4 runs that exist.
