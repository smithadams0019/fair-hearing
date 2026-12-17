# Fair Hearing's Automation action on the production install

Run 2026-12-17, 04:45 GMT, on one-atlas-ztiw with the production install, as the site admin.

- Jira settings → Global automation → Create flow → from scratch. Trigger: **Manual trigger from work item**. Action: **Check a case
  step** (Fair Hearing's `automation:actionProvider` action), after connecting Automation to Fair Hearing. Flow enabled.
- On FAIRH-22 (replay of 1301985/2016, blocked: no written invitation on record), Automation → run the flow.
- The flow's audit log (screenshot `automation-production.png`): audit record 0ad547fa-dae8-4842-be4b-722b860fe45b, scope
  "Fair Hearing: HR cases", **Success**, 2 steps in 2.64 s: Manual trigger from work item ✓, **Check a case step ✓ "Action
  executed successfully"**.

The action calls the same engine as the workflow validator; the scripted live run (`evidence/smoke/`, step 13) shows it returning
the same refusal, word for word, as Jira's own validator.
