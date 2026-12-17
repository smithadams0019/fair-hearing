"""Forename list for the depersonaliser, learned from the corpus itself: the words that appear between an honorific
and a surname ("Mrs Gemma X") in at least 5 judgments (judges' header lines excluded), minus English dictionary words. Lets the depersonaliser catch
full names written without an honorific. Writes data-pipeline/out/forenames.txt (first names only, no surnames)."""
import json, os, re, sys
from collections import Counter

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import fhtext as F

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CDIR = os.path.join(ROOT, "data", "raw", "content")
cnt = Counter()
sur = Counter()
for f in sorted(os.listdir(CDIR)):
    try:
        d = json.load(open(os.path.join(CDIR, f)))
    except Exception:
        continue
    seen, seen_s = set(), set()
    for m in F.HON_NAME.finditer(d.get("text", "")):
        if re.match(r"(?:Regional\s+)?(?:Employment\s+)?Judge", m.group(0)):
            continue
        parts = F._parts(m.group(1))
        if parts:
            seen_s.add(parts[-1])
        for fn in parts[:-1]:
            if len(fn) > 2 and fn[0].isupper() and fn[1:].islower() and fn.lower() not in F._LOWER_WORDS and fn.lower() not in F._STOP:
                seen.add(fn)
    cnt.update(seen)
    sur.update(seen_s)
# Surnames (mostly tribunal panel members, listed as "Mr X Y") that the frequency rule lets through; excluded by hand
# after reading the list, so the committed file holds first names only.
NOT_FORENAMES = set("""Acton Anslow Artingstall Baber Beese Beeston Bompas Cadbury Faulconbridge Guilfoyle Haydock Hillon Houzer
Jaffe Jeary Jerram Kapur Legg Leverton Moules Peart Saund Secher Sood Soskin Stowe Tayler Tomey Vahramian Von
Weerasinghe Wykes""".split())
names = sorted(n for n, k in cnt.items() if k >= 5 and sur[n] * 2 < k and n not in NOT_FORENAMES and not n.endswith("-"))
open(os.path.join(ROOT, "data-pipeline", "out", "forenames.txt"), "w").write("\n".join(names) + "\n")
print(len(names))
