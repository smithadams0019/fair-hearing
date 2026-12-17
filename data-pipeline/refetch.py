"""Used by `npm run eval -- --fetch`: re-fetch judgments live from GOV.UK and check them against the stored hashes.

Input: a JSON list of {judgmentId, url, canonSha256, quotes[]}. For each, fetch the Content API page and every PDF
(<= 4 requests a second, same rules as harvest.py), rebuild the canonical text (longer of hidden_indexable_content and
all PDFs), compare its SHA-256, depersonalise it and re-verify every quote. Prints a JSON list of results on stdout.
Nothing is written to disk except temporary PDFs in a fresh temporary directory.
"""
import hashlib, json, os, subprocess, sys, tempfile

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import fhtext as F
from harvest import get


def text_for(path, tmp):
    st, body = get("https://www.gov.uk/api/content" + path)
    if st != 200:
        return None
    d = json.loads(body)
    hic = d["details"]["metadata"].get("hidden_indexable_content") or ""
    parts = []
    for i, a in enumerate(x.get("url") for x in d["details"].get("attachments", []) if (x.get("url") or "").lower().endswith(".pdf")):
        pst, pbody = get(a)
        if pst == 200:
            pp = os.path.join(tmp, f"{i}.pdf")
            open(pp, "wb").write(pbody)
            parts.append(subprocess.run(["pdftotext", "-layout", pp, "-"], capture_output=True).stdout.decode("utf-8", "replace"))
    pdf = "\n\x0c\n".join(parts)
    return (pdf if len(pdf) > len(hic) else hic), d.get("title") or ""


def main(req):
    out = []
    with tempfile.TemporaryDirectory() as tmp:
        for r in json.load(open(req)):
            path = r["url"].replace("https://www.gov.uk", "")
            got = text_for(path, tmp)
            if not got:
                out.append({"judgmentId": r["judgmentId"], "hashOk": False, "quotesOk": 0, "quotesBad": len(r["quotes"])})
                continue
            canon = F.canonical(got[0])
            dp = F.norm_ws(F.depersonalise(canon, got[1])[0])
            ok = sum(1 for q in r["quotes"] if F.norm_ws(q) in dp)
            out.append({"judgmentId": r["judgmentId"], "hashOk": hashlib.sha256(canon.encode()).hexdigest() == r["canonSha256"],
                        "quotesOk": ok, "quotesBad": len(r["quotes"]) - ok})
            print(f"{len(out)} {r['judgmentId']}", file=sys.stderr, flush=True)
    print(json.dumps(out))


if __name__ == "__main__":
    main(sys.argv[1])
