# What the benchmark shows (training split)

**In one line:** judgments rarely state procedural facts in a form a rule-based reader can pick up, so reading a judgment's
findings of fact the engine flags only 6 of the 290 failures our labeller found (all 6 correct, a small sample: 95% CI 61–100%); a keyword search finds more (175) because it flags almost everything, and it can't block a step.

`npm run eval -- --split training` reproduces every figure below and prints MATCH against `published-metrics.json`.

| | Found by the tribunal and flagged | Precision when it flags | Flags on rules the tribunal never addressed |
|---|---|---|---|
| Fair Hearing (masked findings of fact) | 6 of 290 | 6 of 6 (100%) | 147 across 2,273 judgments |
| Keyword baseline | 175 of 290 | 175 of 198 | 11,041 (it flags 99% of judgments with no uplift) |

Why the gap is about reading, not about the check:
- Fair Hearing decides from dated steps: an invitation sent, a meeting held, a letter with or without the right of appeal, who
  heard the appeal. In an HR space those steps are recorded as they happen. In a published judgment they are told as a story,
  often only in the conclusions, which the benchmark masks out on purpose so it doesn't read the tribunal's verdict.
- A step the findings don't mention is treated as unknown, never as missing, so the engine stays silent rather than guess.
- The keyword baseline matches words like "appeal" near "not". That finds more of what tribunals criticised, and also flags nearly
  every judgment, and it has nothing to say before the step happens.

Labels come from a rule-based labeller (`rules-v5`, the version in `eval/gold-labels.jsonl`) reading each judgment's conclusions; no person checked them. The held-out ids
(150 judgments, listed in `eval/heldout.ids.txt`) were set aside before any tuning; labels and extractions were built for the 2,273 training
judgments only, so every figure here is a training figure. The procedure check itself is shown on real cases in the app's replays (`src/casebook/`,
`eval/REPLAYS.md`), where each published case is rebuilt step by step and Fair Hearing refuses on the day the employer took the
step the tribunal penalised.
