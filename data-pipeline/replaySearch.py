"""List replay candidates from the TRAINING split (never the held-out ids). Output goes to stdout for reading; the
chosen judgments and the reasons are written up by hand in eval/REPLAYS.md.

R1  ¶27: the tribunal found the appeal was heard or decided by someone already involved; uplift applied.
R1g ¶27/¶6 through a document only: the appeal (or hearing) manager's earlier involvement was the investigation
    report or minutes (read it, wrote it, took the notes), nothing else.
R2  no appeal offered or no hearing (¶9–12, ¶22), uplift applied.
R3  s.10 companion postponement: a dated hearing, the companion unavailable, rearrangement refused.

Usage: python3 replaySearch.py R1|R1g|R2|R3 [N]
"""
import json, os, re, sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import fhtext as F
from buildEval import doc_text

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

PATTERNS = {
    "R1": (r"\bappeal\w*\b[^.]{0,200}\b(?:same\s+(?:person|manager|individual)|who\s+had\s+(?:dismissed|investigated|conducted|chaired|taken)|previously\s+involved|already\s+(?:been\s+)?involved|had\s+been\s+involved|involved\s+in\s+the\s+(?:decision|investigation|disciplinary)|not\s+independent|lacked\s+independence|judge\s+in\s+(?:his|her)\s+own)", "conclusions"),
    "R1g": (r"\b(?:appeal|hearing|disciplinary)\s+(?:officer|manager|chair\w*)\b[^.]{0,200}\b(?:investigation\s+report|the\s+report|minutes|note[- ]?tak\w+|took\s+(?:the\s+)?notes|notes\s+of)|\b(?:note[- ]?taker|took\s+(?:the\s+)?(?:notes|minutes))\b[^.]{0,200}\b(?:later|then|subsequently)\s+(?:heard|chaired|conducted|dealt\s+with)\s+the\s+appeal", "any"),
    "R2": (r"\b(?:no|not\s+(?:offered|given)\s+(?:a|an|the|any))\s+(?:right\s+(?:of|to)\s+)?appeal\b|\bdismissed\s+(?:him|her|the\s+claimant)?\s*without\s+(?:a|any)\s+(?:\w+\s+)?(?:hearing|meeting)|\bno\s+(?:disciplinary\s+)?(?:hearing|meeting)\s+(?:was|took)", "conclusions"),
    "R3": (r"\bpostpon\w+\b[^.]{0,160}\b(?:companion|representative|union|accompan\w+)|\b(?:companion|representative|union\s+rep\w*)\b[^.]{0,120}\b(?:unavailable|not\s+available|could\s+not\s+attend|unable\s+to\s+attend)", "facts"),
}


def main(kind, n):
    rx = re.compile(PATTERNS[kind][0], re.I)
    where = PATTERNS[kind][1]
    training = [l.strip() for l in open(os.path.join(ROOT, "eval", "training.ids.txt")) if l.strip()]
    held = {l.strip() for l in open(os.path.join(ROOT, "eval", "heldout.ids.txt")) if l.strip()}
    gold = {json.loads(l)["url"].replace("https://www.gov.uk", ""): json.loads(l) for l in open(os.path.join(ROOT, "eval", "gold-labels.jsonl"))}
    shown = 0
    for link in training:
        assert link not in held
        g = gold.get(link)
        if kind in ("R1", "R2") and not (g and g["upliftApplied"]):
            continue
        got = doc_text(link)
        if not got:
            continue
        d, canon, dp, sp = got
        if not sp:
            continue
        text = dp[sp[1]:] if where == "conclusions" else dp[sp[0]:sp[1]] if where == "facts" else dp
        flat = F.norm_ws(text)
        hits = [flat[a:b] for a, b in F.sentences(flat) if rx.search(flat[a:b])]
        if not hits:
            continue
        shown += 1
        print("=" * 8, link, g and (g["upliftPct"], g["decisionDate"], g["codeBreachesFound"]))
        for h in hits[:4]:
            print("   -", h[:400])
        if shown >= n:
            break


if __name__ == "__main__":
    main(sys.argv[1], int(sys.argv[2]) if len(sys.argv) > 2 else 40)
