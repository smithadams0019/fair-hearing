"""Corpus bands for the uplift meter, from the TRAINING split only -> src/engine/corpusStats.json.

Per 2015 Code rule id: the training judgments whose tribunal found that failure (gold labels from the rule-based labeller, with its
verified quote), how many of them had an uplift applied, and the 25th / 50th / 75th percentiles of the applied
percentage (linear interpolation, as numpy's default). Real counts only; a rule with no judgment gets no entry.
"""
import datetime, json, os

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def quantile(vals, q):
    if not vals:
        return None
    v = sorted(vals)
    pos = (len(v) - 1) * q
    lo, hi = int(pos), min(int(pos) + 1, len(v) - 1)
    return round(v[lo] + (v[hi] - v[lo]) * (pos - lo), 2)


def main():
    gold = [json.loads(l) for l in open(os.path.join(ROOT, "eval", "gold-labels.jsonl"))]
    gold = [g for g in gold if g["split"] == "training"]
    rules = {}
    for g in sorted(gold, key=lambda g: (g["decisionDate"], g["judgmentId"])):
        for rid in g["codeBreachesFound"]:
            q = next(x["text"] for x in g["quotes"] if x["about"] == rid and x["verdict"] == "found")
            rules.setdefault(rid, []).append({"judgmentId": g["judgmentId"], "caseNo": g["caseNo"], "url": g["url"],
                                              "decisionDate": g["decisionDate"], "upliftPct": g["upliftPct"] if g["upliftApplied"] else None,
                                              "quote": q})
    out = {"split": "training", "builtAt": datetime.datetime.now(datetime.timezone.utc).replace(microsecond=0).isoformat(),
           "nJudgments": len(gold), "labeller": gold[0]["labeller"] if gold else None, "rules": {}}
    for rid in sorted(rules):
        js = rules[rid]
        pcts = [j["upliftPct"] for j in js if j["upliftPct"] is not None]
        out["rules"][rid] = {"nJudgments": len(js), "nUplift": len(pcts), "p25": quantile(pcts, 0.25),
                             "median": quantile(pcts, 0.5), "p75": quantile(pcts, 0.75), "judgments": js}
    with open(os.path.join(ROOT, "src", "engine", "corpusStats.json"), "w") as f:
        json.dump(out, f, indent=1, ensure_ascii=False)
        f.write("\n")
    for rid, r in out["rules"].items():
        print(f"{rid:34} n={r['nJudgments']:4} uplift={r['nUplift']:4} p25={r['p25']} median={r['median']} p75={r['p75']}")


if __name__ == "__main__":
    main()
