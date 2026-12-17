"""S5 (offline): run the deterministic extractor on 20 training judgments from the S8 sample.
Picks 20 in-scope, split judgments with random.Random(SEED); writes
  data/raw/s5/events.jsonl                (events with quotes: raw, gitignored)
  data-pipeline/out/s5.training.ids.txt  (these 20 must be EXCLUDED from the held-out draw)
  data-pipeline/out/s5.metrics.json      (counts, verification; no text)
Usage: python3 s5.py [SEED]"""
import collections, json, os, random, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import fhtext as F, extract as X

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "data-pipeline", "out"); RAWO = os.path.join(ROOT, "data", "raw", "s5")
os.makedirs(RAWO, exist_ok=True)
seed = int(sys.argv[1]) if len(sys.argv) > 1 else 5
rows = [json.loads(l) for l in open(os.path.join(OUT, "s8.per_judgment.jsonl"))]
pool = sorted(r["link"] for r in rows if r.get("in_scope") and r.get("split"))
pick = sorted(random.Random(seed).sample(pool, 20))
open(os.path.join(OUT, "s5.training.ids.txt"), "w").write("\n".join(pick) + "\n")

kinds, verified, total, per = collections.Counter(), 0, 0, []
with open(os.path.join(RAWO, "events.jsonl"), "w") as f:
    for link in pick:
        d = json.load(open(os.path.join(ROOT, "data", "raw", "content", link.rsplit("/", 1)[1] + ".json")))
        t = F.canonical(d["text"]); a, b, _ = F.split_sections(t); facts = t[a:b]; fn = F.norm_ws(facts)
        evs = X.extract(facts)
        ok = 0
        for i, e in enumerate(evs):
            e["verified"] = X.verify(e, fn); e["link"] = link; e["i"] = i
            ok += e["verified"]; kinds[e["kind"]] += 1
            f.write(json.dumps(e) + "\n")
        verified += ok; total += len(evs)
        per.append({"link": link, "events": len(evs), "verified": ok,
                    "kinds": dict(collections.Counter(e["kind"] for e in evs)),
                    "precision_counts": dict(collections.Counter(e["precision"] for e in evs))})
m = {"seed": seed, "judgments": len(pick), "events": total, "quote_verified": verified, "by_kind": dict(kinds),
     "by_precision": dict(collections.Counter(p for r in per for p, n in r["precision_counts"].items() for _ in range(n))),
     "judgments_with_zero_events": sum(1 for r in per if r["events"] == 0), "per_judgment": per}
json.dump(m, open(os.path.join(OUT, "s5.metrics.json"), "w"), indent=1)
print(json.dumps({k: v for k, v in m.items() if k != "per_judgment"}, indent=1))
