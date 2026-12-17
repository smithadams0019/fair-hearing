"""Shared text utilities: canonical text, section split, sentence split, masker, uplift regex.

Canonical text = pdftotext/hidden_indexable_content with page furniture removed (repeated "Case No" headers,
bare page numbers, form-feeds) and whitespace collapsed to single spaces inside lines. Every quote is checked
against this canonical text, which anyone can rebuild from the gov.uk link.
"""
import re

PAGE_FURNITURE = re.compile(
    r"^\s*(?:Case\s+(?:No|Number)s?[.:]?\s*[\d/ ,and&-]+.*|\d{1,3}|Page\s+\d+(?:\s+of\s+\d+)?|\x0c)\s*$", re.I)

def canonical(text: str) -> str:
    lines = [] 
    for ln in text.replace("\x0c", "\n").splitlines():
        if PAGE_FURNITURE.match(ln):
            continue
        lines.append(re.sub(r"[ \t ]+", " ", ln).strip())
    return "\n".join(lines)

def norm_ws(s: str) -> str:
    return re.sub(r"\s+", " ", s).strip()

# ---------- section split ----------
_NUM = r"(?:(?:[A-Z]|\d{1,2}|[ivxlc]{1,5})[.):]?\s+)?"
FACTS_H = re.compile(
    r"^" + _NUM + r"(?:the\s+)?(?:(?:relevant|material|tribunal'?s'?|our|further|primary)\s+)?"
    r"(?:findings?\s+(?:of|in|on|as\s+to)\s+(?:the\s+)?(?:relevant\s+)?facts?"
    r"|facts?(?:\s+(?:found|and\s+evidence|as\s+found))?"
    r"|factual\s+(?:background|findings|matrix|narrative)"
    r"|background(?:\s+facts|\s+and\s+(?:relevant\s+)?facts)?"
    r"|(?:the\s+)?evidence\s+and\s+findings(?:\s+of\s+fact)?"
    r"|findings(?:\s+and\s+relevant\s+facts)?"
    r"|chronology|narrative)"
    r"(?:\s*\(.*\))?\s*:?$", re.I)
END_H = re.compile(
    r"^" + _NUM + r"(?:the\s+)?(?:tribunal'?s'?\s+|our\s+)?(?:"
    r"conclusions?(?:\s+on\s+[\w ,]{1,40})?|discussion(?:\s+and\s+(?:conclusions?|decision))?(?:\s*[-–:]\s*[\w ]{1,40})?|analysis(?:\s+and\s+conclusions?)?|deliberations?|determination"
    r"|(?:the\s+)?relevant\s+law|(?:the\s+)?law(?:\s+and\s+.*)?|legal\s+(?:framework|principles|issues)|applicable\s+law"
    r"|(?:closing\s+|final\s+)?submissions?(?:\s+(?:for|of|on\s+behalf\s+of)\s+(?:the\s+)?\w+)?|applying\s+the\s+law[\w ]{0,40}|application\s+of\s+(?:the\s+)?law[\w ]{0,40}"
    r"|decision|reasons\s+for\s+(?:the\s+)?decision|remedy(?:\s+[\w ]{1,30})?|unfair\s+dismissal|wrongful\s+dismissal"
    r"|issues?\s+and\s+conclusions?|findings\s+and\s+conclusions)"
    r"\s*:?$", re.I)

def _heading_lines(text):
    """Yield (start, end, stripped) for lines that look like headings: 3-90 chars, first letter upper-case, no
    sentence-final full stop, and the previous non-blank line closes a sentence (so wrapped prose is skipped)."""
    off, prev = 0, ""
    for ln in text.split("\n"):
        s = ln.strip()
        body = re.sub(r"^(?:(?:[A-Z]|\d{1,3}|[ivxlc]{1,5})[.):]?\s+)", "", s)
        if (3 <= len(s) <= 90 and body[:1].isupper() and not re.search(r"[a-z)\]]\.$", s) and ". " not in body
                and (not prev or re.search(r"[.:;)”\"’\]]$", prev) or len(prev) < 60 or prev.isupper())):
            yield off, off + len(ln), s
        if s:
            prev = s
        off += len(ln) + 1

def split_sections(text: str):
    """Return (facts_start, facts_end, end_heading) or None. Facts span = a facts heading up to the next
    law/submissions/conclusions/remedy heading. Both must exist and the span must be >= 1,500 chars."""
    heads = list(_heading_lines(text))
    # Pass 1 prefers explicit fact/finding headings; pass 2 accepts background/chronology/narrative.
    for strong in (True, False):
        for i, (s0, e0, h) in enumerate(heads):
            if FACTS_H.match(h) and (not strong or re.search(r"fact|finding", h, re.I)):
                for s1, e1, h2 in heads[i + 1:]:
                    if END_H.match(h2) and s1 - e0 >= 1500:
                        return e0 + 1, s1, h2
    return None

# ---------- sentences ----------
_ABBR = r"(?:Mr|Mrs|Ms|Miss|Dr|Prof|St|Sr|Jr|No|Nos|para|paras|s|ss|reg|regs|art|e\.g|i\.e|v|vs|cf|etc|Ltd|plc|Co|pp|p|ch|Sch|r|rr|approx|Cllr|Rev|Capt|Sgt|Insp|Supt|Det|Con|PC|DC|DS)"
_SENT = re.compile(r"(?<=[.?!”\"])\s+(?=[\"“(]?[A-Z0-9])")

def sentences(text: str):
    """Yield (start, end) spans of sentences in text (offsets into text). Paragraph numbers start new sentences."""
    flat = text
    spans = []
    start = 0
    for m in _SENT.finditer(flat):
        prev = flat[max(0, m.start() - 12):m.start()]
        if re.search(r"(?:^|[\s(])" + _ABBR + r"\.$", prev) or re.search(r"\b[A-Z]\.$", prev):
            continue
        spans.append((start, m.start()))
        start = m.end()
    spans.append((start, len(flat)))
    out = []
    for a, b in spans:
        # break further at numbered-paragraph starts on new lines ("\n12. ")
        cut = a
        for pm in re.finditer(r"\n(?=\d{1,3}\.\s+[A-Z])", flat[a:b]):
            out.append((cut, a + pm.start())); cut = a + pm.start() + 1
        out.append((cut, b))
    return [(a, b) for a, b in out if flat[a:b].strip()]

# ---------- masker (plan §4.3, rev 4 lists) ----------
LIST_E = re.compile(
    r"\bshould\s+have\b|\bought\s+to\b|\bunreasonabl\w*|\bunfair\w*|\bfair(?:ly|ness)\b|\bbreach\w*|\bCode\s+of\s+Practice\b|\bAcas\s+Code\b"
    r"|\b207A\b|\buplift\w*|\bimpartial\w*|\bnot\s+independent\b|\black(?:ed|s)?\s+independence\b|\bprocedural(?:ly)?\b|\bin\s+our\s+judgment\b"
    r"|\bwe\s+find\b|\bwe\s+are\s+satisfied\b|\bwe\s+conclude\b|\bit\s+was\s+not\s+open\s+to\b", re.I)
LIST_F = re.compile(
    r"no\s+appeal\s+was\s+offered|was\s+not\s+told|did\s+not\s+attend|was\s+not\s+invited|no\s+notes\s+were\s+taken|did\s+not\s+receive", re.I)

def mask(text: str):
    """Return (kept_spans, removed_spans) over sentences. A sentence is removed only on a List E match."""
    kept, removed = [], []
    for a, b in sentences(text):
        (removed if LIST_E.search(text[a:b]) else kept).append((a, b))
    return kept, removed

# ---------- uplift percentage ----------
_PCT = r"(\d{1,2}(?:\.\d+)?)\s*(?:%|per\s*cent|percent)"
UPLIFT_RES = [
    re.compile(r"\buplift(?:ed)?\b[^.%]{0,80}?\b(?:of|by|at)\s+" + _PCT, re.I),
    re.compile(_PCT + r"\s+(?:uplift|increase)", re.I),
    re.compile(r"\b(?:increase[sd]?|increasing|uplift(?:ed)?)\s+(?:the\s+|any\s+|her\s+|his\s+|their\s+|its\s+)?(?:compensatory\s+|compensation\s+|basic\s+)?(?:award|awards|compensation|sums?|amounts?)\b[^.%]{0,60}?\bby\s+" + _PCT, re.I),
    re.compile(r"207A[^.%]{0,120}?" + _PCT, re.I),
]
NO_UPLIFT = re.compile(r"\bno\s+uplift\b|(?:not|decline\w*)\s+(?:to\s+)?(?:make|apply|award|order)\s+(?:an?\s+|any\s+)?uplift|uplift\s+(?:is|was|will\s+be)\s+not", re.I)

def uplift_pcts(text: str):
    hits = []
    for rx in UPLIFT_RES:
        for m in rx.finditer(text):
            v = float(m.group(1))
            if 0 < v <= 25:
                hits.append((v, m.start(), m.end()))
    return sorted(set(hits), key=lambda h: h[1])

# ---------- uplift v2: percentages the tribunal itself applied ----------
UPLIFT_RES_V2 = UPLIFT_RES + [
    re.compile(_PCT + r"\s+(?:s\.?\s*|section\s+)?207A(?:\(\d\))?\s+(?:uplift|increase)", re.I),
    re.compile(r"\bincrease\s+of\s+" + _PCT + r"\s+(?:on|to)\s+(?:the|any|her|his|their)\s+(?:\w+\s+)?award", re.I),
    re.compile(r"\buplift\s+(?:is|was|will\s+be|shall\s+be)\s+(?:therefore\s+|thus\s+|accordingly\s+)?" + _PCT, re.I),
    re.compile(r"\buplift\s+" + _PCT, re.I),
    re.compile(r"\buplifted\s+by\s+" + _PCT, re.I),
    re.compile(r"\buplift\s*\(\s*" + _PCT, re.I),
    re.compile(_PCT + r"\s+(?:ACAS|Acas)\s+uplift", re.I),
    re.compile(_PCT + r"\s+\d{1,2}\s+uplift", re.I),  # Scottish margin line number inside the phrase
]
_CAP = re.compile(r"(?:no\s+more\s+than|up\s+to|maximum\s+of|not\s+exceeding|by\s+any\s+amount|reserve\s+the\s+maximum|range\s+of|between)\s*(?:\(?\s*(?:up\s+to\s+)?)?(?:a\s+)?$", re.I)
_NOT_DECISION = re.compile(r"\b(?:contend\w*|(?:seek\w*|sought)\s+(?:an?\s+|the\s+)?(?:\w+\s+)?(?:uplift|increase)|claims|claimed|submits|submitted|submission\w*|says|said|argu\w+|asks?|asked|preliminary\s+view|invite\w*\s+(?:us|the\s+tribunal)|propos\w+|Simmons|Vento)\b|\sv\.?\s+[A-Z]|\[\d{4}\]|\?", re.I)

def uplift_awarded(text: str):
    """(pct, sentence) for percentages applied by the tribunal: drops statutory caps ('up to 25%'), party submissions,
    case-law citations and list-of-issues questions."""
    out = []
    flat = norm_ws(text)
    for a, b in sentences(flat):
        s = flat[a:b]
        if _NOT_DECISION.search(s):
            continue
        for rx in UPLIFT_RES_V2:
            for m in rx.finditer(s):
                v = float(m.group(1))
                pct_at = m.start(1)
                if not (0 < v <= 25) or _CAP.search(s[max(0, pct_at - 40):pct_at]):
                    continue
                out.append((v, s))
    return out

# ---------- frozen masker: variant C (SPIKES-data "What changes" item 5) ----------
# B: "we find that / we are satisfied / we conclude / in our judgment" are stripped as a lead-in, not a sentence kill.
# C: B, plus "breach" no longer fires on "breach of contract" or on an employer's allegation ("breach of <policy|...>").
LEADIN = re.compile(r"\bin\s+our\s+judgment\b|\bwe\s+find\b|we\s+are\s+satisfied|we\s+conclude", re.I)
ALLEG = re.compile(r"\bbreach(?:es|ed)?\s+of\s+(?:contract|(?:the\s+)?(?:\w+[’']s?\s+|company\s+|respondent[’']?s?\s+|\w+\s+){0,3}(?:policy|policies|procedures?|rules?|regulations?|code\s+of\s+conduct|confidentiality|instructions?|standards?|guidelines?|protocol))", re.I)
MASKER_VERSION = "C"


def is_evaluative(sentence: str) -> bool:
    t = LEADIN.sub(" ", sentence)
    t = ALLEG.sub(" ", t)
    return bool(LIST_E.search(t))


def mask_c(text: str):
    """Variant C. Returns (kept_spans, removed_spans) over sentences."""
    kept, removed = [], []
    for a, b in sentences(text):
        (removed if is_evaluative(text[a:b]) else kept).append((a, b))
    return kept, removed


def masked_text(text: str) -> str:
    """The facts with evaluative sentences dropped (variant C); kept sentences joined by newlines."""
    kept, _ = mask_c(text)
    return "\n".join(text[a:b].strip() for a, b in kept)


# ---------- depersonalisation: consistent pseudonyms per judgment ----------
# Every committed quote is a verbatim substring of depersonalise(canonical(text)). Named people become
# "the Claimant" (people named on the claimant's side of the title) or "Manager A", "Manager B", ... in order of first
# appearance. The mapping itself is never written to the repo.
HON = r"(?:Mr|Mrs|Ms|Miss|Mx|Dr|Prof(?:essor)?|Sir|Dame|Cllr|Councillor|Rev(?:erend)?|(?:Regional\s+)?Employment\s+Judge|Judge)"
_NAMEW = r"[A-Z][a-zA-Z’'\-]+"
HONP = r"(?:(?:Mr|Mrs|Ms|Dr|Prof|Rev)\.|" + HON + r")"
HON_NAME = re.compile(r"\b" + HONP + r"\s+((?:[A-Z]\.?\s*){0,3}(?:" + _NAMEW + r"\s+){0,2}" + _NAMEW + r")")
_DICT_PATH = "/usr/share/dict/british-english"
try:
    _LOWER_WORDS = {w.strip() for w in open(_DICT_PATH, encoding="utf-8", errors="ignore") if w[:1].islower()}
except OSError:
    _LOWER_WORDS = set()
_FORENAMES_PATH = __import__("os").path.join(__import__("os").path.dirname(__import__("os").path.abspath(__file__)), "out", "forenames.txt")
try:
    FORENAMES = {w.strip() for w in open(_FORENAMES_PATH) if w.strip()}
except OSError:
    FORENAMES = set()
_FN_RE = re.compile(r"\b(" + "|".join(sorted(FORENAMES)) + r")\s+([A-Z][a-zA-Z’'\-]+)\b") if FORENAMES else None
_STOP = {"january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november",
         "december", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday", "claimant", "respondent",
         "tribunal", "judge", "employment", "the", "and", "of", "council", "trust", "limited", "ltd", "plc", "acas", "code",
         "manager", "director", "others", "other", "justice", "hr", "nhs", "a", "b", "c", "d", "e"}


def _parts(name):
    toks = [t.strip(".") for t in name.split()]
    full = [t for t in toks if len(t) > 1]
    return full


def depersonalise(text: str, title: str = ""):
    """Return (text, n_people). Deterministic."""
    left = re.split(r"\s+v\.?\s+", title or "", maxsplit=1)[0] if title else ""
    claimant_surnames = set()
    for who in re.split(r"\s*(?:,|\band\b|&|\(\d\))\s*", re.sub(r"\(.*?\)", " ", left)):
        toks = [t for t in re.findall(r"[A-Z][a-zA-Z’'\-]+", who) if t.lower() not in _STOP and not re.fullmatch(HON, t)]
        if toks:
            claimant_surnames.add(toks[-1])
    lower_counts = {}
    for w in re.findall(r"(?<![A-Za-z])[a-z][a-z’'\-]*", text):
        lower_counts[w] = lower_counts.get(w, 0) + 1
    people = {}  # surname -> pseudonym
    forenames = {}  # forename -> set(surnames)
    order = []
    for m in HON_NAME.finditer(text):
        parts = _parts(m.group(1))
        if not parts:
            continue
        sur = parts[-1]
        if sur.lower() in _STOP or (sur.lower() in _LOWER_WORDS and lower_counts.get(sur.lower(), 0) >= 3):
            continue
        if sur not in people:
            if sur in claimant_surnames:
                people[sur] = "the Claimant"
            else:
                order.append(sur)
                k = len(order) - 1
                people[sur] = "Manager " + (chr(65 + k) if k < 26 else chr(65 + k // 26 - 1) + chr(65 + k % 26))
        for fn in parts[:-1]:
            if fn.lower() not in _STOP and fn.lower() not in _LOWER_WORDS:
                forenames.setdefault(fn, set()).add(sur)
    for sur in claimant_surnames:
        if sur.lower() not in _STOP:
            people.setdefault(sur, "the Claimant")
    # two adjacent capitalised words, neither an English dictionary word: treated as a full name ("Gemma X")
    for m in re.finditer(r"\b([A-Z][a-z’'\-]{2,})\s+([A-Z][a-z’'\-]{2,})\b", text):
        fn, sur = m.group(1), m.group(2)
        if any(w.lower() in _LOWER_WORDS or w.lower() in _STOP or w in ("Manager", "Claimant", "Respondent") for w in (fn, sur)):
            continue
        if sur not in people:
            order.append(sur)
            k = len(order) - 1
            people[sur] = "Manager " + (chr(65 + k) if k < 26 else chr(65 + k // 26 - 1) + chr(65 + k % 26))
        forenames.setdefault(fn, set()).add(sur)
    # full names written without an honorific, from the corpus forename list ("Gemma X")
    if _FN_RE:
        for m in _FN_RE.finditer(text):
            fn, sur = m.group(1), m.group(2)
            if sur.lower() in _STOP or sur in FORENAMES or (sur.lower() in _LOWER_WORDS and lower_counts.get(sur.lower(), 0) >= 1):
                continue
            if sur not in people:
                order.append(sur)
                k = len(order) - 1
                people[sur] = "Manager " + (chr(65 + k) if k < 26 else chr(65 + k // 26 - 1) + chr(65 + k % 26))
            forenames.setdefault(fn, set()).add(sur)
    if not people:
        return text, 0
    lower_in_text = set(re.findall(r"(?<![A-Za-z])[a-z][a-z’'\-]*", text))

    def lower_used(w):
        return w.lower() in lower_in_text

    surs = sorted(people, key=len, reverse=True)
    sur_alt = "|".join(re.escape(s) for s in surs)
    # 1. honorific + optional initials/forenames + surname
    text = re.sub(r"\b" + HONP + r"\s+(?:[A-Z]\.?\s*){0,3}(?:" + _NAMEW + r"\s+){0,2}(" + sur_alt + r")\b",
                  lambda m: people[m.group(1)], text)
    # 2. forename(s) + surname without honorific
    text = re.sub(r"\b(?:" + _NAMEW + r"\s+){1,2}(" + sur_alt + r")\b",
                  lambda m: people[m.group(1)] if all(w in forenames or w[0].isupper() and w.lower() not in _STOP and not lower_used(w) for w in m.group(0).split()[:-1]) else m.group(0), text)
    # 3. bare surname, unless the word is also used in lower case (a common word) or is a stopword
    for s in surs:
        if s.lower() in _STOP or lower_used(s):
            continue
        text = re.sub(r"(?<![A-Za-z])" + re.escape(s) + r"(?![a-z])", people[s], text)
    # 4. a forename used alone, when it belongs to exactly one person and is not a common word
    for fn, surset in forenames.items():
        if len(surset) != 1 or fn.lower() in _STOP or lower_used(fn):
            continue
        text = re.sub(r"(?<![A-Za-z])" + re.escape(fn) + r"(?![a-z])", people[next(iter(surset))], text)
    # 4b. a known forename on its own that belongs to nobody we mapped
    for fn in FORENAMES:
        if fn in forenames or lower_used(fn):
            continue
        text = re.sub(r"(?<![A-Za-z])" + re.escape(fn) + r"(?![a-zA-Z])", "a named person", text)
    # 5. any honorific + capitalised word still left (a name we could not map) becomes "Person"
    text = re.sub(r"\b" + HONP + r"\s+(?:[A-Z]\.?\s*){0,3}" + _NAMEW, lambda m: "a named person" if not m.group(0).split()[-1].lower() in _STOP else m.group(0), text)
    return text, len(people)


def has_name_residue(s: str) -> bool:
    """A committed quote must not contain an honorific followed by a capitalised word."""
    return bool(re.search(r"\b" + HONP + r"\s+[A-Z][a-z]", s))
