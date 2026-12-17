# Fair Hearing privacy policy

Last updated: 17 December 2026

Fair Hearing is a Forge app for Jira Service Management. It runs on Atlassian's infrastructure and makes no calls outside
Atlassian.

## What it stores

For each case you choose to track, Fair Hearing keeps the following in Forge storage (Forge SQL and the Forge key-value store),
inside your Atlassian site's app data:

- the procedure steps recorded on the case: the kind of step, its date, the statement ticked when it was recorded, the meeting
  date, time and place, and the Atlassian account ID of the person who recorded it;
- the people with a role in the case (for example the appeal manager), by Atlassian account ID and display label;
- any exception recorded by a project administrator, with its written reason;
- notes the employee sends from the customer portal (for example that their companion can't make a date, with a proposed date);
- a tamper-evident record of each of these entries;
- one setting: the nation whose bank holidays new cases use.

It does not store the case's description, comments, attachments or findings. It reads Jira (work items, comments and change
history on the case and its linked work items) to check whether an appeal manager was involved earlier, and doesn't keep what it
reads.

## Who can see it

People who can see the case in Jira see its panel. The employee who raised the request sees their own dates and rights on the
customer portal, never notes or findings. Nothing is shared with the app's developer or any third party.

## How long it is kept

Until the case is deleted or the app is uninstalled. Uninstalling the app removes its data under Atlassian's Forge data
retention rules. Anyone who can open a case can download its record from the panel.

## Personal data

Atlassian account IDs are personal data. Fair Hearing uses them only to show who did what on the case. Requests about personal
data: open an issue at https://github.com/smithadams0019/fair-hearing/issues.
