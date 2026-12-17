"""Corpus index: scope, facts/conclusions split, uplift (regex v2) per judgment, remedy joins by case number, strata.

Reads data/raw/content/*.json (harvest v2). Writes
  data/raw/corpus.jsonl                    internal rows, including uplift sentences (raw, gitignored)
  data-pipeline/out/corpus.index.jsonl     committed: ids, hashes, flags and numbers only, no judgment text
  data-pipeline/out/corpus.summary.json    counts

judgmentId = first 12 hex characters of sha256(gov.uk path). caseNos come from the title and the path.
Uplift for a judgment = the percentages the tribunal applied (fhtext.uplift_awarded, regex v2) in that judgment or in any
other harvested judgment that shares a case number (remedy judgments are usually separate documents).

Usage: python3 corpus.py
"""
import hashlib, json, os, re, sys
from collections import defaultdict
from multiprocessing import Pool

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import fhtext as F
from harvest import case_numbers

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
RAW = os.path.join(ROOT, "data", "raw")
CDIR = os.path.join(RAW, "content")
OUT = os.path.join(ROOT, "data-pipeline", "out")

NOT_MERITS = re.compile(r"(?:REMEDY|COSTS?|RECONSIDERATION|PRELIMINARY\s+HEARING|PREPARATION\s+TIME|WASTED\s+COSTS|CERTIFICATE\s+OF\s+CORRECTION)\s+(?:JUDGMENT|HEARING|ORDER|APPLICATION)|JUDGMENT\s+ON\s+(?:REMEDY|COSTS?|APPLICATION|RECONSIDERATION)", re.I)
REMEDY_DOC = re.compile(r"REMEDY\s+(?:JUDGMENT|HEARING)|JUDGMENT\s+ON\s+REMEDY", re.I)
HAS_REASONS = re.compile(r"^\s*(?:(?:CORRECTED\s+|WRITTEN\s+)?REASONS|REASONS\s+FOR\s+(?:THE\s+)?JUDGMENT)\b", re.M)
CONSIDERED = re.compile(r"\b207A\b|\buplift\w*|\bAcas\s+Code\b|\bCode\s+of\s+Practice\b", re.I)
MONEY = re.compile(r"£\s?(\d{1,3}(?:,\d{3})+(?:\.\d{2})?|\d+(?:\.\d{2})?)")


def jid(link):
    return hashlib.sha256(link.encode()).hexdigest()[:12]


def load(link):
    p = os.path.join(CDIR, link.rsplit("/", 1)[1] + ".json")
    if not os.path.exists(p):
        return None
    d = json.load(open(p))
    return d if d.get("v") == 2 else None


def uplift_money(sentence):
    """£ amount stated in the same sentence as an applied uplift, if exactly one amount follows the word uplift."""
    m = re.search(r"uplift", sentence, re.I)
    if not m:
        return None
    amts = MONEY.findall(sentence[m.start():])
    return float(amts[0].replace(",", "")) if len(amts) == 1 else None


def row_for(link, srch):
    d = load(link)
    r = {"link": link, "judgmentId": jid(link), "fetched": bool(d)}
    title = (d or {}).get("title") or srch.get("title") or ""
    r["caseNos"] = case_numbers(title + " " + link.replace("-slash-", "/"))
    r["decisionDate"] = srch.get("tribunal_decision_decision_date") or ((d or {}).get("meta") or {}).get("tribunal_decision_decision_date")
    r["country"] = srch.get("tribunal_decision_country") or ((d or {}).get("meta") or {}).get("tribunal_decision_country")
    r["categories"] = srch.get("tribunal_decision_categories") or []
    if not d:
        return r, None
    t = F.canonical(d["text"])
    head = t[:3000]
    r["canonSha256"] = hashlib.sha256(t.encode()).hexdigest()
    r["canonLen"] = len(t)
    r["remedyDoc"] = bool(REMEDY_DOC.search(head))
    r["notMerits"] = bool(NOT_MERITS.search(head))
    r["hasReasons"] = bool(HAS_REASONS.search(t))
    by_consent_only = bool(re.search(r"BY\s+CONSENT", head)) and len(t) < 8000
    redundancy_only = set(r["categories"]) <= {"redundancy", "redundancy-pay"} and bool(r["categories"])
    meta_ok = r["country"] in ("england-and-wales", "scotland") and (r["decisionDate"] or "") >= "2016-01-01"
    r["inScope"] = bool(meta_ok and len(t) >= 8000 and r["hasReasons"] and not by_consent_only and not r["notMerits"] and not redundancy_only)
    dp, npeople = F.depersonalise(t, title)
    sp = F.split_sections(dp)
    r["split"] = bool(sp)
    post = dp
    if sp:
        a, b, endh = sp
        r["factsSpan"] = [a, b]
        r["factsLen"] = b - a
        r["endHeading"] = endh[:40]
        post = dp[b:]
        kept, removed = F.mask_c(dp[a:b])
        r["factsSentences"] = len(kept) + len(removed)
        r["maskedSentences"] = len(removed)
    aw = F.uplift_awarded(dp)
    r["upliftDocPcts"] = sorted({v for v, _ in aw})
    r["upliftDocLast"] = aw[-1][0] if aw else None
    r["considered"] = bool(CONSIDERED.search(post)) or bool(aw)
    r["noUpliftPhrase"] = bool(F.NO_UPLIFT.search(post))
    raw = {"judgmentId": r["judgmentId"], "link": link, "upliftSentences": [{"pct": v, "text": s, "money": uplift_money(s)} for v, s in aw]}
    return r, raw


def _row_job(job):
    return row_for(*job)


def main():
    srch = {json.loads(l)["link"]: json.loads(l) for l in open(os.path.join(RAW, "search.jsonl"))}
    supp_links = [l.strip() for l in open(os.path.join(OUT, "remedy_join.ids.txt")) if l.strip()] if os.path.exists(os.path.join(OUT, "remedy_join.ids.txt")) else []
    supp = {json.loads(l)["link"]: json.loads(l) for l in open(os.path.join(RAW, "search_supp.jsonl"))} if os.path.exists(os.path.join(RAW, "search_supp.jsonl")) else {}
    rows, raws = [], {}
    links = list(srch) + supp_links
    jobs = [(link, srch.get(link) or supp.get(link) or {}) for link in links]
    with Pool(int(os.environ.get("FH_WORKERS", "6"))) as pool:
        for i, (r, raw) in enumerate(pool.imap(_row_job, jobs, chunksize=8)):
            r["corpus"] = r["link"] in srch
            rows.append(r)
            if raw:
                raws[r["judgmentId"]] = raw
            if i % 500 == 0:
                print(i, file=sys.stderr, flush=True)
    by_case = defaultdict(set)
    for r in rows:
        for n in r["caseNos"]:
            by_case[n].add(r["judgmentId"])
    byid = {r["judgmentId"]: r for r in rows}
    for r in rows:
        rel = sorted({j for n in r["caseNos"] for j in by_case[n]} - {r["judgmentId"]})
        r["related"] = rel
        # applied uplift: this judgment, else the latest related judgment that applies one
        src = None
        if r.get("upliftDocLast") is not None:
            src = r
        else:
            cands = [byid[j] for j in rel if byid[j].get("upliftDocLast") is not None]
            cands.sort(key=lambda x: x.get("decisionDate") or "")
            src = cands[-1] if cands else None
        r["upliftApplied"] = bool(src)
        r["upliftPct"] = src["upliftDocLast"] if src else None
        r["upliftSourceId"] = src["judgmentId"] if src else None
        r["upliftConsidered"] = bool(r.get("considered")) or any(byid[j].get("considered") for j in rel)
        r["upliftStratum"] = "applied" if r["upliftApplied"] else ("considered" if r["upliftConsidered"] else "none")
    os.makedirs(OUT, exist_ok=True)
    with open(os.path.join(OUT, "corpus.index.jsonl"), "w") as f:
        for r in rows:
            f.write(json.dumps(r, sort_keys=True) + "\n")
    with open(os.path.join(RAW, "corpus.jsonl"), "w") as f:
        for j, raw in raws.items():
            f.write(json.dumps(raw) + "\n")
    corpus = [r for r in rows if r["corpus"]]
    fetched = [r for r in corpus if r["fetched"]]
    scoped = [r for r in fetched if r["inScope"]]
    split = [r for r in scoped if r["split"]]
    summary = {"corpus_links": len(corpus), "fetched": len(fetched), "in_scope": len(scoped), "in_scope_split": len(split),
               "uplift_applied_doc": sum(1 for r in fetched if r.get("upliftDocLast") is not None),
               "uplift_applied_with_join": sum(1 for r in fetched if r["upliftApplied"]),
               "in_scope_split_by_stratum": {s: sum(1 for r in split if r["upliftStratum"] == s) for s in ("applied", "considered", "none")},
               "in_scope_split_by_country": {c: sum(1 for r in split if r["country"] == c) for c in ("england-and-wales", "scotland")},
               "remedy_join_links": len(supp_links)}
    json.dump(summary, open(os.path.join(OUT, "corpus.summary.json"), "w"), indent=1)
    print(json.dumps(summary, indent=1))


if __name__ == "__main__":
    main()
