# Trying Fair Hearing in five minutes

**Needs a Jira site with Jira Service Management. Install as a site administrator.** Trying a tribunal case creates an HR
service space and adds Fair Hearing's check to its case workflow, so the app asks for `manage:jira-project` and
`manage:jira-configuration`. One account is enough: you act as HR and can open the employee's view. No keys, no setup, and no
calls outside Atlassian.

1. **Install** from the install link, then open **Apps → Fair Hearing**. With no cases yet you'll see "No cases tracked yet".
2. Press **Try it on a tribunal case**. The app creates an HR space called "Fair Hearing: HR cases" (or reuses it), puts its check
   on the case workflow and rebuilds a published tribunal case: an employee dismissed by letter, with no meeting and no right of
   appeal (1301985/2016), dates moved to today. A green message names the work item. The home page now leads with
   "<key> can't move to an outcome yet". Press **Open <key>**.
3. On the work item, open the **Procedure** panel. The red **Blocked** stamp and one sentence say what is missing; **Why?** shows
   the Code's words, the source and what tribunals awarded for that failure.
4. Move the work item to **Outcome Determination**. Jira refuses and quotes the Code (for example ¶9, no written invitation). That
   refusal is the app.
5. Press the panel's main button (**Record the invitation**), tick what the letter said, pick the dates and **Save**. The panel
   moves to the next missing step: record the **meeting**, then the **right of appeal** (its form asks you to confirm the
   statement before it saves). Each record keeps your name and the time in the case's tamper-evident record. The stamp turns
   **On track**, and the same move to Outcome Determination now goes through.
6. Press **Employee view** in the panel footer: dates and rights as the employee sees them, never notes. **Open the employee's
   page in the portal** opens the real portal page; **My companion can't make that date** checks a proposed day against the five
   working days the law allows and tells HR at once.
7. The appeal manager check: **Apps → Fair Hearing → Learn from tribunal cases**, choose **The appeal was heard by the manager
   who investigated and dismissed** and press **Open this case in my HR space**. On that work item's panel press **Choose
   myself**. In this replay you play the investigating manager, so the panel says "You carried out the investigation on …, so
   you shouldn't hear the appeal", lists the evidence, and Jira will refuse the appeal outcome. Search for a colleague instead,
   or, as a project administrator, keep yourself as an exception with a written reason that stays on the panel.

More to try:
- **Apps → Fair Hearing → Learn from tribunal cases**: three published cases replayed day by day, each opening on the day the
  employer took the step the tribunal penalised; **Open this case in my HR space** turns any of them into a live case.
- **Jira settings → Apps → Fair Hearing settings**: every check with its source text, grouped by stage; the 2026 draft Code
  side by side; **The record** to download a case's record with a page that checks it offline.
- **Rovo**: chat with the **Procedure clerk** agent, for example "What may we do next on <key>, and by when?".
- **Automation**: add the action **Check a case step** to a rule on the HR space.
- **JQL**: `issue in procedureAtRisk()` or `procedureStatus = "held"`.
- **MCP** (site admin): Atlassian Administration → Connected apps → Fair Hearing → turn on "Expose tools to MCP-compatible apps".
