"""Gold labels from what the tribunal decided: rules over the conclusions and remedy text only (never the facts span).

For each judgment:
  upliftApplied / upliftPct  regex v2 (fhtext.uplift_awarded) on this judgment and any judgment sharing its case number
  codeBreachesFound          engine rule ids the tribunal found the employer failed (tribunal voice, a failure signal, a
                             topic that names the duty, and the Acas Code / s.207A / an uplift within 3 sentences)
  breachesRejected           engine rule ids the tribunal said were complied with or not unreasonably failed
Every label carries a quote that is a whitespace-normalised substring of the depersonalised canonical text of the
judgment it came from (sourceJudgmentId), outside the facts span. verify_quote() re-checks it independently.

No model is used. Labeller id: rules-v1.
"""
import re
import fhtext as F

LABELLER = "rules-v5"

# Sentences that are not the tribunal deciding: statute and Code recitals, questions, party submissions, case law.
NOT_TRIBUNAL = re.compile(
    r"\?|\b(?:submit\w*|contend\w*|argu\w+|(?:claimant|respondent|she|he|they|it)\s+alleg\w+|assert\w*|asserted|complain\w*\s+that|claims?\s+that|seeks?|sought|"
    r"invite\w*|urged|counsel|Mr\b|Ms\b|representative\s+(?:said|says)|the\s+issues?\s+(?:is|are|was|were)|list\s+of\s+issues|"
    r"whether\s+the\s+respondent|if\s+the\s+tribunal|if\s+so|did\s+the\s+respondent|was\s+there\s+a)\b"
    r"|\[\d{4}\]|\bUKEAT\b|\bEWCA\b|\bIRLR\b|\bICR\b|\s v\.?\s+[A-Z]"
    r"|\bmay,\s+if\s+it\s+considers|\bincrease\s+(?:any|the)\s+award\s+(?:it\s+makes\s+)?(?:to\s+the\s+employee\s+)?by\s+(?:no\s+more\s+than|up\s+to)"
    r"|\bthis\s+section\s+applies|^\W*\(\d\)|\bSchedule\s+A2\b|\bprovides\s+(?:that|as\s+follows)|\bstates?\s+(?:that|as\s+follows)|\bsays?\s*:"
    r"|^\W*[\"“‘]|\bEmployers?\s+(?:and\s+employees\s+)?should\b|\bwhich\s+(?:states|provides|says|reads)|\bprovides\b|\brequires\b|\bstates\b"
    r"|\b(?:the\s+)?claimant\s+(?:said|says|stated|told|gave\s+evidence|maintain\w*|accepted|brings?|brought)|\bbrings?\s+(?:complaints?|claims?)"
    r"|\b(?:position|case|evidence)\s+(?:was|is)\s+that|\bclaimant[’']?s?\s+(?:own\s+)?(?:unreasonable\s+)?failure|\bfailure\s+(?:by|of)\s+the\s+claimant"
    r"|\bthe\s+claimant\s+(?:unreasonably\s+)?failed|\bremote\s+hearing|\bCVP\b|\b(?:this|final|preliminary|tribunal)\s+hearing|\bsection\s+38\b|\bparticulars\s+of\s+employment|statement\s+of\s+(?:employment\s+)?particulars"
    r"|\b(?:claimant|respondent)[’']s\s+case\b|\bcomplained\s+of\b|\brel(?:y|ies|ied)\s+(?:primarily\s+)?on\b|\b(?:He|She|They|It)\s+said\b|\bsaid\s+that\b|\bno\s+reduction\b"
    r"|\bclaimant\s+also\s+failed\b|\bfully\s+aware\s+of\s+the\s+right|\bthe\s+allegation\s+is\s+that\b|\bno\s+strict\s+legal\s+requirement\b|\bthe\s+question\s+of\b"
    r"|\bET\s+Case\s+No\b|\bIn\s+[A-Z][\w’'-]+\s+v\s|\bnot\s+(?:been\s+)?found\s+(?:to\s+be\s+)?a\s+breach|\bcannot\s+be\s+said\s+to\s+be\s+unreasonable|\bwas\s+not\s+found\s+to\s+be\s+credible"
    r"|\bEHRC\b|\bEquality\s+and\s+Human\s+Rights|\bCode\s+of\s+Practice\s+on\s+Employment\b|\bflexible\s+working\b|\breasonable\s+adjustments?\b|\binference\b"
    r"|\bCourt\s+of\s+Appeal\b|\bEAT\b|\b(?:held|confirmed|established)\s+that\b|\brefers?\s+to\b|\bidentified\s+by\b|\backnowledged\s+the\s+criticism|\bwritten\s+statements?\s+of\s+(?:terms|particulars)"
    r"|\bthere\s+should\s+be\b|\bshould\s+be\s+dealt\b|\bbest\s+practice\b|\bwhat\s+benefit\b|\bPolkey\b|\bredundancy\b"
    r"|\b(?:must|will|should|has\s+to|have\s+to)\s+consider\b|\bthe\s+question\s+(?:is|was)|\bschedule\s+of\s+loss|\bSOL\b|\bET[13]\b", re.I)
ANCHOR = re.compile(r"\bAcas\b|\bACAS\b|\bCode\s+of\s+Practice\b|\bthe\s+Code\b|\b207A\b|\buplift|\bCOP\b", re.I)
FAIL = re.compile(
    r"\bfail\w*|\bbreach\w*|\bdid\s+not\s+compl\w+|\bnot\s+complied|\bnon-?compliance|\bnever\b|\bwithout\s+(?:a|an|any)\b|\bdenied\b|"
    r"\brefus\w+|\black\s+of\b|\babsence\s+of\b|\bno\s+(?:\w+\s+){0,2}(?:was|were)\s+(?:held|offered|given|provided|sent|made|carried)|"
    r"\bwas\s+not\s+(?:offered|given|told|informed|notified|provided|invited|allowed|permitted|heard|held|sent|independent|impartial)|"
    r"\bwere\s+not\s+(?:offered|given|provided|sent|held)|\bnot\s+(?:offered|given)\s+(?:an?|the|any)\b|"
    r"\bdid\s+not\s+(?:offer|give|hold|provide|inform|tell|notify|invite|allow|permit|hear|deal|investigate|send|arrange|convene|respond)|"
    r"\b(?:had|has)\s+(?:already\s+|previously\s+)?been\s+involved|\balready\s+involved|\bpreviously\s+involved|\bunreasonabl\w*\s+delay|\bnot\s+well\s+founded", re.I)
WITHOUT_DELAY = re.compile(r"\bwithout\s+(?:any\s+)?unreasonable\s+delay", re.I)
REJECT = re.compile(
    r"\b(?:did|does)\s+not\s+(?:unreasonably\s+)?fail|\bno\s+(?:unreasonable\s+)?failure|\bnot\s+(?:an?\s+)?(?:unreasonable\s+)?failure|"
    r"\b(?:fully\s+|broadly\s+|substantially\s+)?complied\s+with|\bdid\s+comply|\bwas\s+compliant|\bno\s+breach|\bnot\s+(?:in\s+)?breach|"
    r"\bwas\s+not\s+(?:a\s+)?breach|\bnot\s+unreasonabl\w+|\b(?:we|I)\s+(?:do|did)\s+not\s+(?:find|consider|accept|agree)\b|"
    r"\b(?:the\s+)?(?:Acas\s+)?Code\s+(?:did|does)\s+not\s+apply|\bnot\s+(?:a\s+)?(?:disciplinary|grievance)\s+(?:matter|situation)|"
    r"\b(?:has|have|did|do|does)\s+not\s+(?:\w+\s+){0,8}?f(?:ou|i)nd\s+(?:that\s+there\s+was\s+)?a\s+breach|\bnot\s+conclude\s+that\s+there\s+was\s+an?\s+(?:unreasonable\s+)?failure|\bexcept\s+that\b|\bwas\s+(?:notified|informed|told|advised)\s+of\s+(?:her|his|the|their)\s+right|\bwas\s+(?:offered|given)\s+(?:an?\s+|the\s+)?(?:opportunity\s+to\s+)?appeal|\bno\s+suggestion|\bno\s+wholesale|\bno\s+evidence\s+(?:of|that)|\bhad\s+the\s+right\s+(?:to|of)\b|\bwas\s+(?:offered|given|told\s+of)\s+the\s+right|\bnot\s+well[- ]founded|\bno\s+(?:basis|reason)\s+(?:for|to)\s+(?:an?\s+)?(?:uplift|increase|adjust)|\bdecline\w*\s+to\s+(?:make|award|apply|order)", re.I)

# topic -> rule id (disciplinary). Each pattern names the duty.
TOPICS = [
    ("DG2015-appeal-independent", re.compile(
        r"\bappeal\w*\b[^.]{0,160}?\b(?:not\s+(?:\w+\s+)?independent|independen\w+|impartial\w*|already\s+(?:been\s+)?involved|previously\s+(?:been\s+)?involved|"
        r"had\s+(?:been\s+)?involved|been\s+involved|same\s+(?:person|manager|individual|officer)|who\s+had\s+(?:dismissed|investigated|taken\s+the\s+decision|made\s+the\s+decision)|"
        r"dismissing\s+(?:manager|officer)|investigating\s+(?:manager|officer)|judge\s+in\s+(?:his|her|their)\s+own\s+cause|marking\s+(?:his|her|their)\s+own\s+homework)"
        r"|\b(?:not\s+independent|independen\w+|impartial\w*|previously\s+involved|already\s+involved|same\s+(?:person|manager))\b[^.]{0,120}?\bappeal"
        r"|\bpara(?:graph)?s?\s+(?:\d+\s*(?:,|and|&)\s*)*27\b", re.I)),
    ("DG2015-appeal-delay", re.compile(
        r"\bappeal\w*\b[^.]{0,100}?\b(?:delay\w*|not\s+heard\s+(?:for|until)|took\s+\w+\s+(?:weeks|months)|weeks?\s+later|months?\s+later)"
        r"|\bdelay\w*\b[^.]{0,80}?\bappeal|\bpara(?:graph)?s?\s+(?:\d+\s*(?:,|and|&)\s*)*26\b(?=[^.]{0,120}\bdelay)", re.I)),
    ("DG2015-dismissal-appeal", re.compile(
        r"\b(?:no|any)\s+(?:right\s+(?:of|to)\s+|opportunity\s+to\s+)?appeal\b|\bright\s+(?:of|to)\s+(?:an\s+)?appeal|"
        r"\b(?:offer|allow|provide|give|permit)\w*\s+(?:him|her|them|the\s+claimant\s+)?(?:with\s+)?(?:an?\s+|the\s+|any\s+)?(?:right\s+(?:of|to)\s+|(?:opportunity|chance)\s+to\s+)?appeal|\bto\s+be\s+accompanied\s+or\s+to\s+appeal|"
        r"\bappeal\s+(?:was|were)\s+(?:not\s+(?:offered|heard|considered|dealt\s+with|allowed|permitted)|never\s+(?:heard|offered|dealt\s+with))(?!\s+(?:by|impartially|independently|properly|fairly))|"
        r"\b(?:failure|failed|refus\w+)\s+to\s+(?:hear|deal\s+with|consider|hold|arrange)\s+(?:an?\s+|the\s+|his\s+|her\s+)?appeal|"
        r"\bpara(?:graph)?s?\s+(?:\d+\s*(?:,|and|&)\s*)*22\b", re.I)),
    ("DG2015-appeal-result", re.compile(
        r"\b(?:outcome|result|decision)\s+of\s+(?:the|his|her)\s+appeal\b[^.]{0,80}?\bwriting|\b(?:not|never)\s+(?:told|informed|notified|given|sent|received)\s+(?:of\s+)?(?:the|an?)\s+(?:appeal\s+)?(?:outcome|result|decision)\s+of\s+(?:the|his|her)\s+appeal|"
        r"\bpara(?:graph)?s?\s+(?:\d+\s*(?:,|and|&)\s*)*29\b", re.I)),
    ("DG2015-written-notice", re.compile(
        r"\b(?:not|never)\s+(?:been\s+)?(?:told|informed|notified|advised|made\s+aware)\s+(?:in\s+writing\s+)?(?:of|about)\s+(?:the\s+)?(?:allegations?|charges?|case\s+(?:against|to\s+answer)|disciplinary|accusations?|concerns?|possibility\s+of\s+dismissal|risk\s+of\s+dismissal|potential\s+consequences)|"
        r"\b(?:no|without\s+(?:any\s+)?)\s*(?:written\s+)?(?:notification|notice|invitation|invite|warning)\s+(?:of|to|that|letter)|"
        r"\b(?:fail\w*|failure)\s+to\s+(?:inform|notify|tell|advise|warn|set\s+out|put)\s+(?:him|her|them|the\s+claimant)?\s*(?:in\s+writing\s+)?(?:of\s+)?(?:the\s+)?(?:allegations?|charges?|case|concerns?|that\s+(?:dismissal|(?:he|she|they)\s+(?:could|might|may)\s+be\s+dismissed)|possib\w+\s+(?:of\s+)?(?:dismissal|sanction)|consequences?)|"
        r"\binform\s+the\s+claimant\s+of\s+the\s+(?:problem|allegations?|case)|\bnot\s+(?:clearly\s+)?informed\s+of\s+the\s+(?:nature|basis|problem|allegations?)|"
        r"\bpara(?:graph)?s?\s+(?:\d+\s*(?:,|and|&)\s*)*9\b", re.I)),
    ("DG2015-evidence", re.compile(
        r"\b(?:not|never)\s+(?:been\s+)?(?:given|provided|sent|shown|supplied|disclosed)\s+(?:with\s+)?(?:copies\s+of\s+|a\s+copy\s+of\s+|any\s+of\s+)?(?:the\s+)?(?:any\s+)?(?:written\s+|relevant\s+)?(?:evidence|witness\s+statements?|statements|investigation\s+report|documents|CCTV|notes)|"
        r"\b(?:fail\w*|failure)\s+to\s+(?:provide|disclose|share|give|send)\s+(?:him|her|them|the\s+claimant)?\s*(?:with\s+)?(?:copies\s+of\s+|a\s+copy\s+of\s+)?(?:the\s+)?(?:written\s+|relevant\s+)?(?:evidence|witness\s+statements?|(?:written\s+)?statements|investigation\s+report|documents|CCTV|notes)", re.I)),
    ("DG2015-right-accompanied", re.compile(
        r"\bright\s+to\s+be\s+accompanied|\b(?:companion|accompan\w+)\b|\b(?:trade\s+union|union)\s+rep\w*\b[^.]{0,60}?\b(?:refus|not\s+(?:allowed|permitted))|"
        r"\bpara(?:graph)?s?\s+(?:\d+\s*(?:,|and|&)\s*)*1[345]\b", re.I)),
    ("DG2015-companion-postpone", re.compile(
        r"\bpostpon\w+[^.]{0,120}?\b(?:companion|representative|union\s+rep\w*|accompan\w+)|\b(?:companion|representative|union\s+rep\w*|accompan\w+)[^.]{0,120}?\bpostpon\w+|"
        r"\bsection\s+10\s*\(4\)|\bs\.?\s*10\s*\(4\)", re.I)),
    ("DG2015-hearing", re.compile(
        r"\b(?:no|without\s+(?:a|any))\s+(?:formal\s+|disciplinary\s+|proper\s+)?(?:hearing|meeting)\b|"
        r"\b(?:fail\w*|failure|refus\w+)\s+to\s+(?:hold|convene|arrange|conduct|invite\s+\w+\s+to)\s+(?:an?\s+|any\s+)?(?:formal\s+|disciplinary\s+|proper\s+)?(?:hearing|meeting)|"
        r"\b(?:hearing|meeting)\s+(?:was|were)\s+(?:not|never)\s+(?:held|convened|arranged)|\bdismissed\s+(?:him|her|them|the\s+claimant)?\s*without\s+(?:a|any)\s+(?:\w+\s+)?(?:hearing|meeting)|"
        r"\bnot\s+(?:afforded|given|offered)\s+(?:the\s+right\s+to\s+|an?\s+|any\s+)?(?:\w+\s+)?(?:hearing|meeting)\b|"
        r"\b(?:not|never)\s+(?:invited|called)\s+to\s+(?:a|an|any)\s+(?:\w+\s+)?(?:meeting|hearing)|\bopportunity\s+to\s+(?:state\s+(?:his|her|their)\s+case|respond|answer|put\s+(?:his|her|their)\s+case)|"
        r"\bpara(?:graph)?s?\s+(?:\d+\s*(?:,|and|&)\s*)*1[12]\b", re.I)),
    ("DG2015-investigate", re.compile(
        r"\b(?:no|any|an?\s+(?:adequate|proper|reasonable|sufficient|fair)|insufficient|inadequate|(?:adequate|proper|reasonable|sufficient|fair|full)|cursory|flawed)\s+investigation\b|"
        r"\b(?:fail\w*|failure)\s+to\s+(?:carry\s+out|conduct|undertake|investigate)|\bestablish\s+the\s+facts|\bno\s+(?:real\s+|proper\s+)?investigation|\binvestigation\s+was\s+(?:not|never|inadequate|insufficient|flawed|cursory)|"
        r"\bpara(?:graph)?s?\s+(?:\d+\s*(?:,|and|&)\s*)*5\b", re.I)),
    ("DG2015-separate-investigator", re.compile(
        r"\bsame\s+(?:person|manager|individual|officer)\s+(?:who\s+)?(?:investigat\w+|conducted\s+the\s+investigation|carried\s+out\s+the\s+investigation)|"
        r"\binvestigat\w+[^.]{0,80}?\b(?:and|as\s+well\s+as)\s+(?:then\s+)?(?:chaired|heard|conducted|took)\s+the\s+(?:disciplinary|decision|hearing)|"
        r"\b(?:investigator|investigating\s+officer)\s+and\s+(?:the\s+)?(?:decision[- ]maker|disciplinary\s+officer|dismissing\s+officer|hearing\s+officer)|"
        r"\bpara(?:graph)?s?\s+(?:\d+\s*(?:,|and|&)\s*)*6\b", re.I)),
    ("DG2015-decision-writing", re.compile(
        r"\b(?:not|never)\s+(?:been\s+)?(?:informed|told|notified|given|sent)\s+(?:of\s+)?(?:the\s+)?(?:decision|outcome|reasons?)\b[^.]{0,40}?\bwriting|"
        r"\bno\s+(?:written\s+)?(?:outcome|dismissal|decision)\s+letter|\bcommunicate\s+the\s+decision\s+(?:to\s+the\s+claimant\s+)?in\s+writing|\bunwilling\s+to\s+send\s+a\s+dismissal\s+letter|\b(?:no|without)\s+(?:written\s+)?reasons?\s+(?:for|being)|"
        r"\b(?:fail\w*|failure)\s+to\s+(?:confirm|provide|give|set\s+out)\s+(?:the\s+)?(?:decision|outcome|reasons?|dismissal)\s+(?:in\s+writing|for)|"
        r"\bpara(?:graph)?s?\s+(?:\d+\s*(?:,|and|&)\s*)*18\b", re.I)),
]
# grievance topics: only when the sentence is about a grievance
G_TOPICS = [
    ("DG2015-g-meeting", re.compile(
        r"\b(?:no|without\s+(?:a|any))\s+(?:grievance\s+)?(?:meeting|hearing)\b|\b(?:fail\w*|failure|refus\w+)\s+to\s+(?:hold|convene|arrange|invite\s+\w+\s+to)\s+(?:an?\s+|any\s+)?(?:grievance\s+|formal\s+)?(?:meeting|hearing)|"
        r"\bgrievance\b[^.]{0,120}?\b(?:delay\w*|not\s+(?:dealt\s+with|progressed|investigated|actioned|addressed|heard)|never\s+(?:dealt\s+with|investigated|heard|addressed)|ignored)|"
        r"\b(?:fail\w*|failure|refus\w+)\s+to\s+(?:deal\s+with|progress|investigate|address|consider|hear|action|engage\s+with)\s+(?:the\s+|his\s+|her\s+|their\s+|any\s+)?(?:\w+\s+)?grievances?|"
        r"\bpara(?:graph)?s?\s+(?:\d+\s*(?:,|and|&)\s*)*3[3-6]\b", re.I)),
    ("DG2015-g-decision", re.compile(
        r"\b(?:no|without\s+(?:a|any))\s+(?:written\s+)?(?:outcome|decision|response)\b|\b(?:fail\w*|failure|refus\w+)\s+to\s+(?:respond|reply|provide\s+(?:an?\s+)?(?:outcome|decision|response)|communicate)|"
        r"\b(?:never|not)\s+(?:received|given|provided\s+with|sent)\s+(?:an?\s+|the\s+|any\s+)?(?:written\s+)?(?:outcome|decision|response)|"
        r"\bpara(?:graph)?s?\s+(?:\d+\s*(?:,|and|&)\s*)*40\b", re.I)),
    ("DG2015-g-appeal-independent", re.compile(
        r"\bappeal\w*\b[^.]{0,160}?\b(?:not\s+(?:\w+\s+)?independent|impartial\w*|already\s+(?:been\s+)?involved|previously\s+(?:been\s+)?involved|same\s+(?:person|manager))|"
        r"\bpara(?:graph)?s?\s+(?:\d+\s*(?:,|and|&)\s*)*43\b", re.I)),
    ("DG2015-g-appeal-result", re.compile(
        r"\b(?:outcome|result|decision)\s+of\s+(?:the|his|her)\s+(?:grievance\s+)?appeal\b[^.]{0,80}?\b(?:writing|never|not)|\bpara(?:graph)?s?\s+(?:\d+\s*(?:,|and|&)\s*)*45\b", re.I)),
]
GRIEVANCE = re.compile(r"\bgrievances?\b", re.I)
DISCIPLINARY = re.compile(r"\bdisciplin\w+|\bdismiss\w+|\bwarning\b|\bmisconduct\b|\binvestigat\w+", re.I)


def post_facts_text(dp, split):
    """Conclusions/remedy text: everything after the facts span (or the whole judgment if it was not split)."""
    return dp[split[1]:] if split else dp


def topics_in(s):
    hits = []
    is_g = bool(GRIEVANCE.search(s))
    is_d = bool(DISCIPLINARY.search(s))
    if is_g:
        for rid, rx in G_TOPICS:
            if rx.search(s):
                hits.append(rid)
    if not is_g or is_d:
        for rid, rx in TOPICS:
            if rx.search(s):
                if is_g and not is_d and rid in ("DG2015-appeal-independent", "DG2015-appeal-result", "DG2015-hearing"):
                    continue
                hits.append(rid)
    # "the appeal was not impartial / heard by someone involved" is ¶27, not a missing appeal
    if "DG2015-appeal-independent" in hits and "DG2015-dismissal-appeal" in hits and not re.search(
            r"\bno\s+(?:right\s+(?:of|to)\s+)?appeal\b|\bnot\s+(?:offered|given|allowed)|\bdenied|\b(?:offer|provide|give)\w*\s+(?:an?\s+|any\s+)?(?:right\s+(?:of|to)\s+|opportunity\s+to\s+)?appeal", s, re.I):
        hits.remove("DG2015-dismissal-appeal")
    # a sentence about a companion postponement is that rule, not the general companion rule
    if "DG2015-companion-postpone" in hits and "DG2015-right-accompanied" in hits:
        hits.remove("DG2015-right-accompanied")
    return hits


def label_text(text):
    """Return list of (ruleId, verdict 'found'|'rejected', quote). Quote = the full normalised sentence."""
    flat = F.norm_ws(text)
    sents = [flat[a:b] for a, b in F.sentences(flat)]
    out = []
    for i, s in enumerate(sents):
        if len(s) < 25 or len(s) > 900 or NOT_TRIBUNAL.search(s):
            continue
        rids = topics_in(s)
        if not rids:
            continue
        window = " ".join(sents[max(0, i - 1): i + 1])
        if not ANCHOR.search(window):
            continue
        if REJECT.search(s):
            verdict = "rejected"
        elif FAIL.search(WITHOUT_DELAY.sub(" ", s)):
            verdict = "found"
        else:
            continue
        for rid in rids:
            out.append((rid, verdict, s))
    return out


def verify_quote(quote, haystack):
    return F.norm_ws(quote) in F.norm_ws(haystack)
