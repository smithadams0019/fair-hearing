# Trying Fair Hearing in three minutes

You need a Jira site with Jira Service Management. One account is enough: the app makes its own HR space and lets you act as HR
and as the employee.

1. **Install** from the install link and open **Apps → Fair Hearing**. With no cases yet you'll see "No cases tracked yet".
2. Press **Try it on a tribunal case**. The app creates an HR service space called "Fair Hearing: HR cases", puts its check on the
   case workflow, and rebuilds a published tribunal case (an employee dismissed by letter, with no meeting and no right of appeal)
   with the dates moved to today. A green message says which work item it made. Press **Open** on it.
3. On the work item, open the **Procedure** panel. The red **Blocked** stamp and one sentence say what is missing; **Why?** shows
   the Code's words and what tribunals did about it.
4. Move the work item to **Outcome Determination**. Jira refuses and says why. That refusal is the app.
5. Press the panel's main button (for example **Record the invitation**), fill in the short form and save. Do the same for the
   meeting. The stamp turns **On track**, and the same transition now goes through.
6. Press **Open the employee's page** in the panel footer. This is what the employee sees: dates and rights, never notes. Press
   **My companion can't make that date** and pick a day: the answer comes at once, and the HR panel updates.
7. Back on the panel, under **Who will hear an appeal**, press **Choose myself**. If you were involved earlier the card says so and
   why.

Optional:
- **Apps → Fair Hearing → Learn from tribunal cases**: published cases replayed day by day, opening on the day the employer took
  the step the tribunal penalised.
- **Jira settings → Apps → Fair Hearing settings**: the checks with their source text, the 2026 draft Code, and **Download the
  record** (a page that checks the case record offline).
- **Rovo**: the **Procedure clerk** agent. Ask "What may we do next on <key>, and by when?".
- **Automation**: add the action **Check a case step** to a rule.
- **JQL**: `issue in procedureAtRisk()`.
