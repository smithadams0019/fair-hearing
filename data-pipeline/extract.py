"""Deterministic (rule-based, offline) extraction of dated procedural events from the facts span of a judgment.

No LLM. Each event = {kind, date, precision, quote, span, status?, sub?, who_role?, rule}. quote is the full sentence from
the canonical facts text; verify() re-checks every event independently (quote is a whitespace-normalised substring of the
facts span, and re-parsing the quote alone yields the same date).

Kinds: invitation, hearing_proposed, hearing, companion, outcome, appeal_offered, appeal_lodged, appeal_heard,
       appeal_outcome, heard_by.
"""
import re
import fhtext as F

MONTHS = {m: i + 1 for i, m in enumerate(
    ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"])}
_MON = r"(Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|June?|July?|Aug(?:ust)?|Sept?(?:ember)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)"
_YR = r"((?:19|20)\d\d)"
DATE_RES = [
    ("day", re.compile(r"\b(\d{1,2})(?:st|nd|rd|th)?\s+(?:of\s+)?" + _MON + r",?\s+" + _YR + r"\b", re.I), "dmy"),
    ("day", re.compile(r"\b" + _MON + r"\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+" + _YR + r"\b", re.I), "mdy"),
    ("day", re.compile(r"\b(\d{1,2})[/.](\d{1,2})[/.]((?:19|20)?\d\d)\b"), "num"),
    ("noyear", re.compile(r"\b(\d{1,2})(?:st|nd|rd|th)?\s+(?:of\s+)?" + _MON + r"\b(?!,?\s+(?:19|20)\d\d)", re.I), "dm"),
    ("month", re.compile(r"\b(?:(?:early|mid|late|end\s+of|beginning\s+of)\s+)?" + _MON + r"\s+" + _YR + r"\b", re.I), "my"),
]

def _mon(s):
    s = s.lower()[:3]
    return next(v for k, v in MONTHS.items() if k.startswith(s))

def find_dates(s, year_hint=None):
    """Return list of (start, end, iso, precision). Overlapping weaker matches are dropped."""
    out, taken = [], []
    for prec, rx, kind in DATE_RES:
        for m in rx.finditer(s):
            if any(a < m.end() and m.start() < b for a, b in taken):
                continue
            g = m.groups()
            try:
                if kind == "dmy": d, mo, y = int(g[0]), _mon(g[1]), int(g[2])
                elif kind == "mdy": mo, d, y = _mon(g[0]), int(g[1]), int(g[2])
                elif kind == "num":
                    d, mo, y = int(g[0]), int(g[1]), int(g[2]); y = y + 2000 if y < 100 else y
                    if not (1 <= mo <= 12 and 2000 <= y <= 2030): continue
                elif kind == "dm":
                    if not year_hint: continue
                    d, mo, y = int(g[0]), _mon(g[1]), year_hint
                    prec = "inferred-year"
                else:
                    d, mo, y = 1, _mon(g[0]), int(g[1])
                if not (1 <= d <= 31 and 2000 <= y <= 2030): continue
                iso = f"{y:04d}-{mo:02d}" if prec == "month" else f"{y:04d}-{mo:02d}-{d:02d}"
            except StopIteration:
                continue
            out.append((m.start(), m.end(), iso, prec)); taken.append((m.start(), m.end()))
    return sorted(out)

_MEET = r"(?:hearing|meeting|interview|CDI)"
_TYPE = r"(disciplinary|grievance|investigat\w*|fact[- ]finding|capability|absence|appeal|dismissal|redundancy|consultation|welfare|sickness)"
NEG = re.compile(r"\b(?:not|never|no|without|failed\s+to|did\s+not|was\s+not|were\s+not)\b", re.I)

RULES = [
    # (kind, regex, date-anchor: 'before'|'after'|'near')
    ("appeal_heard", re.compile(r"\bappeal\s+(?:hearing|meeting)s?\b[^.;]{0,80}?\b(?:took\s+place|was\s+held|were\s+held|went\s+ahead|proceeded|occurred|was\s+reconvened|reconvened|was\s+conducted)|\b(?:heard|considered)\s+(?:the|his|her|their)\s+appeal|\bappeal\s+was\s+(?:heard|considered)|\battended\s+(?:an|the)\s+appeal\s+(?:hearing|meeting)|\bheld\s+(?:an|the)\s+appeal\s+(?:hearing|meeting)|^\W*the\s+appeal\s+(?:hearing|meeting)\s*\(", re.I), "near"),
    ("appeal_outcome", re.compile(r"\b(?:dismissed|rejected|refused|upheld|allowed)\s+(?:the|his|her|their)\s+appeal|\bappeal\s+(?:was|were)\s+(?:dismissed|rejected|unsuccessful|upheld|not\s+upheld|allowed|refused)|\bappeal\s+outcome|\bupheld\s+the\s+(?:original\s+)?decision|outcome\s+of\s+(?:the|his|her)\s+appeal", re.I), "near"),
    ("appeal_offered", re.compile(r"\bright\s+(?:of|to)\s+(?:an\s+)?appeal|\b(?:advised|informed|told)\s+(?:him|her|them|the\s+\w*\s*claimants?)\s+(?:of|that|about)\s+[^.;]{0,40}?appeal|\bno\s+(?:right\s+of\s+)?appeal\s+was\s+offered|\bnot\s+(?:offered|given)\s+(?:an?\s+|the\s+|any\s+)?(?:right\s+of\s+|opportunity\s+to\s+)?appeal|\b(?:could|may|might)\s+appeal\b|\bright\s+(?:of|to)\s+appeal\b", re.I), "near"),
    ("appeal_lodged", re.compile(r"\bappealed\b|\b(?:submitted|lodged|raised|sent)\s+(?:an?|his|her|their)\s+(?:written\s+|formal\s+)?appeal|\bletter\s+of\s+appeal\b|\brequested\s+an\s+appeal", re.I), "near"),
    ("invitation", re.compile(r"\binvit\w*\s+(?:him|her|them|the\s+(?:first\s+|second\s+)?claimants?|[A-Z][a-z]+)?\s*to\s+(?:attend\s+)?(?:an?|the|his|her)\s+(?:[\w-]+\s+){0,3}?" + _MEET + r"|\binvitation\s+(?:letter|to\s+(?:an?|the)\s+(?:[\w-]+\s+){0,3}" + _MEET + r")|\b(?:required|asked|called)\s+(?:him|her|them|the\s+claimant)\s+to\s+attend\s+(?:an?|the)\s+(?:[\w-]+\s+){0,3}" + _MEET + r"|\b" + _TYPE + r"\s+invitation", re.I), "before"),
    ("hearing", re.compile(r"\b" + _TYPE + r"\s+" + _MEET + r"s?\b[^.;]{0,80}?\b(?:took\s+place|was\s+held|went\s+ahead|proceeded|occurred|was\s+reconvened|reconvened|was\s+conducted|was\s+chaired)|\battended\s+(?:an?|the)\s+(?:[\w-]+\s+){0,2}" + _MEET + r"|\bheld\s+an?\s+" + _TYPE + r"\s+" + _MEET + r"|\b(?:CDI|hearing)\s+(?:hearing\s+)?(?:took\s+place|was\s+(?:held|reconvened))", re.I), "near"),
    ("companion", re.compile(r"\baccompan\w+|\bcompanion\b|\b(?:trade\s+)?union\s+rep(?:resentative)?\b|\bunaccompanied\b|\black\s+of\s+representation\b|\b(?:hearing|meeting)\s+alone\b|\battended\s+alone\b", re.I), "near"),
    ("outcome", re.compile(r"\b(?:summarily\s+)?dismissed\b(?!\s+(?:the|his|her|their)\s+(?:appeal|grievance|claim))|\bdismissal\s+(?:letter|was\s+confirmed|took\s+effect)|\bdecision\s+to\s+dismiss|\b(?:disciplinary|grievance|hearing)\s+outcome|\boutcome\s+letter|\boutcome\s+was\s+(?:sent|communicated|confirmed|given)|\b(?:issued|given|received)\s+(?:him|her|them|the\s+claimant)?\s*(?:an?\s+)?(?:first\s+|final\s+)?written\s+warning|\bgrievance\s+(?:was\s+)?(?:not\s+|partially\s+)?upheld", re.I), "near"),
]

ROLE_AFTER = re.compile(r"(?:chaired|conducted|heard|held|led|considered)\s+by\s+(?:(?:Mr|Mrs|Ms|Miss|Dr)\.?\s+)?(?:[A-Z][\w’'-]+\s*){1,3},?\s+(?:the\s+|a\s+|an\s+)?((?:[A-Z][\w&-]*\s+|of\s+|and\s+|the\s+){0,6}(?:Manager|Director|Officer|Supervisor|Partner|Head\b[^,.;]*|Chair\w*|Consultant|Adviser|Advisor|President|Executive|Matron|Lead|Controller|Owner|Engineer|Superintendent|Inspector|Governor|Principal|Secretary|Coordinator|Co-ordinator))")
ROLE_BEFORE = re.compile(r"(?:chaired|conducted|heard|held|led|considered)\s+by\s+(?:the\s+|a\s+|an\s+)((?:[\w&-]+\s+){0,5}(?:manager|director|officer|supervisor|partner|head|consultant|adviser|advisor|president|executive|HR|panel|committee|owner)\b)", re.I)
BY_NAME = re.compile(r"(?:chaired|conducted|heard|held|led|considered)\s+by\s+((?:Mr|Mrs|Ms|Miss|Dr)\.?\s+[A-Z][\w’'-]+|[A-Z][a-z]+\s+[A-Z][\w’'-]+)")

def companion_status(s):
    if re.search(r"\b(?:alone|unaccompanied|without\s+(?:a\s+|any\s+)?(?:companion|representative|representation)|lack\s+of\s+representation|did\s+not\s+have\s+(?:a\s+|any\s+)?(?:companion|representative)|not\s+accompanied|no\s+(?:companion|representative))\b", s, re.I):
        return "absent"
    if re.search(r"\b(?:postpone|reschedul|rearrang|adjourn)\w*", s, re.I):
        return "postponement"
    if re.search(r"\b(?:wish\w*|ask\w*|request\w*|want\w*)\s+(?:to\s+be\s+accompanied|(?:a|his|her)\s+(?:companion|representative))|right\s+to\s+be\s+accompanied", s, re.I):
        return "requested_or_advised"
    if re.search(r"\baccompanied\s+by\b|\b(?:claimant|he|she)\s+and\s+(?:his|her|their)\s+(?:trade\s+)?union\s+rep|\bwith\s+the\s+claimant\s+and\s+(?:his|her)\s+(?:trade\s+)?union\s+rep", s, re.I):
        return "present"
    return "mentioned"

def _pick_date(dates, trig_start, trig_end, anchor):
    if not dates: return None
    if anchor == "before":
        # invitation: the letter date. Prefer a date before the trigger; else one directly after "dated"/"on" that is not
        # the proposed meeting date (handled separately).
        before = [d for d in dates if d[1] <= trig_start]
        if before: return before[-1]
        return dates[0]
    return min(dates, key=lambda d: min(abs(d[0] - trig_end), abs(d[1] - trig_start)))

def extract(facts: str, year_hint_default=None):
    events = []
    year_hint = year_hint_default
    prev = None  # (a, b, single full date) of the previous sentence
    for a, b in F.sentences(facts):
        raw = facts[a:b]
        s = F.norm_ws(raw)
        dates = find_dates(s, year_hint)
        full = [d for d in dates if d[3] == "day"]
        if full: year_hint = int(full[-1][2][:4])
        carried = None
        if not dates and prev and not re.search(r"\n\s*\d{1,3}\.?\s", facts[prev[1]:a] + raw[:6]):
            # same paragraph: re-run on the two-sentence span so the quote carries its own date
            a, s, carried = prev[0], F.norm_ws(facts[prev[0]:b]), prev[2]
            dates = [d for d in find_dates(s, year_hint) if d[2] == carried[2]]
        prev = (a, b, full[0]) if len(full) == 1 and not carried else None
        if not dates:
            # Undated status facts: the engine's explicit-status rule needs "was an appeal offered?" even without a date.
            for kind, rx, _ in RULES:
                if kind != "appeal_offered": continue
                m = rx.search(s)
                if m and re.search(r"\b(?:claimant|he|she|you)\b", s, re.I) and not re.search(r"\b(?:policy|procedure)\s+(?:says|states|provides)|\ban\s+employee\s+has\b", s, re.I):
                    st = "no" if re.search(r"\bno\s+(?:right\s+of\s+)?appeal\s+was\s+offered|\bnot\s+(?:offered|given|told|advised|informed)[^.;]{0,30}appeal|\b(?:do|does|did)\s+not\s+have\s+(?:the|a|any)\s+right\s+(?:of|to)\s+appeal", s, re.I) else "yes"
                    events.append({"kind": kind, "date": None, "precision": "none", "quote": F.norm_ws(raw), "span": [a, b],
                                   "rule": "appeal_offered.undated", "status": st, "trigger": s[m.start():m.end()][:60]})
            continue
        used_kinds = set()
        for kind, rx, anchor in RULES:
            m = rx.search(s)
            if not m: continue
            if kind == "appeal_lodged" and "appeal_heard" in used_kinds: continue
            if kind == "hearing" and "appeal_heard" in used_kinds:
                continue
            if kind == "outcome" and "appeal_outcome" in used_kinds:
                continue
            if kind == "outcome" and (re.search(r"\bappeal\w*\s+against\s+(?:the\s+decision\s+to\s+dismiss|(?:his|her|their)\s+dismissal)", s, re.I)
                                      or re.search(r"\bdraft\b", s[max(0, m.start() - 30):m.end()], re.I)):
                continue
            if kind == "outcome" and re.search(r"\b(?:following|after|pending)\s+(?:the\s+)?(?:\w+\s+)?outcome", s[max(0, m.start() - 30):m.end()], re.I):
                continue
            if kind == "outcome" and re.search(r"\bappeal\b", s, re.I) and re.search(r"outcome|upheld", s[m.start():m.end()], re.I):
                kind = "appeal_outcome"
            if kind == "companion" and not re.search(_MEET + r"|accompanied", s, re.I): continue
            if kind == "hearing":
                ty = re.search(_TYPE, s[max(0, m.start() - 20):m.end()], re.I)
                ty = ty.group(1).lower() if ty else ""
                if ty.startswith(("investigat", "fact")):
                    kind = "investigation_meeting"
                elif ty in ("welfare", "sickness") or re.search(r"\bmediat", s, re.I):
                    continue
                elif not ty:
                    kind = "meeting_untyped"
            d = _pick_date(dates, m.start(), m.end(), anchor)
            if anchor == "before":
                dm = re.search(r"\b(?:dated|letter\s+of|letter\s+on|wrote\s+(?:to\s+\w+(?:\s+\w+)?\s+)?on)\s+", s, re.I)
                if dm:
                    after = [x for x in dates if 0 <= x[0] - dm.end() <= 2]
                    if after: d = after[0]
            if carried and kind not in ("companion", "hearing", "appeal_heard", "meeting_untyped", "investigation_meeting", "appeal_offered"):
                continue
            if carried and not rx.search(s[s.find(F.norm_ws(raw)[:40]):]):
                continue  # in a carried span the trigger must sit in the new sentence
            ev = {"kind": kind, "date": d[2], "precision": d[3] + ("+carried" if carried else ""), "quote": s, "span": [a, b], "rule": kind,
                  "trigger": s[m.start():m.end()][:60]}
            if kind == "companion":
                ev["status"] = companion_status(s)
                if ev["status"] == "mentioned":
                    continue  # status unknown: not an event the engine can score
            if kind == "appeal_offered":
                ev["status"] = "no" if re.search(r"\bno\s+(?:right\s+of\s+)?appeal\s+was\s+offered|\bnot\s+(?:offered|given|told|advised|informed)[^.;]{0,30}appeal|\b(?:do|does|did)\s+not\s+have\s+(?:the|a|any)\s+right\s+(?:of|to)\s+appeal", s, re.I) else "yes"
            if kind == "invitation":
                t = re.search(_TYPE, s[m.start():m.end() + 40], re.I)
                ev["sub"] = t.group(1).lower() if t else None
                # proposed meeting date: "... meeting on D" after the trigger
                pm = re.search(_MEET + r"s?\b[^.;]{0,40}?\b(?:on|for)\s+(?:\w+day,?\s+)?", s[m.start():], re.I)
                if pm:
                    after = [x for x in dates if x[0] >= m.start() + pm.end() - 1 and x[0] <= m.start() + pm.end() + 2]
                    if after:
                        events.append({"kind": "hearing_proposed", "date": after[0][2], "precision": after[0][3], "quote": s,
                                       "span": [a, b], "rule": "invitation.proposed", "sub": ev["sub"], "trigger": ev["trigger"]})
                        if d is after[0] and len(dates) == 1:
                            ev = None  # only date is the meeting date; the letter date is unknown
            if kind in ("hearing", "appeal_heard"):
                r1, r2, nm = ROLE_AFTER.search(s), ROLE_BEFORE.search(s), BY_NAME.search(s)
                role = (r1.group(1) if r1 else r2.group(1) if r2 else None)
                if role or nm:
                    events.append({"kind": "heard_by", "of": kind, "date": d[2], "precision": d[3], "quote": s, "span": [a, b],
                                   "rule": "heard_by", "who_role": F.norm_ws(role) if role else None, "who_named": bool(nm)})
            if ev: events.append(ev)
            used_kinds.add(kind)
    return events

def verify(ev, facts_norm):
    """Independent check: quote is a whitespace-normalised substring of the facts; date re-parses from the quote alone
    (inferred-year dates must at least match day and month)."""
    q = F.norm_ws(ev["quote"])
    if q not in facts_norm: return False
    if ev["date"] is None: return True
    ds = find_dates(q, int(ev["date"][:4]))
    return any(d[2] == ev["date"] for d in ds)
