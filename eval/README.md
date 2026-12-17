# Evaluation: Fair Hearing against published tribunal judgments

`npm run eval` recomputes every benchmark number from files in this folder and prints `MATCH` when they equal
`published-metrics.json`. It needs no network and no model; the run is deterministic.

```
npm install
npm run eval                      # all splits with stored extractions
npm run eval -- --split heldout   # the 150 held-out judgments only
npm run eval -- --fetch           # also re-fetch every judgment from GOV.UK (needs python3 and pdftotext),
                                  # check its text hash and re-verify every quote
```

## What is measured

For each judgment, the engine reads the tribunal's findings of fact (with judging language removed) as `CaseFacts` and
is evaluated on the decision date in `findings` mode. Its verdict on each Acas Code rule is compared with what the
tribunal decided in its conclusions and remedy sections. The pre-registered protocol, the frozen masker lists, the
metrics, the baselines and the stopping rule are in [PROTOCOL.md](PROTOCOL.md).

Inputs are the tribunal's findings of fact with judging language removed, not the employer's own file.

## Files

| File | What it holds |
|---|---|
| `PROTOCOL.md` | The pre-registration, committed with the held-out ids (the freeze commit) |
| `heldout.ids.txt`, `heldout.sha256` | The 150 held-out GOV.UK paths and the SHA-256 of each canonical text |
| `training.ids.txt` | Every other in-scope judgment with a facts span |
| `split.summary.json` | Pool size and the drawn count per stratum and country |
| `gold-labels.jsonl` | One line per judgment: uplift applied and percentage, Code breaches found and rejected (engine rule ids), each with a verified quote |
| `extractions/<judgmentId>.json` | Engine `CaseFacts` from the masked and the unmasked facts, plus the keyword baseline's flags |
| `published-metrics.json` | The numbers `npm run eval` must reproduce |
| `out/metrics.json`, `out/misses.json` | Written by each run (`out/impact.json` by `impact.py`) |
| `RESULTS.md` | What the training run shows, in plain words |
| `REPLAYS.md` | How the casebook replays in `src/casebook/` were chosen |
| `IMPACT.md` | Corpus counts (training split): uplifts applied, appeal officers involved earlier, median uplift |
| `ENGINE-REQUESTS.md` | Engine changes the benchmark asked for |

The pipeline that builds these files is in `data-pipeline/` (Python 3, standard library only, plus `pdftotext`):
`harvest.py` → `corpus.py` → `freeze.py` → `buildEval.py`. Raw judgment text is never committed; anyone can rebuild it
from the GOV.UK paths.

## People

Names are replaced by consistent pseudonyms per judgment ("the Claimant", "Manager A", "Manager B", ...) by
`fhtext.depersonalise`, which is deterministic. Every committed quote is a whitespace-normalised substring of the
depersonalised canonical text of the judgment it cites.

## Licence and source

Contains public sector information licensed under the Open Government Licence v3.0 (employment tribunal decisions,
GOV.UK). Personal names removed; parties appear by role.
