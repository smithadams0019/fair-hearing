# The judge path on the production install

Run 2026-12-17, about 01:10 to 01:16 GMT, as the app owner on one-atlas-ztiw (Jira Service Management, HR space), with the
production version (3.2.0) installed from the shared installation link and no development install on the site.

1. Apps → Fair Hearing: "No cases tracked yet", with **Try it on a tribunal case**.
2. Try it on a tribunal case: "FAIRH-20 is ready in FAIRH. The dates are moved to today and it is waiting in In Review."
   The home page then leads with "FAIRH-20 can't move to an outcome yet. There's no written invitation on record."
3. Move FAIRH-20 to Outcome Determination (Jira REST, as the signed-in user): **HTTP 400**, status stays In Review:
   "Fair Hearing: there's no written notice of the disciplinary case on record. Acas Code ¶9 asks for one before the hearing.
   Record it on the Procedure panel, then try again."
4. Learn from tribunal cases: the three replays list "Swansea (England and Wales), 2019", "England and Wales, 2017" and
   "England and Wales, 2021"; "Open this case in my HR space" opens a replay as a new case.

The site had earlier carried a development install whose guard was still on the HR workflow. Opening a case now removes a
guard left by another environment before adding this install's own, so step 3 returns only Fair Hearing's refusal.

Continued on the same install, 01:16 to 01:19 GMT:

5. FAIRH-20's Procedure panel: Blocked, "There's no written invitation on record." Record the invitation (Save) → "No meeting
   has been held yet, so there can't be a decision." Record the meeting → "The dismissal letter doesn't tell the employee they
   can appeal." Record the right of appeal: Save does nothing until the statement "The outcome letter gave the reasons and told
   the employee they can appeal, how and by when." is ticked; ticked, it saves and the panel reads "Nothing is due right now".
6. The same move to Outcome Determination: **HTTP 204**, status Outcome Determination.
7. FAIRH-21 (replay of 1601699/2018, opened from Learn from tribunal cases), Choose myself as appeal manager: "This appeal needs
   someone who wasn't involved. You carried out the investigation on Tue 24 Nov, so you shouldn't hear the appeal."
