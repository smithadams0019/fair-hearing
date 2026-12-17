# Fair Hearing: design direction (apple-design review of the plan, before build)

## Review of the plan's identity
- **High (craft): the planned palette is a template.** Warm cream + high-contrast serif headings + a red-brown accent is the most
  common generated look (apple-design craft lens, "Is it a template?"). The plan itself flagged the risk (§6). **Change:** cool ledger
  stock instead of cream; serif only where the product quotes the law (¶ roundels, verbatim Code text), never for our own headings.
  That gives the serif a reason: serif = the instrument speaking, sans = Fair Hearing speaking.
- **Medium: "Bundle p.14" page references would be invented numbers.** Dropped. Bundle tabs carry true facts instead (letter,
  instrument, status and date).
- **Medium: horizontal rail of 8 stations doesn't fit a Jira issue panel (often 380–640 px).** The panel uses the rail as a vertical
  bundle index (roundel · step · date), which is how a hearing bundle's index actually reads. The horizontal rail is used where
  there is room: the Casebook replay at ≥ 960 px.
- **Accessibility (`accessibility.md › Vision`):** "Convey information with more than color alone." Every state has a shape and a
  word: done ● filled disc + date; due ○ open ring + "due"; missed ■ notch + the HELD stamp text; not applicable ◌ dashed ring + reason;
  waiting · small dot + "only if …".
- **Contrast (`color.md › Best practices`, `dark-mode.md`: strive for 7:1 on small text).** Computed below; every text pairing ≥ 6:1.

## Tokens
| Role | Light | on paper | Dark | on paper |
|---|---|---|---|---|
| paper (surface) | #F3F4F1 | | #131517 | |
| raised (index rows, inputs) | #FFFFFF | | #1C1F22 | |
| ink (text) | #1B1E22 | 15.2:1 | #E7E8E4 | 14.9:1 |
| muted (secondary text) | #565C63 | 6.1:1 | #A3A9A6 | 7.7:1 |
| rule (lines, decorative only) | #C9CDC6 | 1.5:1 | #3A3F42 | 1.7:1 |
| oxblood (refused / held) | #8A1C2B | 8.3:1 | #F08A93 | 7.6:1 |
| bottle green (done) | #1E5A3F | 7.4:1 | #7CCCA2 | 9.6:1 |
| brass (due) | #7A5410 | 6.1:1 | #E0B04F | 9.2:1 |

Type: Atkinson Hyperlegible (UI and headings, chosen for reading under stress), Newsreader (¶ roundels and verbatim law only),
IBM Plex Mono (dates, day counts, case numbers). All bundled. Scale: 12 mono meta · 14 small · 16 body · 18 next action / portal
body · 22 screen title. Spacing: 4 · 8 · 12 · 16 · 24 · 32 · 48. Radius: 2 px on controls, 0 on sections; sections are separated by
rules, not cards.

## Signature
The **HELD stamp**: oxblood double-ruled box, mono capitals "HELD ¶22", the date beneath, set at −3°, on the refused step only.
One 160 ms settle when it first appears (none under reduced motion). Everything around it stays quiet.

## Screens (one job each)
1. **Procedure panel:** job = "what must I do next, by when, and why". Order: next-action sentence (18 bold) → bundle index rail →
   appeal-manager check → uplift band. Record a step inline under its row (no modal).
2. **Your process (portal):** job = "what happens to me next and what are my rights". 18 px body, 44 px buttons, no findings.
3. **Casebook:** job = "watch a real case go wrong, then see the guard stop it". Left: index of replays; main: horizontal rail,
   scrubber (keyboard operable), the tribunal's words beside the stamp, Open as a case.
4. **Rule book:** job = "show me exactly what the rule says and where it comes from". Bundle tabs per instrument; compare.

## Generated vs crafted (checklist for screenshots)
- No stat tiles, no counts used as decoration, no badges, no gradients, no blur, no emoji, no centred hero.
- Every number on screen is a date, a working-day count, a paragraph, a percentage band with its judgments, or a case number.
- One signature (the stamp). If a screen has two loud things, remove one.
