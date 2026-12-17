"""Harvest employment tribunal decisions from the GOV.UK Search and Content APIs.

Stage 1 (search): union of the plan's queries -> data/raw/search.jsonl (the corpus, 4,401 links)
                  plus a supplementary "uplift" query -> data/raw/search_supp.jsonl (only used to find remedy
                  judgments that share a case number with a corpus judgment)
Stage 2 (joinset): supplementary links not in the corpus whose case numbers match a corpus case number
                  -> data-pipeline/out/remedy_join.ids.txt
Stage 3 (content): fetch each link at <= 4 requests per second overall (Content API and every PDF attachment)
                  -> data/raw/content/<slug>.json and data/raw/harvest.jsonl (status, sha256, lengths).
                  Text = the longer of hidden_indexable_content and ALL PDFs concatenated (pdftotext -layout).
                  Resume-safe: a slug already stored with harvest version 2 is skipped.

Raw text stays in data/raw (gitignored).

Usage: python3 harvest.py search | joinset | content [IDS_FILE|all] | sample N SEED
"""
import hashlib, json, os, random, re, subprocess, sys, threading, time, urllib.error, urllib.parse, urllib.request
from concurrent.futures import ThreadPoolExecutor

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
RAW = os.path.join(ROOT, "data", "raw")
OUT = os.path.join(ROOT, "data-pipeline", "out")
UA = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
QUERIES = ['"207A"', '"not previously involved"', '"right to be accompanied"']
SUPP_QUERIES = ['"uplift"']
FIELDS = "title,link,public_timestamp,tribunal_decision_categories,tribunal_decision_decision_date,tribunal_decision_country"
MIN_INTERVAL = 0.25  # 4 requests per second, shared by every worker
HARVEST_VERSION = 2

_lock = threading.Lock()
_last = [0.0]


def _slot():
    with _lock:
        wait = MIN_INTERVAL - (time.time() - _last[0])
        if wait > 0:
            time.sleep(wait)
        _last[0] = time.time()


def get(url):
    req = urllib.request.Request(url, headers={"User-Agent": UA, "Accept": "*/*"})
    for attempt in range(5):
        _slot()
        try:
            with urllib.request.urlopen(req, timeout=90) as r:
                return r.status, r.read()
        except urllib.error.HTTPError as e:
            if e.code in (429, 500, 502, 503, 504) and attempt < 4:
                time.sleep(2 ** attempt * 3)
                continue
            return e.code, b""
        except Exception:
            if attempt < 4:
                time.sleep(2 ** attempt * 3)
                continue
            return 0, b""


CASE_NO = re.compile(r"\b(\d{6,7})\s*/\s*(\d{4})\b")


def case_numbers(s):
    return sorted({f"{a}/{b}" for a, b in CASE_NO.findall(s or "")})


def _search(queries, out_name):
    os.makedirs(RAW, exist_ok=True)
    seen = {}
    for q in queries:
        start = 0
        while True:
            qs = urllib.parse.urlencode({"filter_format": "employment_tribunal_decision", "q": q,
                                         "count": 1500, "start": start, "fields": FIELDS})
            st, body = get("https://www.gov.uk/api/search.json?" + qs)
            d = json.loads(body)
            res = d["results"]
            for r in res:
                rec = seen.setdefault(r["link"], {k: r.get(k) for k in FIELDS.split(",")} | {"queries": []})
                rec["queries"].append(q)
            print(q, start, len(res), d["total"], file=sys.stderr)
            start += len(res)
            if not res or start >= d["total"]:
                break
    with open(os.path.join(RAW, out_name), "w") as f:
        for rec in seen.values():
            f.write(json.dumps(rec) + "\n")
    print(out_name, "unique", len(seen))


def search():
    if not os.path.exists(os.path.join(RAW, "search.jsonl")):
        _search(QUERIES, "search.jsonl")
    _search(SUPP_QUERIES, "search_supp.jsonl")


def joinset():
    main = [json.loads(l) for l in open(os.path.join(RAW, "search.jsonl"))]
    supp = [json.loads(l) for l in open(os.path.join(RAW, "search_supp.jsonl"))]
    main_links = {r["link"] for r in main}
    nos = {n for r in main for n in case_numbers(r["title"] + " " + r["link"].replace("-slash-", "/"))}
    pick = sorted(r["link"] for r in supp if r["link"] not in main_links
                  and nos & set(case_numbers(r["title"] + " " + r["link"].replace("-slash-", "/"))))
    os.makedirs(OUT, exist_ok=True)
    with open(os.path.join(OUT, "remedy_join.ids.txt"), "w") as f:
        f.write("\n".join(pick) + "\n")
    print("corpus case numbers", len(nos), "supplementary", len(supp), "join candidates", len(pick))


def in_scope_meta(r):
    return (r.get("tribunal_decision_country") in ("england-and-wales", "scotland")
            and (r.get("tribunal_decision_decision_date") or "") >= "2016-01-01")


def sample(n, seed):
    recs = [json.loads(l) for l in open(os.path.join(RAW, "search.jsonl"))]
    scoped = sorted(r["link"] for r in recs if in_scope_meta(r))
    rng = random.Random(seed)
    pick = rng.sample(scoped, n)
    os.makedirs(OUT, exist_ok=True)
    with open(os.path.join(OUT, "s8.ids.txt"), "w") as f:
        f.write("\n".join(pick) + "\n")


_log_lock = threading.Lock()


def fetch_one(link, cdir, pdir, log):
    slug = link.rsplit("/", 1)[1]
    path = os.path.join(cdir, slug + ".json")
    if os.path.exists(path):
        try:
            if json.load(open(path)).get("v") == HARVEST_VERSION:
                return "skip"
        except Exception:
            pass
    st, body = get("https://www.gov.uk/api/content" + link)
    rec = {"link": link, "status": st, "sha256": hashlib.sha256(body).hexdigest(), "v": HARVEST_VERSION}
    if st == 200:
        d = json.loads(body)
        md = d["details"]["metadata"]
        hic = md.get("hidden_indexable_content") or ""
        atts = [a.get("url") for a in d["details"].get("attachments", []) if (a.get("url") or "").lower().endswith(".pdf")]
        parts, pdfs = [], []
        for i, url in enumerate(atts):
            pst, pbody = get(url)
            info = {"url": url, "status": pst}
            if pst == 200:
                pp = os.path.join(pdir, f"{slug}.{i}.pdf")
                with open(pp, "wb") as fh:
                    fh.write(pbody)
                ptxt = subprocess.run(["pdftotext", "-layout", pp, "-"], capture_output=True, timeout=180).stdout.decode("utf-8", "replace")
                info |= {"sha256": hashlib.sha256(pbody).hexdigest(), "text_len": len(ptxt)}
                parts.append(ptxt)
            pdfs.append(info)
        pdf_text = "\n\x0c\n".join(parts)
        text, source = (pdf_text, "pdf") if len(pdf_text) > len(hic) else (hic, "hidden_indexable_content")
        rec |= {"hic_len": len(hic), "pdf_count": len(atts), "pdf_len": len(pdf_text), "text_len": len(text),
                "text_source": source, "text_sha256": hashlib.sha256(text.encode()).hexdigest(),
                "decision_date": md.get("tribunal_decision_decision_date"), "country": md.get("tribunal_decision_country"),
                "categories": md.get("tribunal_decision_categories"), "pdfs": pdfs}
        with open(path + ".tmp", "w") as fh:
            json.dump({"v": HARVEST_VERSION, "link": link, "title": d.get("title"), "text": text, "text_source": source,
                       "body_sha256": rec["sha256"], "meta": md | {"hidden_indexable_content": None}, "pdfs": pdfs}, fh)
        os.replace(path + ".tmp", path)
    with _log_lock:
        log.write(json.dumps(rec) + "\n")
        log.flush()
    return f"{st} {rec.get('text_len')} {rec.get('text_source')} {slug[:60]}"


def content(ids_file):
    cdir = os.path.join(RAW, "content"); pdir = os.path.join(RAW, "pdf")
    os.makedirs(cdir, exist_ok=True); os.makedirs(pdir, exist_ok=True)
    if ids_file == "all":
        links = [json.loads(l)["link"] for l in open(os.path.join(RAW, "search.jsonl"))]
    else:
        links = [l.strip() for l in open(ids_file) if l.strip()]
    log = open(os.path.join(RAW, "harvest.jsonl"), "a")
    done = [0]
    t0 = time.time()

    def work(link):
        try:
            msg = fetch_one(link, cdir, pdir, log)
        except Exception as e:  # keep going; the link is retried on the next run
            msg = f"ERR {type(e).__name__} {link[-60:]}"
        done[0] += 1
        if msg != "skip" and done[0] % 25 == 0:
            print(f"[{done[0]}/{len(links)} {time.time() - t0:.0f}s] {msg}", file=sys.stderr, flush=True)

    with ThreadPoolExecutor(max_workers=8) as ex:
        list(ex.map(work, links))
    print("done", len(links), file=sys.stderr)


if __name__ == "__main__":
    cmd = sys.argv[1]
    if cmd == "search": search()
    elif cmd == "joinset": joinset()
    elif cmd == "sample": sample(int(sys.argv[2]), int(sys.argv[3]))
    elif cmd == "content": content(sys.argv[2] if len(sys.argv) > 2 else "all")
