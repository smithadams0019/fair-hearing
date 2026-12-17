"""Impact counts for plan §1.5, from the TRAINING split only. Prints JSON; eval/IMPACT.md quotes it.

- judgments 2016-2026 where an Acas uplift was applied (gold label, verified quote), and the distinct cases behind them
- judgments where the tribunal found the appeal officer had been involved earlier (rule DG2015-appeal-independent or
  DG2015-g-appeal-independent found, verified quote)
- median (and IQR) applied uplift %
- total £ of the uplift where the tribunal's uplift sentence states one amount after the word "uplift"
"""
import json, os, statistics

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def main():
    gold = [json.loads(l) for l in open(os.path.join(ROOT, "eval", "gold-labels.jsonl"))]
    tr = [g for g in gold if g["split"] == "training" and "2016-01-01" <= g["decisionDate"] <= "2026-12-31"]
    rows = {json.loads(l)["judgmentId"]: json.loads(l) for l in open(os.path.join(ROOT, "data-pipeline", "out", "corpus.index.jsonl"))}
    raw = {json.loads(l)["judgmentId"]: json.loads(l) for l in open(os.path.join(ROOT, "data", "raw", "corpus.jsonl"))}
    applied = [g for g in tr if g["upliftApplied"]]
    cases = {g["caseNo"] for g in applied}
    pcts = [g["upliftPct"] for g in applied]
    indep = [g for g in tr if {"DG2015-appeal-independent", "DG2015-g-appeal-independent"} & set(g["codeBreachesFound"])]
    indep_up = [g for g in indep if g["upliftApplied"]]
    money, money_n, seen = 0.0, 0, set()
    for g in applied:
        src = rows[g["judgmentId"]]["upliftSourceId"]
        if src in seen:
            continue
        seen.add(src)
        for s in reversed(raw.get(src, {}).get("upliftSentences", [])):
            if s["pct"] == g["upliftPct"] and s["money"]:
                money += s["money"]
                money_n += 1
                break
    q = statistics.quantiles(pcts, n=4) if len(pcts) >= 2 else [None, None, None]
    out = {"trainingJudgments2016to2026": len(tr), "upliftApplied": len(applied), "upliftAppliedCases": len(cases),
           "upliftPctMedian": statistics.median(pcts) if pcts else None, "upliftPctQ1": q[0], "upliftPctQ3": q[2],
           "upliftPctCounts": {str(k): pcts.count(k) for k in sorted(set(pcts))},
           "appealOfficerInvolvedEarlier": len(indep), "appealOfficerInvolvedEarlierWithUplift": len(indep_up),
           "upliftMoneyStated": {"judgments": money_n, "totalGBP": round(money, 2)},
           "byYear": {y: sum(1 for g in applied if g["decisionDate"][:4] == y) for y in sorted({g["decisionDate"][:4] for g in applied})}}
    print(json.dumps(out, indent=1))


if __name__ == "__main__":
    main()
