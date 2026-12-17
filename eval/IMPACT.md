# Impact counts (training split)

Source: `data-pipeline/impact.py`, run over the 2,273 training judgments (England and Wales and Scotland, 2016–2026). The JSON it
prints is saved in `eval/out/impact.json`. Gold labels come from each judgment's conclusions and remedy sections, each with a quote
checked against the judgment text.

| Figure | Count |
|---|---|
| Judgments where an Acas uplift was applied | 403 (402 cases) |
| Uplift applied, median | 20% (middle half 10% to 25%) |
| Uplift of the maximum 25% | 165 |
| Judgments where the tribunal found the appeal manager had been involved earlier | 18 (12 of them with an uplift) |
| Judgments that state the uplift in pounds | 94, totalling £942,907 |

Contains public sector information licensed under the Open Government Licence v3.0.
