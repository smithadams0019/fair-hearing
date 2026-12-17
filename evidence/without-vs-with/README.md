# The same move, without and with Fair Hearing

`scripts/withoutVsWith.ts` raises the same request (a dismissal letter sent with no right of appeal) in two HR spaces on one
site and moves each to "Outcome Determination" over Jira's REST API:

- a plain JSM HR space whose case workflow has no Fair Hearing check: Jira lets the case through;
- Fair Hearing's HR space, where the app's check sits on the workflow: Jira refuses and says why, and the case stays in review.

Run output: `2026-12-16-run.txt`.
