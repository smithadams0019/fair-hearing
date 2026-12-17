# Fair Hearing

Disciplinary and grievance cases in Jira Service Management, kept to the procedure in the Acas Code of Practice and the Employment
Relations Act 1999. Jira won't let a case reach an outcome while a step the Code asks for is missing.

## The problem

When an employment tribunal finds an employer unreasonably skipped a step in the Acas Code on disciplinary and grievance procedures,
it can raise the award by up to 25% (TULRCA 1992 s.207A). The steps are simple and the failures are avoidable: no written
invitation, no meeting before the decision, a dismissal letter with no right of appeal, an appeal heard by the manager who
investigated. Single employment tribunal claims rose 33% year on year in July–September 2026, and the single-claim open caseload is up
48% to 77,000 (MoJ Tribunal Statistics Quarterly).

HR teams can run these cases in Jira Service Management HR spaces, which have a Case work type and a case workflow. Nothing in that
workflow knows the Code: a case can move to "Outcome Determination" with no meeting on record.

## How it works

- **Procedure panel** on every case. One plain sentence says what is blocked or what comes next, with one button to record it, and
  the case's state as a stamp: Blocked, On track or Closed. The steps are a checklist; finished steps fold away. "Why?" shows the
  Code's own words, the source, and what tribunals did about that failure in published judgments.
- **Jira refuses the step.** A workflow validator re-runs the check whenever a case moves to an outcome or closes. If a step is
  missing, Jira refuses with the reason, for example: "the dismissal letter must give the reasons and the right of appeal (Acas
  Code ¶22)". If the check itself fails, the step is refused.
- **Who hears an appeal.** Pick an appeal manager and Fair Hearing looks for earlier involvement in the case record (who
  investigated, chaired the meeting, decided) and in Jira (comments, assignments, edits on the case and its linked work items).
  Only a project administrator can keep an involved appeal manager as an exception, with a written reason that stays on the case
  record and shows on the panel.
- **The employee's side.** On the customer portal, "Your process" shows dates, time, place and rights in plain words, never notes
  or findings. "My companion can't make that date" checks a new date against the five working days in ERelA 1999 s.10(5), using the
  bank holidays of England and Wales or Scotland, and tells HR straight away.
- **Home page.** Your open cases, blocked ones first, each with its state and next step. A second tab replays published tribunal
  cases day by day, opening on the day the employer took the step the tribunal penalised.
- **Search.** `issue in procedureAtRisk()` and `procedureStatus = "held"` in any JQL filter or dashboard.
- **Settings.** The default nation for new cases, every check with its source text, the 2015 Code beside the 2026 consultation
  draft, and a download of each case's record, with a page that checks every entry against the one before it, offline.
- **Rovo, MCP and Automation.** The Procedure clerk agent, six MCP tools and an Automation action call the same check as the
  validator, so a person, an agent and a rule get the same answer.

The engine (`src/engine/`) is pure TypeScript: no network, no clock, no model. Rules are data (`src/engine/rules/*.json`), and a
test checks every quote against the fetched source text in `sources/`. Working days use the gov.uk bank holiday calendars for
England and Wales, Scotland and Northern Ireland, 2016–2029, bundled with the app. The app makes no outbound calls.

## Install

**[Install Fair Hearing](https://developer.atlassian.com/console/install/cd5f6058-5b18-4746-a407-1e98e77139ec?signature=AYABeD%2FwcnobG8v6zSl3SA9TnnEAAAADAAdhd3Mta21zAEthcm46YXdzOmttczp1cy13ZXN0LTI6NzA5NTg3ODM1MjQzOmtleS83MDVlZDY3MC1mNTdjLTQxYjUtOWY5Yi1lM2YyZGNjMTQ2ZTcAuAECAQB4CxqLTo9l4lqXuFjNim1xJM%2Bp%2F3TVP9xHS2BrU5DRRucB7b705sfugzgCAVM%2BFOiH1QAAAH4wfAYJKoZIhvcNAQcGoG8wbQIBADBoBgkqhkiG9w0BBwEwHgYJYIZIAWUDBAEuMBEEDJP3jhATVJEC4mTszwIBEIA7A8Y%2FdQvHcOIwndJ2GLia4GoYv4tisRJismJf2TJE2poKpLgE3ARkt%2Bvx9nH4u3II3VLrVAUxsTk1pecAB2F3cy1rbXMAS2Fybjphd3M6a21zOmV1LXdlc3QtMTo3MDk1ODc4MzUyNDM6a2V5LzQ2MzBjZTZiLTAwYzMtNGRlMi04NzdiLTYyN2UyMDYwZTVjYwC4AQICAHi9bVMAkme4qVQX1fQHo6ePw3H40A7cGfz7yrmSfBWMXgGz59KV4m6BIoi%2Fn1og4AflAAAAfjB8BgkqhkiG9w0BBwagbzBtAgEAMGgGCSqGSIb3DQEHATAeBglghkgBZQMEAS4wEQQM2NRkVysXZpXlWPZ1AgEQgDsR0a2R9Q5znr1EVd7tUFBymzsfHQg8XXiI00hr2GwXzEFJ10URV2lDbdqpD6r%2FGUM7pMQMjCXM4xgFsAAHYXdzLWttcwBLYXJuOmF3czprbXM6dXMtZWFzdC0xOjcwOTU4NzgzNTI0MzprZXkvNmMxMjBiYTAtNGNkNS00OTg1LWI4MmUtNDBhMDQ5NTJjYzU3ALgBAgIAeDYASx0XCjkny4iLV6vz%2BKtEGSGT6kdt0QRpkn6D%2FlVEAbbbc1mc9vJtDWLgD7H%2FUJUAAAB%2BMHwGCSqGSIb3DQEHBqBvMG0CAQAwaAYJKoZIhvcNAQcBMB4GCWCGSAFlAwQBLjARBAzd3E6gC9WoC8UNAIcCARCAO7OdC5XI99ysexhoPlw4qxLmxMNCeYNxJoZ%2BPVrSM6SErnPJ3Sc49V1oMxeb1uZNP8zhAoVSUDeJ15FGAgAAAAAMAAAQAAAAAAAAAAAAAAAAAN4atMMFiCiotUlbA9AtMxn%2F%2F%2F%2F%2FAAAAAQAAAAAAAAAAAAAAAQAAADJR5jgLVtiqUrcGtFq3A0DnxF2vGGtiIsuzTc4lbU4%2FvSbKq61BS8fSE826zp6Ydb8SoyvH5doRKKs%2FHb7Obev7VIA%3D&product=jira)** as a site administrator, on a Jira site with **Jira Service Management**
(it adds the guard to an HR space's workflow, so it needs admin scopes). Then Apps → Fair Hearing → **Try it on a tribunal case**.
The three-minute path for judges is in [docs/JUDGES.md](docs/JUDGES.md).

## Evaluation

Two kinds of evidence:
- **Replays of published tribunal cases** (`src/casebook/`, `eval/REPLAYS.md`). Each case is rebuilt from the judgment's findings of
  fact, step by step with real dates, and Fair Hearing refuses on the day the employer took the step the tribunal penalised. In the
  training judgments, tribunals applied an Acas uplift in 403, a median of 20% (`eval/IMPACT.md`).
- **A reading benchmark on 2,273 judgments** (`eval/RESULTS.md`). It asks a different question: can the engine find a failure from
  a judgment's prose findings of fact? Rarely: judgments seldom state dated steps in a form a rule-based reader can pick up, so it
  flags 6 of the 290 failures our rule-based labeller found (all 6 correct; 95% CI 61–100%). A keyword search flags 175, and also
  99% of the judgments where no uplift was applied. In an HR space the engine doesn't read prose: it checks steps HR records.

```
npm install
npm run eval -- --split training     # prints MATCH against eval/published-metrics.json
```

## Development

```
npm install
npm test                # Vitest: engine, rules, calendars, back end
npm run build:ui        # Custom UI into static/app
npx playwright test     # every screen and state at three widths, light and dark, with axe
forge deploy && forge install
```

`scripts/liveSmoke.ts` drives a development install over REST and checks what Jira itself does (27 steps).

Contains public sector information licensed under the Open Government Licence v3.0 (employment tribunal decisions, GOV.UK). Personal
names removed; people appear by role.

MIT licence.
