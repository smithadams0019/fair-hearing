"""Build the benchmark inputs for one split: eval/extractions/<judgmentId>.json and gold-label lines.

  python3 buildEval.py training   -> reads eval/training.ids.txt
  python3 buildEval.py heldout    -> reads eval/heldout.ids.txt (run once, after the extractor and labeller are frozen)

Gold labels come from the conclusions and remedy text only (labels.py); extractions from the facts span only
(extractFacts.py). Labels for every split are rewritten into eval/gold-labels.jsonl, keeping other splits' lines.
Every quote is checked here (whitespace-normalised substring of the depersonalised text it came from, no honorific +
name left); a label whose quote fails is dropped and counted, never kept with ok:false.
"""
import hashlib, json, os, re, sys
from collections import Counter
from multiprocessing import Pool

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import fhtext as F
import labels as L
import extractFacts as E
from corpus import load, jid

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
EVAL = os.path.join(ROOT, "eval")
OUT = os.path.join(ROOT, "data-pipeline", "out")

NEG = r"\b(?:no|not|never|without|failed|refused|did\s+not|didn[’']t|wasn[’']t|weren[’']t)\b"
KEYWORDS = {
    "DG2015-written-notice": r"\b(?:letter|invit\w*|notice|notif\w*)\b",
    "DG2015-evidence": r"\b(?:statements?|evidence|report)\b",
    "DG2015-right-accompanied": r"\b(?:accompan\w*|companion|representative)\b",
    "DG2015-hearing": r"\b(?:hearing|meeting)\b",
    "DG2015-investigate": r"\binvestigat\w*",
    "DG2015-decision-writing": r"\b(?:outcome|decision)\b[^.]*\bwriting\b",
    "DG2015-dismissal-appeal": r"\bappeal\w*",
    "DG2015-appeal-independent": r"\bappeal\w*\b[^.]*\b(?:involved|investigat\w*|independen\w*)",
    "DG2015-appeal-delay": r"\bappeal\w*\b[^.]*\b(?:delay\w*|weeks|months)\b",
    "DG2015-g-meeting": r"\bgrievance\b[^.]*\b(?:meeting|hearing)\b",
    "DG2015-g-decision": r"\bgrievance\b[^.]*\b(?:outcome|response|decision)\b",
}


def keyword_flags(text):
    """Baseline (c): flag a rule when one sentence holds its keyword and a negation word."""
    flags = set()
    for a, b in F.sentences(text):
        s = text[a:b]
        if not re.search(NEG, s, re.I):
            continue
        for rid, kw in KEYWORDS.items():
            if re.search(kw, s, re.I):
                flags.add(rid)
        if re.search(r"\bpostpon\w*", s, re.I) and re.search(r"\b(?:companion|representative|union)\b", s, re.I):
            flags.add("DG2015-companion-postpone")
    return sorted(flags)


_cache = {}


def doc_text(link):
    if link in _cache:
        return _cache[link]
    d = load(link)
    if not d:
        _cache[link] = None
        return None
    canon = F.canonical(d["text"])
    dp, _ = F.depersonalise(canon, d.get("title") or "")
    _cache[link] = (d, canon, dp, F.split_sections(dp))
    return _cache[link]


def nation(country):
    return "scotland" if country == "scotland" else "england-and-wales"


def build_one(row, rows_by_id, upl_raw, split):
    got = doc_text(row["link"])
    if not got:
        return None, None, Counter(missing=1)
    d, canon, dp, sp = got
    c = Counter()
    # ---- gold labels: conclusions/remedy of this judgment + related remedy-type judgments
    found, rejected, quotes = [], [], []
    sources = [(row["judgmentId"], L.post_facts_text(dp, sp) if sp else None)]
    for rid in row.get("related", []):
        r2 = rows_by_id.get(rid)
        if r2 and (r2.get("remedyDoc") or r2.get("notMerits")) and r2.get("decisionDate", "") >= row.get("decisionDate", ""):
            g2 = doc_text(r2["link"])
            if g2:
                sources.append((rid, L.post_facts_text(g2[2], g2[3]) if g2[3] else g2[2]))
    for src_id, text in sources:
        if not text:
            continue
        for rule_id, verdict, q in L.label_text(text):
            if not L.verify_quote(q, text) or F.has_name_residue(q):
                c["label_quote_dropped"] += 1
                continue
            target = found if verdict == "found" else rejected
            if rule_id not in target:
                target.append(rule_id)
                quotes.append({"about": rule_id, "verdict": verdict, "text": F.norm_ws(q), "sourceJudgmentId": src_id, "ok": True})
    rejected = [r for r in rejected if r not in found]
    quotes = [q for q in quotes if not (q["verdict"] == "rejected" and q["about"] in found)]
    up_applied, up_pct = row.get("upliftApplied", False), row.get("upliftPct")
    if up_applied:
        src = row["upliftSourceId"]
        sents = upl_raw.get(src, {}).get("upliftSentences", [])
        src_doc = doc_text(rows_by_id[src]["link"]) if src in rows_by_id else None
        q = next((s["text"] for s in reversed(sents) if s["pct"] == up_pct), None)
        if q and src_doc and L.verify_quote(q, src_doc[2]) and not F.has_name_residue(q):
            quotes.append({"about": "uplift", "verdict": "applied", "text": F.norm_ws(q), "sourceJudgmentId": src, "ok": True})
        else:
            # the label stands only with a verified quote
            c["uplift_quote_dropped"] += 1
            up_applied, up_pct = False, None
    gold = {"judgmentId": row["judgmentId"], "caseNo": (row["caseNos"] or [""])[0], "url": "https://www.gov.uk" + row["link"],
            "split": split, "decisionDate": row["decisionDate"], "upliftConsidered": bool(row.get("upliftConsidered")),
            "upliftApplied": bool(up_applied), "upliftPct": up_pct, "codeBreachesFound": sorted(found),
            "breachesRejected": sorted(rejected), "quotes": quotes, "labeller": L.LABELLER}
    # ---- extraction: facts span only
    if not sp:
        return gold, None, c
    facts = dp[sp[0]:sp[1]]
    kept, removed = F.mask_c(facts)
    masked = F.masked_text(facts)
    nat, dd, cats = nation(row["country"]), row["decisionDate"], row.get("categories")
    mf, mg, ms = E.build(masked, nat, dd, cats)
    uf, ug, us = E.build(facts, nat, dd, cats)
    for k in ("dropped_name", "dropped_unverified"):
        c[k] += ms[k] + us[k]
    ext = {"judgmentId": row["judgmentId"], "url": "https://www.gov.uk" + row["link"], "caseNo": gold["caseNo"],
           "decisionDate": dd, "nation": nat, "split": split, "canonSha256": row["canonSha256"],
           "maskerVersion": F.MASKER_VERSION, "extractorVersion": E.EXTRACTOR_VERSION,
           "factsSentences": len(kept) + len(removed), "maskedSentences": len(removed),
           "masked": {"facts": mf, "grievanceFacts": mg, "keywordFlags": keyword_flags(masked)},
           "unmasked": {"facts": uf, "grievanceFacts": ug, "keywordFlags": keyword_flags(facts)}}
    return gold, ext, c


_ctx = None


def _init(ctx):
    global _ctx
    _ctx = ctx


def _job(row):
    by_id, upl_raw, split = _ctx
    return build_one(row, by_id, upl_raw, split)


def main(split):
    ids = [l.strip() for l in open(os.path.join(EVAL, f"{split}.ids.txt")) if l.strip()]
    rows = [json.loads(l) for l in open(os.path.join(OUT, "corpus.index.jsonl"))]
    by_link = {r["link"]: r for r in rows}
    by_id = {r["judgmentId"]: r for r in rows}
    upl_raw = {json.loads(l)["judgmentId"]: json.loads(l) for l in open(os.path.join(ROOT, "data", "raw", "corpus.jsonl"))}
    exdir = os.path.join(EVAL, "extractions")
    os.makedirs(exdir, exist_ok=True)
    golds, total = [], Counter()
    global _ctx
    _ctx = (by_id, upl_raw, split)
    with Pool(int(os.environ.get("FH_WORKERS", "6")), initializer=_init, initargs=(_ctx,)) as pool:
        results = pool.imap(_job, [by_link[l] for l in ids], chunksize=4)
        for i, (g, x, c) in enumerate(results):
            total.update(c)
            if g:
                golds.append(g)
            if x:
                with open(os.path.join(exdir, x["judgmentId"] + ".json"), "w") as f:
                    json.dump(x, f, sort_keys=True, ensure_ascii=False, separators=(",", ":"))
                    f.write("\n")
            if i % 200 == 0:
                print(split, i, len(ids), file=sys.stderr, flush=True)
    gpath = os.path.join(EVAL, "gold-labels.jsonl")
    keep = [l for l in open(gpath)] if os.path.exists(gpath) else []
    keep = [l for l in keep if json.loads(l)["split"] != split]
    with open(gpath, "w") as f:
        for l in keep:
            f.write(l)
        for g in sorted(golds, key=lambda g: g["judgmentId"]):
            f.write(json.dumps(g, sort_keys=True, ensure_ascii=False) + "\n")
    print(json.dumps({"split": split, "ids": len(ids), "gold": len(golds), **total}))


if __name__ == "__main__":
    main(sys.argv[1])
