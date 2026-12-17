---
name: fair-hearing-procedure
description: Use when an agent is about to act on a UK disciplinary or grievance case held in Jira Service Management (drafting an invitation or outcome letter, choosing an appeal manager, moving a case to an outcome, or answering a companion postponement). Calls the Fair Hearing MCP tools first and follows their answer.
---

# Working on an HR case with Fair Hearing

Fair Hearing exposes six MCP tools through Atlassian's Forge MCP endpoint (`https://mcp.atlassian.com/forge/<appId>`). They are
the same checks Jira's workflow validator runs, so an agent gets the answer a person would get.

| Tool | Call it when | It returns |
|---|---|---|
| `fh-check-step` (issueKey, step) | Before moving a case to `outcome`, `dismissal`, `appeal_decided`, `grievance_outcome` or `close`, or before sending the letter that goes with it | `ALLOW …` or `REFUSE (rule ids): message with the Acas Code paragraph` |
| `fh-next-step` (issueKey) | Before drafting anything | The next procedural step, its date if one is set, and the rule set |
| `fh-independence` (issueKey, person) | Before naming an appeal manager | `INDEPENDENT` or `NOT INDEPENDENT (¶27)` with the evidence |
| `fh-companion-window` (proposedDate, nation) | A companion can't attend | The last date the employer must accept (ERelA 1999 s.10(5)) |
| `fh-explain` (ruleId) | Asked why a step was refused | The verbatim paragraph and its source |
| `fh-record-event` (issueKey, kind, date) | Only when told a step has happened | Confirmation and the new status |

Rules for the agent:
1. If `fh-check-step` returns REFUSE, stop. Don't send the letter or move the case. Tell the person the message as returned.
2. Never propose an appeal manager that `fh-independence` marks NOT INDEPENDENT.
3. Dates come from the tools, never from your own counting: bank holidays differ between England and Wales and Scotland.
4. Don't repeat findings or allegations from the case into drafts or chat beyond what the person gave you.
