"""Deterministic extraction: facts span of one judgment -> engine CaseFacts (src/engine/types.ts), no model.

Input text is the depersonalised canonical text, so people appear as "the Claimant" or "Manager A", "Manager B"...
Each ProcEvent carries source 'replay' and a quote: the full sentence, a whitespace-normalised substring of the facts
the extraction ran on (masked or unmasked). Events whose quote still holds an honorific + name are dropped.

Mapping from extract.py kinds:
  invitation -> notice_sent (+ notice content flags read from the same sentence)
  hearing_proposed -> hearing_proposed (meetingOn)
  hearing (disciplinary) -> hearing_held ; hearing (grievance) -> grievance_meeting
  investigation_meeting -> investigation
  outcome -> decision_sent (dismissal / final_warning / warning) or grievance_outcome_sent
  appeal_offered (undated status) -> appeal_offered happened true/false, on null
  appeal_lodged / appeal_heard / appeal_outcome -> appeal_lodged / appeal_heard / appeal_outcome_sent
  heard_by -> sets `by` on the hearing or appeal it names (a pseudonymous party)
  companion postponement -> companion_postponement_requested / _refused (meetingOn when stated)
Plus explicit-status sentences with no date of their own (List F style): "no appeal was offered", "dismissed without a
hearing", "was not told of the right to be accompanied", "never received an outcome to the grievance" -> happened:false
or content flag false. Silence is never turned into a breach.

Dates: day precision -> on; inferred year -> on + note; month precision -> on null + note (deadline rules need a day).
"""
import re
import fhtext as F
import extract as X

EXTRACTOR_VERSION = "facts-v3"
PSEUDO = re.compile(r"\bManager\s+[A-Z]{1,2}\b")
WHO = r"(Manager\s+[A-Z]{1,2})"


def pid(name):
    return "p-" + name.lower().replace(" ", "-")


def _outcome(s):
    if re.search(r"\bfinal\s+(?:written\s+)?warning", s, re.I):
        return "final_warning"
    if re.search(r"\b(?:first\s+|written\s+|verbal\s+)warning", s, re.I):
        return "warning"
    if re.search(r"\bdismiss", s, re.I):
        return "dismissal"
    return None


NOTICE_RTA_YES = re.compile(r"\bright\s+to\s+be\s+accompanied|\b(?:could|may|might|entitled\s+to)\s+(?:be\s+)?(?:accompanied|bring\s+(?:a|an)\s+(?:companion|colleague|representative|trade\s+union))", re.I)
NOTICE_RTA_NO = re.compile(r"\b(?:did\s+not|does\s+not|failed\s+to|made\s+no)\s+(?:mention|refer\s+to|include|inform\s+\w+\s+of|advise\s+\w+\s+of|reference)\b[^.;]{0,40}?\b(?:right\s+to\s+be\s+accompanied|accompanied|companion)|\bno\s+(?:mention|reference)\s+(?:of|to)\s+(?:the\s+)?(?:right\s+to\s+be\s+accompanied|companion)|\bnot\s+(?:told|informed|advised|made\s+aware|notified)\s+(?:of|about)\s+(?:his|her|their|the)\s+right\s+to\s+be\s+accompanied|\b(?:was|were)\s+not\s+(?:offered|given|allowed|permitted)\s+(?:the\s+(?:right|opportunity)\s+)?to\s+be\s+accompanied|\bnot\s+(?:offered|given)\s+the\s+(?:right|opportunity|chance)\s+to\s+(?:be\s+accompanied|bring\s+a\s+companion)", re.I)
NOTICE_EVID_YES = re.compile(r"\b(?:enclos\w+|attach\w+|together\s+with|copies\s+of|copy\s+of|included)\b[^.;]{0,60}?\b(?:witness\s+statements?|statements|investigation\s+report|evidence|CCTV|notes\s+of)", re.I)
NOTICE_EVID_NO = re.compile(r"\b(?:not|never)\s+(?:been\s+)?(?:given|provided|sent|shown|supplied|disclosed)\s+(?:with\s+)?(?:copies\s+of\s+|a\s+copy\s+of\s+|any\s+of\s+)?(?:the\s+)?(?:written\s+|relevant\s+)?(?:witness\s+statements?|statements|investigation\s+report|evidence|CCTV)", re.I)
NOTICE_CONCERN = re.compile(r"\ballegations?\b|\bcharges?\b|\bconcerns?\b|\bpossible\s+(?:outcome|sanction)|\bcould\s+result\s+in\s+(?:dismissal|(?:his|her)\s+dismissal)|\bgross\s+misconduct", re.I)

STATUS = [
    # facts-v3 (tuned on training only): refused or withheld appeals, dismissals with no chance to answer
    ("appeal_offered", False, re.compile(r"\b(?:request|asked|attempt\w*|wish\w*)\s+to\s+appeal\b[^.;]{0,80}?\b(?:was\s+|were\s+)?(?:rejected|refused|declined|ignored|not\s+(?:allowed|permitted|accepted|entertained))|\b(?:refused|declined)\s+to\s+(?:hear|allow|entertain|consider|accept)\s+(?:an?\s+|the\s+|his\s+|her\s+|any\s+)?appeal|\bno\s+(?:opportunity|chance|option)\s+to\s+appeal|\bnot\s+(?:given|offered|afforded)\s+(?:an?\s+|any\s+|the\s+)?(?:opportunity|chance|option)\s+to\s+appeal|\b(?:letter|email)\s+(?:did\s+not|didn[’']t)\s+(?:say|state|tell|explain)\b[^.;]{0,60}?\bappeal", re.I)),
    ("hearing_held", False, re.compile(r"\bdismissed\b[^.;]{0,60}?\bwithout\s+(?:first\s+)?(?:being\s+given\s+|having\s+|any\s+|an?\s+)?(?:chance|opportunity)\s+to\s+(?:respond|explain|answer|put|give|state|defend)|\b(?:was|were)\s+(?:not\s+given|given\s+no)\s+(?:an?\s+|any\s+|the\s+)?(?:chance|opportunity)\s+to\s+(?:respond|explain|answer|put\s+(?:her|his|their)\s+(?:case|side))\b[^.;]{0,40}?\b(?:before|prior\s+to)\b|\bdismissed\s+(?:him|her|them|the\s+[Cc]laimant)?\s*(?:by|via|over\s+the)\s+(?:letter|e-?mail|text(?:\s+message)?|telephone|phone|WhatsApp)\b(?![^.;]{0,40}\b(?:after|following)\s+(?:a|the)\s+(?:disciplinary\s+)?(?:hearing|meeting))", re.I)),
    # (kind, happened, regex) for undated sentences that state status either way
    ("appeal_offered", False, re.compile(r"\b(?:was|were)\s+not\s+(?:offered|given|allowed|permitted|afforded)\s+(?:an?\s+|the\s+|any\s+)?(?:right\s+(?:of|to)\s+|opportunity\s+to\s+)?appeal|\bno\s+(?:right\s+(?:of|to)\s+)?appeal\s+(?:was\s+)?(?:offered|afforded|given)|\bno\s+right\s+(?:of|to)\s+appeal\s+(?:was\s+)?(?:afforded|given|offered)|\b(?:no|without\s+any)\s+mention\s+(?:in\s+the\s+letter\s+)?of\s+(?:a|the|any)\s+right\s+(?:of|to)\s+appeal|\b(?:did\s+not|does\s+not)\s+(?:include|mention|refer\s+to|contain|set\s+out)\b[^.;]{0,60}?\bright\s+(?:of|to)\s+appeal|\bnot\s+(?:told|informed|advised)\s+(?:of|about)\s+(?:a|the|any|her|his)\s+right\s+(?:of|to)\s+appeal|\bdid\s+not\s+know\s+that\s+(?:she|he|they)\s+could\s+appeal", re.I)),
    ("hearing_held", False, re.compile(r"\b(?:no|without\s+(?:a|any))\s+(?:formal\s+|disciplinary\s+)?(?:hearing|meeting)\s+(?:was|had\s+been|being)?\s*(?:held|arranged|convened)|\bdismissed\s+(?:him|her|them|the\s+Claimant|the\s+claimant)?\s*without\s+(?:a|any)\s+(?:\w+\s+)?(?:hearing|meeting)|\b(?:was|were)\s+not\s+invited\s+to\s+(?:a|an|any)\s+(?:formal\s+|disciplinary\s+)?(?:hearing|meeting)", re.I)),
    ("notice_sent", False, re.compile(r"\bno\s+(?:written\s+)?(?:invitation|notice|letter)\s+(?:was|had\s+been)\s+(?:sent|given|issued)|\b(?:was|were)\s+not\s+(?:told|informed|notified|made\s+aware)\s+(?:in\s+advance\s+)?(?:of|about)\s+(?:the\s+)?(?:allegations?|charges?|purpose\s+of\s+the\s+meeting|disciplinary)", re.I)),
    ("investigation", False, re.compile(r"\bno\s+investigation\s+(?:was|had\s+been)\s+(?:carried\s+out|conducted|undertaken)|\bthere\s+was\s+no\s+investigation", re.I)),
    ("appeal_heard", False, re.compile(r"\b(?:the\s+)?appeal\s+(?:was|were)\s+never\s+heard|\bno\s+appeal\s+(?:hearing|meeting)\s+(?:was|took)\s+(?:held|place|arranged)", re.I)),
    ("grievance_meeting", False, re.compile(r"\bno\s+grievance\s+(?:meeting|hearing)\s+(?:was|took)\s+(?:held|place|arranged)|\b(?:never|not)\s+invited\s+to\s+(?:a|any)\s+grievance\s+(?:meeting|hearing)", re.I)),
    ("grievance_outcome_sent", False, re.compile(r"\b(?:never|not)\s+(?:received|given|provided\s+with|sent)\s+(?:an?\s+|any\s+|the\s+)?(?:written\s+)?(?:outcome|response|decision)\s+(?:to|on|of)\s+(?:his|her|their|the)\s+grievance|\bgrievance\s+(?:was|were)\s+never\s+(?:dealt\s+with|responded\s+to|answered|determined)", re.I)),
]
POSTPONE_REQ = re.compile(r"\b(?:ask\w*|request\w*|sought)\b[^.;]{0,60}?\b(?:postpone\w*|reschedul\w*|rearrang\w*|adjourn\w*|move)\b[^.;]{0,120}?\b(?:companion|representative|rep\b|union|accompan\w+|colleague)|\b(?:companion|representative|rep\b|union\s+rep\w*)\b[^.;]{0,80}?\b(?:unavailable|not\s+available|could\s+not\s+attend|unable\s+to\s+attend|on\s+holiday|on\s+leave)", re.I)
POSTPONE_REFUSED = re.compile(r"\b(?:refus\w+|declin\w+|reject\w+|would\s+not|did\s+not\s+agree)\s+(?:to\s+)?(?:the\s+request\s+to\s+)?(?:postpone|reschedule|rearrange|adjourn|move)|\bwent\s+ahead\s+(?:in\s+(?:his|her|their)\s+absence|without\s+(?:the|his|her)\s+(?:companion|representative|union))", re.I)

INVESTIGATOR = re.compile(WHO + r"\s+(?:was\s+appointed\s+to\s+investigate|investigated|carried\s+out\s+(?:the|an)\s+investigation|conducted\s+(?:the|an)\s+investigation|was\s+the\s+investigat\w+\s+(?:officer|manager))|\binvestigat\w+\s+(?:was|were)\s+(?:carried\s+out|conducted|undertaken)\s+by\s+" + WHO + r"|\binvestigating\s+(?:officer|manager)\s*,?\s*" + WHO, re.I)
DISMISSER = re.compile(WHO + r"\s+(?:dismissed\s+the\s+[Cc]laimant|decided\s+to\s+dismiss|took\s+the\s+decision\s+to\s+dismiss|made\s+the\s+decision\s+to\s+dismiss)|\bdecision\s+to\s+dismiss\s+was\s+(?:taken|made)\s+by\s+" + WHO, re.I)
# facts-v3: an appeal heard or decided by someone the sentence itself says was involved earlier
APPEAL_SAME = re.compile(r"\bappeal\b[^.;]{0,100}?\b(?:heard|chaired|conducted|considered|dealt\s+with|decided|determined)\s+by\s+(?:the\s+same\s+(?:manager|person|individual|officer)|" + WHO + r"\s*,?\s+who\s+had\s+(?:also\s+)?(?:dismissed|investigated|taken\s+the\s+decision|made\s+the\s+decision|conducted\s+the\s+(?:investigation|disciplinary)|chaired\s+the\s+(?:disciplinary|hearing)|been\s+involved))|\b" + WHO + r"\s*,?\s+who\s+had\s+(?:also\s+)?(?:dismissed|investigated|taken\s+the\s+decision|made\s+the\s+decision|conducted\s+the\s+(?:investigation|disciplinary))[^.;]{0,80}?\b(?:heard|chaired|conducted|considered|dealt\s+with|decided)\s+the\s+appeal|\bthe\s+same\s+(?:manager|person|individual)\s+(?:who\s+(?:had\s+)?(?:dismissed|investigated)[^.;]{0,40}?\s+)?(?:heard|chaired|conducted|considered|decided)\s+the\s+appeal", re.I)
APPEAL_BY = re.compile(r"\bappeal\b[^.;]{0,80}?\b(?:heard|chaired|conducted|considered|dealt\s+with|determined)\s+by\s+" + WHO + r"|" + WHO + r"\s+(?:heard|considered|chaired|conducted|dealt\s+with)\s+the\s+appeal", re.I)
HEARING_BY = re.compile(r"\b(?:disciplinary\s+)?(?:hearing|meeting)\b[^.;]{0,80}?\b(?:chaired|conducted|heard|held)\s+by\s+" + WHO + r"|" + WHO + r"\s+(?:chaired|conducted)\s+the\s+(?:disciplinary\s+)?(?:hearing|meeting)", re.I)
DISMISSED = re.compile(r"\b(?:the\s+[Cc]laimant|[Ss]he|[Hh]e|[Tt]hey)\s+(?:was|were)\s+(?:summarily\s+|then\s+|subsequently\s+|duly\s+)?dismissed\b|\b(?:dismissed|sacked)\s+the\s+[Cc]laimant\b|\bdecision\s+(?:was\s+(?:taken|made)\s+)?to\s+dismiss\s+the\s+[Cc]laimant\b"
    r"|\b(?:the\s+[Cc]laimant[’']s|[Hh]er|[Hh]is)\s+employment\s+(?:was\s+)?terminated\b|\btermination\s+letter\b|\bconfirm\w*\s+(?:her|his|the\s+[Cc]laimant[’']s)\s+dismissal|\bterminate\s+your\s+employment|\bletter\s+of\s+dismissal\b|\bdismissal\s+letter\b", re.I)
GRIEVANCE_RAISED = re.compile(r"\b(?:raised|submitted|lodged|sent|put\s+in)\s+(?:a|an|her|his|their)\s+(?:formal\s+|written\s+)?grievance", re.I)


def _first_who(rx, s):
    m = rx.search(s)
    if not m:
        return None
    return next((g for g in m.groups() if g), None)


def build(facts_text, nation, decision_date, categories=None):
    """facts_text: the (masked or unmasked) depersonalised facts. Returns (CaseFacts dict, grievance CaseFacts dict or
    None, stats)."""
    fn = F.norm_ws(facts_text)
    raw = X.extract(facts_text)
    events, gevents = [], []
    parties = {}
    roles = {}
    stats = {"raw_events": len(raw), "dropped_name": 0, "dropped_unverified": 0}
    n = [0]

    def party(name, role):
        p = pid(name)
        if p not in parties:
            parties[p] = {"id": p, "role": role, "label": name}
            roles[p] = role
        return p

    def add(target, ev, src):
        q = F.norm_ws(src.get("quote", ""))
        if not q or q not in fn:
            stats["dropped_unverified"] += 1
            return None
        if F.has_name_residue(q):
            stats["dropped_name"] += 1
            return None
        n[0] += 1
        ev = {"id": f"e{n[0]}", **ev, "source": "replay", "quote": q}
        prec = src.get("precision", "day")
        d = src.get("date")
        if d is None or prec == "none":
            ev["on"] = None
        elif prec.startswith("month"):
            ev["on"] = None
            ev["note"] = f"Date known to the month only: {d}."
        else:
            ev["on"] = d
            if prec.startswith("inferred-year"):
                ev["note"] = "Year inferred from the surrounding findings."
        if ev["on"] and decision_date and ev["on"] > decision_date:
            return None
        target.append(ev)
        return ev

    for e in raw:
        s = e["quote"]
        k = e["kind"]
        grievance = bool(re.search(r"\bgrievance", s, re.I)) and not re.search(r"\bdisciplin", s, re.I)
        if k == "invitation":
            if grievance or (e.get("sub") or "").startswith(("investigat", "fact", "welfare", "sickness", "absence", "consultation", "redundancy")):
                continue
            notice = {}
            if NOTICE_RTA_NO.search(s):
                notice["rightToBeAccompanied"] = False
            elif NOTICE_RTA_YES.search(s):
                notice["rightToBeAccompanied"] = True
            if NOTICE_EVID_NO.search(s):
                notice["evidence"] = False
            elif NOTICE_EVID_YES.search(s):
                notice["evidence"] = True
            if NOTICE_CONCERN.search(s):
                notice["concern"] = True
            ev = {"kind": "notice_sent"}
            if notice:
                ev["notice"] = notice
            add(events, ev, e)
        elif k == "hearing_proposed":
            if grievance:
                continue
            add(events, {"kind": "hearing_proposed", "meetingOn": e["date"]} if e.get("precision", "").startswith(("day", "inferred")) else {"kind": "hearing_proposed"}, e)
        elif k == "hearing":
            if grievance or (e.get("trigger") and re.search(r"grievance", e["trigger"], re.I)):
                add(gevents, {"kind": "grievance_meeting"}, e)
            elif re.search(r"\bappeal", e.get("trigger", ""), re.I):
                continue
            else:
                who = _first_who(HEARING_BY, s)
                ev = {"kind": "hearing_held"}
                if who:
                    ev["by"] = party(who, "hearing_officer")
                add(events, ev, e)
        elif k == "investigation_meeting":
            who = _first_who(INVESTIGATOR, s)
            ev = {"kind": "investigation"}
            if who:
                ev["by"] = party(who, "investigator")
            add(events, ev, e)
        elif k == "outcome":
            if grievance or re.search(r"\bgrievance", e.get("trigger", ""), re.I):
                up = None if not re.search(r"upheld", s, re.I) else ("grievance_rejected" if re.search(r"\bnot\s+upheld|\brejected", s, re.I) else "grievance_upheld")
                ev = {"kind": "grievance_outcome_sent"}
                if up:
                    ev["outcome"] = up
                add(gevents, ev, e)
                continue
            oc = _outcome(e.get("trigger", "") + " " + s)
            if not oc:
                continue
            ev = {"kind": "decision_sent", "outcome": oc}
            dec = {}
            if re.search(r"\bletter\b|\bin\s+writing\b|\bwrote\b|\bemail", s, re.I):
                dec["inWriting"] = True
            if re.search(r"\b(?:did\s+not|does\s+not|failed\s+to|made\s+no)\s+(?:mention|refer\s+to|include|give|offer|provide)\b[^.;]{0,30}?\bappeal|\bno\s+(?:right\s+of\s+)?appeal\b|\bwithout\s+(?:a|any)\s+right\s+of\s+appeal", s, re.I):
                dec["rightOfAppeal"] = False
            elif re.search(r"\bright\s+(?:of|to)\s+(?:an\s+)?appeal|\b(?:could|may)\s+appeal", s, re.I):
                dec["rightOfAppeal"] = True
            if dec:
                ev["decision"] = dec
            who = _first_who(DISMISSER, s)
            if who:
                ev["by"] = party(who, "decision_maker")
            add(events, ev, e)
        elif k == "appeal_offered":
            target = gevents if grievance else events
            add(target, {"kind": "appeal_offered", "happened": e.get("status") != "no"}, e)
        elif k == "appeal_lodged":
            add(gevents if grievance else events, {"kind": "appeal_lodged"}, e)
        elif k == "appeal_heard":
            who = _first_who(APPEAL_BY, s)
            ev = {"kind": "appeal_heard"}
            if who:
                ev["by"] = party(who, "appeal_officer")
            add(gevents if grievance else events, ev, e)
        elif k == "appeal_outcome":
            add(gevents if grievance else events, {"kind": "appeal_outcome_sent"}, e)
        elif k == "companion" and e.get("status") == "postponement":
            if POSTPONE_REFUSED.search(s):
                add(events, {"kind": "companion_postponement_refused"}, e)
            elif POSTPONE_REQ.search(s):
                ev = {"kind": "companion_postponement_requested"}
                if e.get("precision", "").startswith(("day", "inferred")):
                    ev["meetingOn"] = e["date"]
                add(events, ev, e)

    # Undated explicit-status sentences and people named by role.
    for a, b in F.sentences(facts_text):
        s = F.norm_ws(facts_text[a:b])
        src = {"quote": s, "date": None, "precision": "none"}
        for kind, happened, rx in STATUS:
            if rx.search(s):
                target = gevents if kind.startswith("grievance") else events
                if not any(ev["quote"] == s and ev["kind"] == kind for ev in target):
                    add(target, {"kind": kind, "happened": happened}, src)
        for flag, rx in (("rightToBeAccompanied", NOTICE_RTA_NO), ("evidence", NOTICE_EVID_NO)):
            if not rx.search(s) or any(ev["quote"] == s for ev in events):
                continue
            if flag == "evidence" and not re.search(r"\b(?:before|prior\s+to|in\s+advance\s+of)\s+the\s+(?:disciplinary\s+)?(?:hearing|meeting)", s, re.I):
                continue
            if re.search(r"\bletter\b|\binvit\w+|\bwrote\b|\bnotice\b", s, re.I):
                # the sentence is about the notice itself
                add(events, {"kind": "notice_sent", "notice": {flag: False}}, src)
            else:
                # the content fact belongs to a notice the findings record elsewhere; never invent the notice
                first = next((ev for ev in events if ev["kind"] == "notice_sent" and ev.get("happened", True)), None)
                if first is not None and (first.get("notice") or {}).get(flag) is None and not F.has_name_residue(s):
                    first.setdefault("notice", {})[flag] = False
                    first.setdefault("note", "")
                    first["note"] = (first["note"] + " " if first["note"] else "") + "Content fact from: " + s[:300]
                elif first is None:
                    # engine contentOnly: feeds the content rules, never counts as the written notice
                    add(events, {"kind": "notice_sent", "contentOnly": True, "notice": {flag: False}}, src)
        if GRIEVANCE_RAISED.search(s) and not any(ev["quote"] == s for ev in gevents):
            ds = [d for d in X.find_dates(s) if d[3] == "day"]
            add(gevents, {"kind": "grievance_raised"}, {"quote": s, "date": ds[0][2] if len(ds) == 1 else None, "precision": "day" if len(ds) == 1 else "none"})
        who = _first_who(INVESTIGATOR, s)
        if who and not any(ev["kind"] == "investigation" and ev.get("by") == pid(who) for ev in events):
            ds = [d for d in X.find_dates(s) if d[3] == "day"]
            add(events, {"kind": "investigation", "by": party(who, "investigator")}, {"quote": s, "date": ds[0][2] if len(ds) == 1 else None, "precision": "day" if len(ds) == 1 else "none"})
        m_same = APPEAL_SAME.search(s)
        if m_same and not any(ev["quote"] == s and ev["kind"] == "appeal_heard" for ev in events + gevents):
            who = next((g for g in m_same.groups() if g), None)
            p_same = party(who, "decision_maker") if who else party("The same manager", "decision_maker")
            earlier = "investigation" if re.search(r"\binvestigat", s, re.I) else "hearing_held" if re.search(r"\b(?:chaired|disciplinary\s+hearing)", s, re.I) else "decision_sent"
            target = gevents if re.search(r"\bgrievance", s, re.I) and not re.search(r"\bdisciplin", s, re.I) else events
            add(target, {"kind": earlier, "by": p_same}, src)
            add(target, {"kind": "appeal_heard", "by": p_same}, src)
        who = _first_who(APPEAL_BY, s)
        if who:
            for ev in events + gevents:
                if ev["kind"] == "appeal_heard" and "by" not in ev:
                    ev["by"] = party(who, "appeal_officer")
                    break
            else:
                if not any(ev["kind"] == "appeal_heard" for ev in events + gevents):
                    ds = [d for d in X.find_dates(s) if d[3] == "day"]
                    add(events, {"kind": "appeal_heard", "by": party(who, "appeal_officer")}, {"quote": s, "date": ds[0][2] if len(ds) == 1 else None, "precision": "day" if len(ds) == 1 else "none"})
        who = _first_who(DISMISSER, s)
        if who:
            for ev in events:
                if ev["kind"] == "decision_sent" and "by" not in ev:
                    ev["by"] = party(who, "decision_maker")
                    break

    # A dismissal stated without a date of its own still makes the dismissal rules applicable (findings mode).
    if not any(ev["kind"] == "decision_sent" for ev in events):
        for a, b in F.sentences(facts_text):
            s2 = F.norm_ws(facts_text[a:b])
            if DISMISSED.search(s2) and not re.search(r"\b(?:if|would|could|might|threat\w*|risk|warned|may|not\s+dismissed|resign\w*|redundan\w*|mutual\w*)\b|\bappeal\b|\bgrievance\b|\bclaim\w*\s+(?:was|is)\s+dismissed", s2, re.I):
                ds = [d for d in X.find_dates(s2) if d[3] == "day"]
                ev = {"kind": "decision_sent", "outcome": "dismissal"}
                if re.search(r"\b(?:never|not)\s+(?:provided|given|sent|issued)\s+(?:with\s+)?(?:a|any)\s+(?:dismissal|outcome)\s+letter|\bno\s+(?:dismissal|outcome)\s+letter", fn, re.I):
                    ev["decision"] = {"inWriting": False}
                if add(events, ev, {"quote": s2, "date": ds[0][2] if len(ds) == 1 else None, "precision": "day" if len(ds) == 1 else "none"}):
                    break
    # Content facts about the dismissal decision stated in their own sentence.
    dec = next((ev for ev in events if ev["kind"] == "decision_sent"), None)
    if dec is not None:
        if re.search(r"\b(?:never|not)\s+(?:provided|given|sent|issued)\s+(?:with\s+)?(?:a|any)\s+(?:dismissal|outcome)\s+letter|\bno\s+(?:dismissal|outcome)\s+letter\s+was", fn, re.I) and (dec.get("decision") or {}).get("inWriting") is None:
            dec.setdefault("decision", {})["inWriting"] = False

    # One party record per pseudonym, with its first role; the engine reads earlier involvement from `by` on events.
    plist = [{"id": "p-claimant", "role": "subject", "label": "the Claimant"}] + list(parties.values())
    redundancy = bool(categories and "redundancy" in categories) and bool(re.search(r"\b(?:by\s+reason|on\s+(?:the\s+)?grounds?)\s+of\s+redundancy", fn, re.I)) \
        and not re.search(r"\bmisconduct|\bdisciplinary\b", fn, re.I)
    facts = {"caseType": "disciplinary", "nation": nation, "ruleSetId": "UK-ACAS-DG-2015", "events": events, "parties": plist}
    if redundancy:
        facts["redundancy"] = True
    if re.search(r"\bgross\s+misconduct", fn, re.I):
        facts["grossMisconduct"] = True
    gfacts = None
    if gevents:
        gfacts = {"caseType": "grievance", "nation": nation, "ruleSetId": "UK-ACAS-DG-2015", "events": gevents, "parties": plist}
    stats["events"] = len(events) + len(gevents)
    return facts, gfacts, stats
