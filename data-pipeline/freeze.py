"""Draw and freeze the held-out set (plan §4.4, eval/PROTOCOL.md).

Pool  = corpus judgments that are in scope and have a facts span, minus the 200 S8 ids (data-pipeline/out/s8.ids.txt,
        read by agents on day 1) and the 20 S5 ids (out/s5.training.ids.txt, used to tune the extractor).
Strata = uplift outcome (applied / considered, not applied / not considered) x country (England and Wales / Scotland).
Draw  = 150: 60 applied, 45 considered, 45 none; inside a stratum, countries in proportion to the pool (largest
        remainder); then random.Random(20261217).sample over the sorted links of each cell, cells in a fixed order.
Writes eval/heldout.ids.txt, eval/heldout.sha256 ("<canonical-text sha256>  <gov.uk path>"), eval/training.ids.txt
(the rest of the pool plus the S8/S5 judgments that are in scope and split) and eval/split.summary.json.
"""
import json, os, random, sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "data-pipeline", "out")
EVAL = os.path.join(ROOT, "eval")
SEED = 20261217
ALLOC = {"applied": 60, "considered": 45, "none": 45}
COUNTRIES = ("england-and-wales", "scotland")


def ids(path):
    return {l.strip() for l in open(path) if l.strip()}


def pool_rows():
    rows = [json.loads(l) for l in open(os.path.join(OUT, "corpus.index.jsonl"))]
    return [r for r in rows if r.get("corpus") and r.get("fetched") and r.get("inScope") and r.get("split")]


def allocate(n, counts):
    total = sum(counts.values())
    raw = {k: n * v / total for k, v in counts.items()}
    got = {k: int(v) for k, v in raw.items()}
    for k in sorted(raw, key=lambda k: (-(raw[k] - got[k]), k))[: n - sum(got.values())]:
        got[k] += 1
    return got


def draw(rows, excluded, seed=SEED):
    pool = [r for r in rows if r["link"] not in excluded]
    rng = random.Random(seed)
    pick, plan = [], {}
    for stratum in ("applied", "considered", "none"):
        cells = {c: sorted(r["link"] for r in pool if r["upliftStratum"] == stratum and r["country"] == c) for c in COUNTRIES}
        alloc = allocate(ALLOC[stratum], {c: len(v) for c, v in cells.items()})
        for c in COUNTRIES:
            k = min(alloc[c], len(cells[c]))
            plan[f"{stratum}/{c}"] = {"pool": len(cells[c]), "drawn": k}
            pick += rng.sample(cells[c], k)
    return pick, pool, plan


def main():
    excluded = ids(os.path.join(OUT, "s8.ids.txt")) | ids(os.path.join(OUT, "s5.training.ids.txt"))
    rows = pool_rows()
    pick, pool, plan = draw(rows, excluded)
    by_link = {r["link"]: r for r in rows}
    os.makedirs(EVAL, exist_ok=True)
    with open(os.path.join(EVAL, "heldout.ids.txt"), "w") as f:
        f.write("\n".join(pick) + "\n")
    with open(os.path.join(EVAL, "heldout.sha256"), "w") as f:
        for l in pick:
            f.write(f"{by_link[l]['canonSha256']}  {l}\n")
    held = set(pick)
    training = sorted(r["link"] for r in rows if r["link"] not in held)
    with open(os.path.join(EVAL, "training.ids.txt"), "w") as f:
        f.write("\n".join(training) + "\n")
    summary = {"seed": SEED, "pool": len(pool), "excluded_s8_s5": len(excluded), "heldout": len(pick), "training": len(training),
               "cells": plan}
    json.dump(summary, open(os.path.join(EVAL, "split.summary.json"), "w"), indent=1)
    print(json.dumps(summary, indent=1))


if __name__ == "__main__":
    main()
