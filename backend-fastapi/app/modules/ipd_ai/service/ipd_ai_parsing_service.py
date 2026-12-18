"""Reading the model's answer: the zod schemas of ipd-ai.ts and the order-form vocabulary."""

import json
import math
import re

from app.modules.ipd_ai.entity import ipd_ai_prompts_entity as prompts

FREQUENCIES = ("STAT", "ONCE", "OD", "BD", "TDS", "QID", "HS", "Q4H", "Q6H", "Q8H", "Q12H", "PRN")
CATEGORIES = ("Assessment", "Medication", "Post-Op", "Alert", "Handover", "Progress")


class Unreadable(Exception):
    """The answer does not fit the schema."""


def extract_json(reply: str):
    """The JSON object in a model reply, tolerating a markdown fence."""
    trimmed = reply.strip()
    if not trimmed:
        return None
    fenced = re.search(r"```(?:json)?\s*([\s\S]*?)```", trimmed, re.IGNORECASE)
    candidate = (fenced[1].strip() if fenced else "") or trimmed
    first, last = candidate.find("{"), candidate.rfind("}")
    if first != -1 and last >= first:
        candidate = candidate[first:last + 1]

    def reject(_):
        raise ValueError

    try:
        return json.loads(candidate, parse_constant=reject)
    except ValueError:
        return None


def _object(value) -> dict:
    if not isinstance(value, dict):
        raise Unreadable
    return value


def _string(value, maximum: int, minimum: int = 0) -> str:
    if not isinstance(value, str):
        raise Unreadable
    value = value.strip()
    if not minimum <= len(value) <= maximum:
        raise Unreadable
    return value


def _text(found: dict, key: str, maximum: int) -> str:
    return "" if found.get(key) is None else _string(found[key], maximum)


def _enum(value, values: tuple) -> str:
    if not isinstance(value, str) or value not in values:
        raise Unreadable
    return value


def _number(value, low: float, high: float, whole: bool = False):
    if isinstance(value, bool) or not isinstance(value, (int, float)) or not math.isfinite(value):
        raise Unreadable
    if not low <= value <= high or (whole and float(value) != int(value)):
        raise Unreadable
    return int(value) if float(value).is_integer() else value


def _list(found: dict, key: str, maximum: int, item) -> list:
    if key not in found:
        return []
    values = found[key]
    if not isinstance(values, list) or len(values) > maximum:
        raise Unreadable
    return [item(_object(v)) for v in values]


def _medicine(found: dict) -> dict:
    amount, days = found.get("doseAmount"), found.get("durationDays")
    unclear = found.get("unclear")
    if unclear is not None and not isinstance(unclear, bool):
        raise Unreadable
    if amount is not None:
        amount = _number(amount, 0, 100000)
        if amount <= 0:
            raise Unreadable
    return {
        "spokenName": _string(found.get("spokenName"), 200, 1),
        "strength": _text(found, "strength", 60), "doseAmount": amount,
        "doseUnit": _text(found, "doseUnit", 30), "route": _text(found, "route", 30),
        "frequency": _text(found, "frequency", 60),
        "durationDays": None if days is None else _number(days, 1, 365, True),
        "prnIndication": _text(found, "prnIndication", 200),
        "instructions": _text(found, "instructions", 500), "unclear": unclear is True}


def _instruction(found: dict) -> dict:
    return {"orderType": _enum(found.get("orderType"), ("Diet", "Nursing", "Activity", "Consult")),
            "instruction": _string(found.get("instruction"), 1000, 3)}


def _investigation(found: dict) -> dict:
    return {"name": _string(found.get("name"), 200, 1), "note": _text(found, "note", 300)}


def _take_home(found: dict) -> dict:
    return {"name": _string(found.get("name"), 200, 1), "dose": _text(found, "dose", 60),
            "route": _text(found, "route", 40), "frequency": _text(found, "frequency", 60),
            "duration": _text(found, "duration", 60),
            "instructions": _text(found, "instructions", 300)}


def _orders(found: dict) -> dict:
    return {"medicines": _list(found, "medicines", 30, _medicine),
            "instructions": _list(found, "instructions", 20, _instruction),
            "investigations": _list(found, "investigations", 20, _investigation)}


def parse(use_case: str, value) -> dict:
    found = _object(value)
    if use_case == prompts.ROUND_NOTE:
        note = _object(found.get("note"))
        return {"note": {k: _text(note, k, 4000)
                         for k in ("subjective", "objective", "assessment", "plan")},
                **_orders(found)}
    if use_case == prompts.ORDERS:
        return _orders(found)
    if use_case == prompts.NURSING_NOTE:
        category, priority = found.get("category"), found.get("priority")
        return {"category": category if category in CATEGORIES else "Progress",
                "priority": priority if priority in ("Normal", "High") else "Normal",
                "note": _string(found.get("note"), 4000, 1)}
    if use_case == prompts.HANDOVER:
        return {"situation": _string(found.get("situation"), 3000, 1),
                **{k: _text(found, k, 3000)
                   for k in ("background", "assessment", "recommendation")}}
    condition = found.get("conditionAtDischarge")
    return {
        "finalDiagnosis": _text(found, "finalDiagnosis", 2000),
        "hospitalCourse": _text(found, "hospitalCourse", 8000),
        "proceduresDone": _text(found, "proceduresDone", 4000),
        "conditionAtDischarge": condition if condition in prompts.CONDITIONS else None,
        "medicines": _list(found, "medicines", 40, _take_home),
        "followUp": _text(found, "followUp", 2000),
        "instructions": _text(found, "instructions", 4000),
        "redFlags": _text(found, "redFlags", 2000)}


def _clean(value: str) -> str:
    return re.sub(r"\s+", " ", re.sub(r"[.,;:()]", " ", value.lower())).strip()


_FREQUENCY_WORDS = (
    ("STAT", r"stat|immediately|right away"),
    ("PRN", r"prn|sos|as needed|when required|if needed|if required"),
    ("ONCE", r"once only|single dose|one time|one dose|only once"),
    ("HS", r"hs|at night|bedtime|nightly|0-0-1"),
    ("QID", r"qid|qds|four times|4 times|1-1-1-1"),
    ("TDS", r"tds|tid|thrice|three times|3 times|1-1-1"),
    ("BD", r"bd|bid|twice|two times|2 times|1-0-1"),
    ("OD", r"od|qd|once|daily|every day|1-0-0|0-1-0"),
)


def frequency(spoken: str) -> str | None:
    s = _clean(spoken)
    if not s:
        return None
    direct = next((code for code in FREQUENCIES if code.lower() == s), None)
    if direct:
        return direct
    every = re.search(r"(?:every|q|each)\s*(\d{1,2})\s*(?:h|hr|hrs|hours?|hourly)?\b", s, re.ASCII)
    if every and f"Q{every[1]}H" in FREQUENCIES:
        return f"Q{every[1]}H"
    return next((code for code, words in _FREQUENCY_WORDS
                 if re.search(rf"\b({words})\b", s, re.ASCII)), None)


_ROUTES = (
    (r"oral|orally|po|per oral|by mouth|mouth", "Oral"),
    (r"iv|intravenous|intravenously|i\.v\.?", "IV"),
    (r"im|intramuscular|intramuscularly|i\.m\.?", "IM"),
    (r"sc|subcut|subcutaneous|subcutaneously|s\.c\.?", "SC"),
    (r"sl|sublingual|sublingually|under the tongue", "Sublingual"),
    (r"topical|topically|local|apply", "Topical"),
    (r"inhal|inhalation|inhaled|nebulised|nebulized|neb", "Inhalation"),
    (r"nasal|nasally|intranasal", "Nasal"),
    (r"eye|ophthalmic|ocular", "Eye"),
    (r"ear|otic", "Ear"),
    (r"rectal|pr|per rectal", "Rectal"),
    (r"ng|ryles|ryle's tube|per tube|tube|feeding tube|peg", "Per tube"),
)
_UNITS = (
    (r"mg|milligrams?|milligrammes?", "mg"),
    (r"g|gm|gms|grams?|grammes?", "g"),
    (r"mcg|µg|ug|micrograms?", "mcg"),
    (r"ml|millilit(?:re|er)s?|cc", "ml"),
    (r"iu|i\.u\.?|international units?", "IU"),
    (r"units?|u", "units"),
    (r"tabs?|tablets?", "tablet"),
    (r"caps?|capsules?", "capsule"),
    (r"drops?|gtt", "drop"),
    (r"puffs?", "puff"),
    (r"patch(?:es)?", "patch"),
    (r"sachets?", "sachet"),
)


def _word(spoken: str, table: tuple) -> str | None:
    s = _clean(spoken)
    if not s:
        return None
    return next((value for pattern, value in table if re.fullmatch(f"(?:{pattern})", s)), None)


def route(spoken: str) -> str | None:
    return _word(spoken, _ROUTES)


def dose_unit(spoken: str) -> str | None:
    return _word(spoken, _UNITS)
