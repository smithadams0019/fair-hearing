"""Build the casebook replays (src/casebook/<id>.json, CasebookEntry in src/casebook/casebookTypes.ts) from TRAINING
judgments only.

Each event is specified by a short snippet; the builder expands it to the full sentence (or the run of consecutive
sentences) of the depersonalised facts span that contains it, checks it is unique and verbatim, and fails loudly if
not. Finding and uplift sentences are looked up the same way in the text after the facts span. Dates are written by
hand from the quoted sentence; `check_dates` re-reads each date from its own quote (or from the note, when the
sentence gives none and the date is carried from the neighbouring sentence, which the quote then includes).

Usage: python3 casebook.py [r1 r2 ...]
"""
import json, os, re, sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import fhtext as F
import extract as X
from buildEval import doc_text

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUTDIR = os.path.join(ROOT, "src", "casebook")


def sentences_of(text):
    flat = F.norm_ws(text)
    return [flat[a:b].strip() for a, b in F.sentences(flat)]


def find(sents, snippet, span=1):
    hits = [i for i, s in enumerate(sents) if snippet in s]
    if len(hits) != 1:
        raise SystemExit(f"snippet matched {len(hits)} sentences: {snippet!r}")
    i = hits[0]
    return " ".join(sents[i:i + span]) if span > 0 else " ".join(sents[i + span:i + 1])


def build(spec):
    training = {l.strip() for l in open(os.path.join(ROOT, "eval", "training.ids.txt")) if l.strip()}
    held = {l.strip() for l in open(os.path.join(ROOT, "eval", "heldout.ids.txt")) if l.strip()}
    link = spec["link"]
    assert link in training and link not in held, "replays come from the training split only"
    d, canon, dp, sp = doc_text(link)
    facts = sentences_of(dp[sp[0]:sp[1]])
    post = sentences_of(dp[sp[1]:])
    flat_facts = F.norm_ws(dp[sp[0]:sp[1]])
    events = []
    for i, ev in enumerate(spec["events"], 1):
        ev = dict(ev)
        snippet, span, where = ev.pop("snippet"), ev.pop("span", 1), ev.pop("from", "facts")
        q = find(facts if where == "facts" else post, snippet, span)
        assert (q in flat_facts or where != "facts") and not F.has_name_residue(q), q
        if ev.get("on"):
            found = {x[2] for x in X.find_dates(q, int(ev["on"][:4]))}
            assert ev["on"] in found, f"{ev['on']} not read from: {q}"
        events.append({"id": f"e{i}", **ev, "source": "replay", "quote": q})
    finding = " ".join(find(post, s) for s in spec["finding"])
    uplift = find(post, spec["uplift"]) if spec.get("uplift") else None
    if spec.get("upliftExact"):
        assert spec["upliftExact"] in " ".join(post), spec["upliftExact"]
        uplift = spec["upliftExact"]
    if uplift:
        assert re.search(rf"\b{int(spec['upliftPct'])}\s*(?:%|per\s*cent)", uplift), uplift
    entry = {
        "id": spec["id"].upper() if spec["id"] != "r1g" else "R1g",
        "title": spec["title"],
        "caseNo": spec["caseNo"],
        "tribunal": spec["tribunal"],
        "decisionDate": d["meta"]["tribunal_decision_decision_date"],
        "url": "https://www.gov.uk" + link,
        "upliftSentence": uplift,
        "upliftPct": spec.get("upliftPct"),
        "findingSentence": finding,
        "facts": {"caseType": spec.get("caseType", "disciplinary"),
                  "nation": "scotland" if d["meta"].get("tribunal_decision_country") == "scotland" else "england-and-wales",
                  "ruleSetId": "UK-ACAS-DG-2015", "events": events, "parties": spec["parties"],
                  **({"grossMisconduct": True} if spec.get("grossMisconduct") else {})},
        "expected": spec["expected"],
    }
    if spec.get("liveCutAfter"):
        entry["liveCutAfter"] = spec["liveCutAfter"]
    for s in [finding, uplift or ""] + [p["label"] for p in spec["parties"]] + [spec["title"]]:
        assert not F.has_name_residue(s), s
    with open(os.path.join(OUTDIR, spec["id"] + ".json"), "w") as f:
        json.dump(entry, f, indent=1, ensure_ascii=False)
        f.write("\n")
    print("wrote", spec["id"], len(events), "events")


SPECS = {
    "r1": {
        "id": "r1",
        "link": "/employment-tribunal-decisions/ms-h-taylor-davies-v-creative-hospitality-payroll-ltd-1601699-2018",
        "title": "The appeal was heard by the manager who investigated and dismissed",
        "caseNo": "1601699/2018",
        "tribunal": "Employment Tribunal, Swansea (England and Wales)",
        "upliftPct": 25,
        "uplift": "an uplift of 25% is appropriate",
        "finding": ["the appeal was not dealt with impartially by a manager who was not previously involved in the case",
                    "yet Manager B had been involved from the very outset"],
        "grossMisconduct": True,
        "parties": [
            {"id": "p-claimant", "role": "subject", "label": "the Claimant (assistant manager)"},
            {"id": "p-manager-b", "role": "investigator", "label": "Manager B (HR)"},
        ],
        "events": [
            {"kind": "concern_raised", "on": "2018-06-19", "snippet": "the Respondent became aware of the existence of a Facebook messenger group chat"},
            {"kind": "investigation", "on": "2018-06-25", "by": "p-manager-b", "snippet": "The Respondent convened an all staff meeting on 25 June 2018", "span": 2},
            {"kind": "notice_sent", "on": "2018-06-24", "by": "p-manager-b", "notice": {"concern": True, "evidence": False},
             "note": "Handed to the Claimant at the end of the investigation meeting on 25 June 2018; it said copies of evidence were enclosed, but none were.",
             "snippet": "The letter inviting the Claimant to disciplinary meeting was dated 24 June 2018"},
            {"kind": "hearing_proposed", "on": "2018-06-24", "meetingOn": "2018-06-26", "snippet": "(the correct date being Tuesday 26 June)"},
            {"kind": "hearing_held", "on": "2018-06-26", "by": "p-manager-b", "snippet": "The disciplinary meeting on 26 June 2018 was chaired by Manager B"},
            {"kind": "decision_sent", "on": "2018-06-26", "by": "p-manager-b", "outcome": "dismissal",
             "note": "Told at the end of the meeting on 26 June 2018. A dismissal letter dated 4 July 2018 existed but the findings say she was not provided with it; an amended letter was sent on 14 August 2018.",
             "snippet": "The disciplinary meeting on 26 June 2018 was chaired by Manager B", "span": 3},
            {"kind": "appeal_lodged", "on": "2018-07-18", "snippet": "had to approach the Respondent to request an appeal, which she did by email of 18 July 2018"},
            {"kind": "appeal_heard", "on": "2018-07-23", "by": "p-manager-b", "snippet": "an appeal meeting was arranged with Manager B on 23 July 2018"},
            {"kind": "appeal_outcome_sent", "on": "2018-08-14", "by": "p-manager-b", "snippet": "this was sent to the Claimant on 14 August 2018", "span": 2},
        ],
        "expected": {"refuseOn": "2018-07-23", "ruleId": "DG2015-appeal-independent"},
        "liveCutAfter": "e7",
    },
    "r2": {
        "id": "r2",
        "link": "/employment-tribunal-decisions/miss-clara-jennings-v-ms-davinda-kaur-t-a-adhara-hair-and-beauty-1301985-2016",
        "title": "Dismissed by letter, with no meeting and no right of appeal",
        "caseNo": "1301985/2016",
        "tribunal": "Employment Tribunal (England and Wales)",
        "upliftPct": 15,
        "uplift": "plus 15% uplift",
        "finding": ["This failure related to every stage of the process"],
        "parties": [
            {"id": "p-claimant", "role": "subject", "label": "the Claimant (senior stylist)"},
            {"id": "p-owner", "role": "decision_maker", "label": "the Respondent (salon owner)"},
        ],
        "events": [
            {"kind": "concern_raised", "on": "2016-03-31",
             "note": "An adviser sent the owner draft letters, one of them an invitation to a potential dismissal meeting.",
             "snippet": "emailed the respondent on the morning of 31 March attaching three draft letters"},
            {"kind": "decision_sent", "on": "2016-04-12", "by": "p-owner", "outcome": "dismissal",
             "decision": {"inWriting": True, "rightOfAppeal": False},
             "note": "The letter was dated 8 April 2016 but posted on or around 12 April 2016.",
             "snippet": "She posted the dismissal letter on or around 12 April 2016", "span": 2},
        ],
        "expected": {"refuseOn": "2016-04-12", "ruleId": "DG2015-dismissal-appeal"},
        "liveCutAfter": "e1",
    },
    "r3": {
        "id": "r3",
        "link": "/employment-tribunal-decisions/mr-n-quelch-v-courtiers-support-services-ltd-3313138-slash-2020",
        "title": "The hearing went ahead after a request to rearrange for the companion was refused",
        "caseNo": "3313138/2020",
        "tribunal": "Employment Tribunal (England and Wales)",
        "upliftPct": 25,
        "upliftExact": "Applying 25% uplift to £12,288.54 = £2,457.71",
        "finding": ["her refusal to reschedule the meeting due to the claimant’s companion’s unavailability"],
        "grossMisconduct": True,
        "parties": [
            {"id": "p-claimant", "role": "subject", "label": "the Claimant"},
            {"id": "p-manager-f", "role": "decision_maker", "label": "Manager F"},
        ],
        "events": [
            {"kind": "notice_sent", "on": "2020-07-10", "notice": {"concern": True},
             "snippet": "the respondent wrote to the claimant to advise him that he was going to be subject to a disciplinary process"},
            {"kind": "hearing_proposed", "on": None, "meetingOn": "2020-07-21",
             "note": "The hearing had already been rescheduled once while the parties corresponded about holding it remotely.",
             "snippet": "It was then rescheduled for 21st July 2020 when the claimants chosen companion"},
            {"kind": "companion_postponement_requested", "on": None, "meetingOn": "2020-07-21",
             "note": "The findings give no alternative date proposed by the Claimant.",
             "snippet": "It was then rescheduled for 21st July 2020 when the claimants chosen companion", "span": 2},
            {"kind": "companion_postponement_refused", "on": None,
             "note": "Stated in the tribunal's conclusions, which refer to the manager by a different pseudonym than the findings of fact.",
             "snippet": "her refusal to reschedule the meeting due to the claimant’s companion’s unavailability", "from": "post"},
            {"kind": "employee_absent", "on": "2020-07-21",
             "snippet": "It was then rescheduled for 21st July 2020 when the claimants chosen companion", "span": 3},
            {"kind": "decision_sent", "on": "2020-07-24", "by": "p-manager-f", "outcome": "dismissal",
             "decision": {"inWriting": True},
             "snippet": "Manager F wrote to him on 24th July 2020, informing him that he had been dismissed"},
        ],
        "expected": {"refuseOn": "2020-07-24", "ruleId": "DG2015-hearing"},
        "liveCutAfter": "e5",
    },
}

if __name__ == "__main__":
    for k in sys.argv[1:] or SPECS:
        build(SPECS[k])
