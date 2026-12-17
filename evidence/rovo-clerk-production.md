# The Procedure clerk agent on the production install

Both runs were on one-atlas-ztiw with the production install. Rovo was opened from the top bar on FAIRH-21 (a replay of 1601699/2018, where the appeal was heard by the manager who investigated), and the agent was changed to **Procedure clerk**.

## Run 2: 2026-12-17, about 06:21 GMT, app version 3.10.0

Prompt: `What is the next procedural step on FAIRH-21, and when did each earlier step happen?`

Answer (verbatim; screenshot `rovo-clerk-production.png`):

> The next procedural step on FAIRH-21 is to choose an appeal manager who has not been involved in the case before.
>
> This is based on paragraph 27 of the Acas Code: "The appeal should be dealt with impartially and, wherever possible, by a manager who has not previously been involved in the case."
>
> The earlier steps on record are:
>
> - Concern raised: Wed 18 Nov 2026
> - Fact-finding: Tue 24 Nov 2026
> - Written notice: Tue 24 Nov 2026
> - Hearing: Wed 25 Nov 2026
> - Decision in writing: Wed 25 Nov 2026
> - Appeal offered: Thu 17 Dec 2026

Every date matches the Fair Hearing panel's track on the same screen (18 Nov, 24 Nov, 24 Nov, 25 Nov, 25 Nov, 17 Dec), and the panel shows the same next step: the appeal is blocked until someone who wasn't involved is chosen.

## Run 1: 2026-12-17, about 02:25 GMT, app version 3.8

Prompt: `Can FAIRH-21 move to an outcome now? If not, what is missing and what should we do next?`

The agent said yes, the case could move to an outcome, and quoted paragraph 27 for the appeal still to come. Moving FAIRH-21 from In Review to Outcome Determination straight after returned **HTTP 204**, so Jira agreed. That answer gave the hearing date as Thu 17 Dec 2026 (the day of the run) when the record says Wed 25 Nov. The next-step action now returns every step on record with its own date, and the agent's instructions say to take dates only from action results. Run 2 is the same agent after that change.
