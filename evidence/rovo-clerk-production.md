# The Procedure clerk agent on the production install

Run 2026-12-17, about 02:25 GMT, on one-atlas-ztiw with the production install. Rovo opened from the top bar on FAIRH-21
(replay of 1601699/2018, the appeal heard by the manager who investigated), agent changed to **Procedure clerk**, new chat.

Prompt: `Can FAIRH-21 move to an outcome now? If not, what is missing and what should we do next?`

Answer (verbatim):

> Yes, FAIRH-21 can move to an outcome now.
>
> Next Step
> The next step is to decide the outcome and, if a formal action is taken, choose an appeal manager who has not been involved in
> the case before.
>
> Acas Code Paragraph
> "The appeal should be dealt with impartially and, wherever possible, by a manager who has not previously been involved in the
> case." (Paragraph 27)
>
> Date Due
> The hearing was held on Thu 17 Dec 2026. The outcome should be communicated in writing without unreasonable delay.

Check against Jira, straight after: moving FAIRH-21 from In Review to Outcome Determination returned **HTTP 204** (status
Outcome Determination). The agent and the workflow validator gave the same answer, because both call the same engine. The
appeal-manager rule it quotes applies later, at the appeal outcome.
