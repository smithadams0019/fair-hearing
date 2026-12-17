"""Which List-E terms drive removals, and how many removed sentences carry a dated procedural event (fact loss)."""
import collections, json, os, re, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import fhtext as F, extract as X
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
rows = [json.loads(l) for l in open(os.path.join(ROOT, "data-pipeline/out/s8.per_judgment.jsonl"))]
term, only, dated_proc, tot, ex = collections.Counter(), collections.Counter(), 0, 0, []
PROC = re.compile(r"disciplinary|appeal|accompan|invit|dismiss|grievance|hearing", re.I)
for r in rows:
    if not (r.get("in_scope") and r.get("split")): continue
    t = F.canonical(json.load(open(os.path.join(ROOT, "data/raw/content", r["link"].rsplit("/", 1)[1] + ".json")))["text"])
    a, b, _ = F.split_sections(t); facts = t[a:b]
    _, removed = F.mask(facts)
    for x, y in removed:
        s = F.norm_ws(facts[x:y]); tot += 1
        hits = {m.group(0).lower().split()[0] if m.group(0).lower().startswith(("we ","in our","it was")) else re.sub(r"\W+", " ", m.group(0).lower()) for m in F.LIST_E.finditer(s)}
        hits = {re.sub(r"(unreasonabl|unfair|breach|uplift|impartial)\w*", r"\1*", h) for h in hits}
        for h in hits: term[h] += 1
        if len(hits) == 1: only[next(iter(hits))] += 1
        if PROC.search(s) and X.find_dates(s):
            dated_proc += 1
            if len(ex) < 12: ex.append(s[:220])
out = {"removed_sentences": tot, "by_term_any": term.most_common(), "by_term_sole": only.most_common(),
       "removed_with_date_and_procedural_word": dated_proc}
json.dump(out, open(os.path.join(ROOT, "data-pipeline/out/s8.masker_audit.json"), "w"), indent=1)
print(json.dumps(out, indent=1)); print("\n".join(ex), file=sys.stderr)
