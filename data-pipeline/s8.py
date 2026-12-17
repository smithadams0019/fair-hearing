"""S8 metrics over the harvested sample: scope, facts/conclusions split, List-E removal, uplift regex.
Writes data-pipeline/out/s8.metrics.json and out/s8.per_judgment.jsonl (IDs, hashes, numbers; no judgment text)."""
import hashlib, json, os, re, statistics, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import fhtext as F

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CDIR = os.path.join(ROOT, "data", "raw", "content")
OUT = os.path.join(ROOT, "data-pipeline", "out")
ids = [l.strip() for l in open(os.path.join(OUT, "s8.ids.txt")) if l.strip()]

NOT_MERITS = re.compile(r"(?:REMEDY|COSTS?|RECONSIDERATION|PRELIMINARY\s+HEARING|PREPARATION\s+TIME|WASTED\s+COSTS|CERTIFICATE\s+OF\s+CORRECTION)\s+(?:JUDGMENT|HEARING|ORDER|APPLICATION)|JUDGMENT\s+ON\s+(?:REMEDY|COSTS?|APPLICATION|RECONSIDERATION)", re.I)

rows = []
for link in ids:
    slug = link.rsplit("/", 1)[1]
    p = os.path.join(CDIR, slug + ".json")
    if not os.path.exists(p):
        rows.append({"link": link, "fetched": False}); continue
    d = json.load(open(p))
    t = F.canonical(d["text"])
    head = t[:3000]
    r = {"link": link, "fetched": True, "canon_len": len(t), "canon_sha256": hashlib.sha256(t.encode()).hexdigest(),
         "decision_date": d["meta"].get("tribunal_decision_decision_date"), "country": d["meta"].get("tribunal_decision_country")}
    has_reasons = bool(re.search(r"^\s*(?:(?:CORRECTED\s+|WRITTEN\s+)?REASONS|REASONS\s+FOR\s+(?:THE\s+)?JUDGMENT)\b", t, re.M))
    by_consent_only = bool(re.search(r"BY\s+CONSENT", head)) and len(t) < 8000
    r["not_merits"] = bool(NOT_MERITS.search(head))
    r["in_scope"] = len(t) >= 8000 and has_reasons and not by_consent_only and not r["not_merits"]
    sp = F.split_sections(t)
    r["split"] = bool(sp)
    if sp:
        a, b, endh = sp
        facts = t[a:b]
        kept, removed = F.mask(facts)
        r |= {"facts_len": len(facts), "end_heading": endh[:40], "sent_total": len(kept) + len(removed), "sent_removed": len(removed),
              "chars_removed": sum(y - x for x, y in removed), "f_list_kept": sum(1 for x, y in kept if F.LIST_F.search(facts[x:y]))}
    mentions = bool(re.search(r"207A|\buplift", t, re.I))
    hits = F.uplift_pcts(t)
    aw = F.uplift_awarded(t)
    r |= {"mentions_uplift_or_207A": mentions, "uplift_pcts": sorted({h[0] for h in hits}),
          "uplift_awarded_pcts": sorted({v for v, _ in aw}), "uplift_awarded_last": aw[-1][0] if aw else None,
          "no_uplift_phrase": bool(F.NO_UPLIFT.search(t))}
    rows.append(r)

with open(os.path.join(OUT, "s8.per_judgment.jsonl"), "w") as f:
    for r in rows: f.write(json.dumps(r) + "\n")

fetched = [r for r in rows if r["fetched"]]
scoped = [r for r in fetched if r["in_scope"]]
def split_rate(rs): return (sum(r["split"] for r in rs), len(rs))
def removal(rs):
    rs = [r for r in rs if r.get("split")]
    tot = sum(r["sent_total"] for r in rs); rem = sum(r["sent_removed"] for r in rs)
    per = [r["sent_removed"] / r["sent_total"] for r in rs if r["sent_total"]]
    return {"judgments": len(rs), "sentences": tot, "removed": rem, "pooled_rate": round(rem / tot, 4) if tot else None,
            "median_per_judgment": round(statistics.median(per), 4) if per else None,
            "p90_per_judgment": round(sorted(per)[int(0.9 * (len(per) - 1))], 4) if per else None,
            "chars_removed_share": round(sum(r["chars_removed"] for r in rs) / sum(r["facts_len"] for r in rs), 4) if rs else None,
            "list_F_sentences_kept": sum(r["f_list_kept"] for r in rs)}
def uplift(rs):
    m = [r for r in rs if r["mentions_uplift_or_207A"]]
    return {"judgments": len(rs), "mention_207A_or_uplift": len(m), "pct_hit_any": sum(1 for r in rs if r["uplift_pcts"]),
            "pct_hit_among_mentions": sum(1 for r in m if r["uplift_pcts"]), "no_uplift_phrase": sum(1 for r in m if r["no_uplift_phrase"]),
            "v2_awarded_hit": sum(1 for r in rs if r["uplift_awarded_pcts"]),
            "v2_awarded_last_values": sorted(r["uplift_awarded_last"] for r in rs if r["uplift_awarded_last"] is not None)}
metrics = {"sample": len(ids), "fetched": len(fetched),
           "split_all": split_rate(fetched), "split_in_scope": split_rate(scoped), "in_scope": len(scoped),
           "masker_in_scope": removal(scoped), "masker_all": removal(fetched),
           "uplift_all": uplift(fetched), "uplift_in_scope": uplift(scoped)}
json.dump(metrics, open(os.path.join(OUT, "s8.metrics.json"), "w"), indent=1)
print(json.dumps(metrics, indent=1))
