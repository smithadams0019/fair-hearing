"""Compare masker variants on the in-scope split judgments: removal rate and dated procedural events lost.
A = plan rev-4 List E as written. B = A, but 'we find / we are satisfied / we conclude / in our judgment' are stripped as a
lead-in phrase instead of removing the sentence. C = B, plus 'breach' no longer fires on 'breach of contract' or on an
employer's allegation ('breach of <policy|procedure|rules|code of conduct|confidentiality|...>')."""
import json, os, re, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import fhtext as F, extract as X
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
LEADIN = re.compile(r"\bin\s+our\s+judgment\b|\bwe\s+find\b|we\s+are\s+satisfied|we\s+conclude", re.I)
ALLEG = re.compile(r"\bbreach(?:es|ed)?\s+of\s+(?:contract|(?:the\s+)?(?:\w+[’']s?\s+|company\s+|respondent[’']?s?\s+|\w+\s+){0,3}(?:policy|policies|procedures?|rules?|regulations?|code\s+of\s+conduct|confidentiality|instructions?|standards?|guidelines?|protocol))", re.I)
def removed_by(s, v):
    if v == "A": return bool(F.LIST_E.search(s))
    t = s
    t = LEADIN.sub(" ", t)
    if v == "C": t = ALLEG.sub(" ", t)
    return bool(F.LIST_E.search(t))
rows = [json.loads(l) for l in open(os.path.join(ROOT, "data-pipeline/out/s8.per_judgment.jsonl"))]
res = {v: {"sentences": 0, "removed": 0, "events_total": 0, "events_lost": 0} for v in "ABC"}
for r in rows:
    if not (r.get("in_scope") and r.get("split")): continue
    t = F.canonical(json.load(open(os.path.join(ROOT, "data/raw/content", r["link"].rsplit("/", 1)[1] + ".json")))["text"])
    a, b, _ = F.split_sections(t); facts = t[a:b]
    sents = F.sentences(facts)
    evspans = {tuple(e["span"]) for e in X.extract(facts)}
    for v in "ABC":
        rm = {(x, y) for x, y in sents if removed_by(facts[x:y], v)}
        res[v]["sentences"] += len(sents); res[v]["removed"] += len(rm)
        res[v]["events_total"] += len(evspans); res[v]["events_lost"] += sum(1 for sp in evspans if sp in rm)
for v in res: res[v]["removal_rate"] = round(res[v]["removed"] / res[v]["sentences"], 4)
json.dump(res, open(os.path.join(ROOT, "data-pipeline/out/s8.masker_variants.json"), "w"), indent=1)
print(json.dumps(res, indent=1))
