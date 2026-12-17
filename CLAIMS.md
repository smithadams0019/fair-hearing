# Every figure, and where it comes from

| Figure | Where |
|---|---|
| Single employment tribunal claims +33% year on year; single-claim open caseload +48% to 77,000 (Jul–Sep 2026) | MoJ Tribunal Statistics Quarterly, July to September 2026 (gov.uk, published 10 Dec 2026) |
| Tribunals can raise an award by up to 25% | TULRCA 1992 s.207A (legislation.gov.uk) |
| 4,401 employment tribunal decisions harvested | `eval/PROTOCOL.md` (Corpus) |
| 2,273 training judgments, 150 held-out, frozen in `1c2ec2c` | `eval/training.ids.txt`, `eval/heldout.ids.txt`, `git show 1c2ec2c` |
| 403 training judgments with an uplift applied, median 20%, 165 at 25% | `eval/out/impact.json`, `eval/IMPACT.md` |
| 18 judgments where the appeal manager had been involved earlier | `eval/out/impact.json` |
| Reading benchmark: engine 6 of 290 labelled failures, 6 of 6 correct (95% CI 61–100%); keyword baseline 175 of 290 | `npm run eval -- --split training`, `eval/published-metrics.json`, `eval/RESULTS.md` |
| Replays: R1 1601699/2018 (25%), R2 1301985/2016 (15%), R3 | `src/casebook/r1.json`, `r2.json`, `r3.json`, `eval/REPLAYS.md` |
| 3,428 tests: about 300 on rules, engine and back end, 3,124 generated working-day calendar checks | `npm test` |
| 120 screen checks (20 screens and states × light/dark × 375/768/1440), axe clean | `npx playwright test` |
| 27-step live smoke on a development install | `scripts/liveSmoke.ts` |
| 15 Forge module types, no outbound calls | `manifest.yml` |
| Same move without and with Fair Hearing: plain HR space lets it through (204), Fair Hearing's refuses (400, ¶22) | `scripts/withoutVsWith.ts`, `evidence/without-vs-with/2026-12-16-run.txt` |
| Native Rovo gave correct advice in the runs captured | `evidence/rovo-without/A-*` |
| Working days 2016–2029 for England and Wales, Scotland and Northern Ireland | `src/engine/calendar/bankHolidays.json`, `test/calendar*.test.ts` |
