"""ipd-orders.ts with the allergy and interaction rules it takes from pharmacy and dispensing."""

import math
import re
from datetime import UTC, datetime, timedelta
from zoneinfo import ZoneInfo

from app.modules.ipd_orders.entity.ipd_orders_entity import FREQUENCIES, FREQUENCY_LABELS, TRANSITIONS  # noqa: F401

_FIXED_TIMES = {
    "OD": ("09:00",), "BD": ("09:00", "21:00"), "TDS": ("08:00", "14:00", "20:00"),
    "QID": ("06:00", "12:00", "18:00", "22:00"), "HS": ("22:00",),
}
_INTERVAL_HOURS = {"Q4H": 4, "Q6H": 6, "Q8H": 8, "Q12H": 12}
_MAX_DOSES = 400
HORIZON = timedelta(hours=72)

_HIGH_ALERT = frozenset((
    "insulin", "heparin", "enoxaparin", "warfarin", "digoxin", "morphine", "fentanyl",
    "pethidine", "midazolam", "methotrexate", "vincristine", "oxytocin", "adrenaline",
    "epinephrine", "noradrenaline", "norepinephrine", "dopamine", "dobutamine", "amiodarone",
    "magnesium", "potassium", "colchicine", "tramadol"))


# -- the dose chart. Every instant here is an aware UTC datetime --

def _wall(day, clock: str, zone: ZoneInfo) -> datetime:
    """zonedTimeToInstant, with the same two passes over the zone's offset."""
    hour, minute = map(int, clock.split(":"))
    wall = datetime(day.year, day.month, day.day, hour, minute, tzinfo=UTC)
    instant = wall - wall.astimezone(zone).utcoffset()
    return wall - instant.astimezone(zone).utcoffset()


def dose_times(frequency: str, start: datetime, since: datetime, until: datetime,
               zone: ZoneInfo) -> list[datetime]:
    since = since if since > start else start
    if frequency == "PRN":
        return []
    if frequency in ("STAT", "ONCE"):
        return [start] if start < until else []
    times: list[datetime] = []
    if frequency in _INTERVAL_HOURS:
        step = timedelta(hours=_INTERVAL_HOURS[frequency])
        at = start + math.ceil((since - start) / step) * step
        while at < until and len(times) < _MAX_DOSES:
            times.append(at)
            at += step
        return times
    first = (since - timedelta(days=1)).astimezone(zone).date()
    for offset in range(400):
        day = first + timedelta(days=offset)
        if _wall(day, "00:00", zone) >= until:
            break
        for clock in _FIXED_TIMES.get(frequency, ()):
            instant = _wall(day, clock, zone)
            if since <= instant < until:
                times.append(instant)
            if len(times) >= _MAX_DOSES:
                return times
    return times


def course_end(start: datetime, days: int | None, stop: datetime | None) -> datetime | None:
    by_duration = start + timedelta(days=days) if days else None
    if by_duration and stop:
        return min(by_duration, stop)
    return by_duration or stop


def generation_limit(now: datetime, end: datetime | None) -> datetime:
    horizon = now + HORIZON
    return end if end and end < horizon else horizon


# -- safety --

def is_high_alert(medicine: dict) -> bool:
    if medicine.get("isNarcotic") or medicine.get("isHighRisk"):
        return True
    if (medicine.get("schedule") or "").upper() in ("H1", "X", "NDPS"):
        return True
    words = re.split(r"[^a-z]+",
                     f"{medicine.get('name') or ''} {medicine.get('genericName') or ''}".lower())
    return any(word in _HIGH_ALERT for word in words)


def _normalize(value) -> str:
    text = str(value or "").lower()
    text = re.sub(r"\(.*?\)", " ", text)
    text = re.sub(r"\d+(\.\d+)?\s*(mg|mcg|µg|g|ml|iu|%|w/w|w/v)\b", " ", text, flags=re.ASCII)
    text = re.sub(r"[^a-z\s-]", " ", text)
    return re.sub(r"\s+", " ", text).strip()


def _ingredients(item: dict) -> list[str]:
    parts = []
    for source in (item["genericName"], item["composition"]):
        for part in re.split(r"\+|,|/|&|;|\band\b|\bwith\b", str(source or ""),
                             flags=re.IGNORECASE | re.ASCII):
            part = _normalize(part)
            if len(part) >= 3:
                parts.append(part)
    return list(dict.fromkeys(parts))


def _mentions(ingredient: str, term: str) -> bool:
    wanted = _normalize(term)
    return bool(wanted) and bool(re.search(rf"(^|\s){re.escape(wanted)}(\s|$)", ingredient))


def _interactions(items: list[dict], rules: list[dict]) -> list[dict]:
    unique = [(item, _ingredients(item))
              for item in {item["medicineId"]: item for item in items}.values()]
    found, seen = [], set()
    for i, left in enumerate(unique):
        for right in unique[i + 1:]:
            for rule in rules:
                hit = None
                for first, second in ((left, right), (right, left)):
                    if (any(_mentions(x, rule["ingredientA"]) for x in first[1])
                            and any(_mentions(x, rule["ingredientB"]) for x in second[1])):
                        hit = first[0], second[0]
                        break
                if not hit:
                    continue
                key = (rule["id"], *sorted((left[0]["medicineId"], right[0]["medicineId"])))
                if key in seen:
                    continue
                seen.add(key)
                found.append({"severity": rule["severity"], "effect": rule["effect"],
                              "advice": rule["advice"], "first": hit[0], "second": hit[1]})
    rank = {"Major": 0, "Moderate": 1, "Minor": 2}
    return sorted(found, key=lambda f: rank.get(f["severity"], 3))


_CLASSES = (
    (("penicillin", "penicillins", "betalactam"),
     ("penicillin", "amoxicillin", "ampicillin", "cloxacillin", "dicloxacillin",
      "flucloxacillin", "piperacillin", "benzathine")),
    (("cephalosporin", "cephalosporins"), ("cef", "ceph")),
    (("sulfa", "sulpha", "sulfonamide", "sulphonamide"),
     ("sulfamethoxazole", "sulfadiazine", "sulfasalazine", "dapsone")),
    (("nsaid", "nsaids"),
     ("aspirin", "ibuprofen", "diclofenac", "aceclofenac", "naproxen", "mefenamic",
      "ketorolac", "piroxicam", "indomethacin")),
    (("fluoroquinolone", "fluoroquinolones", "quinolone"),
     ("ciprofloxacin", "levofloxacin", "ofloxacin", "moxifloxacin", "norfloxacin")),
    (("macrolide", "macrolides"), ("azithromycin", "clarithromycin", "erythromycin")),
    (("tetracycline", "tetracyclines"), ("tetracycline", "doxycycline", "minocycline")),
)
_NOISE = frozenset(("allergy", "allergic", "to", "drug", "drugs", "reaction", "group", "class",
                    "antibiotic", "antibiotics", "and", "or", "the", "of"))
_NONE_KNOWN = re.compile(
    r"(nil|none|no|na|n/a|nkda|nka|no known( drug)? allerg(y|ies)|not known)\Z", re.IGNORECASE)


def _allergy_flags(allergies: list, medicine: dict) -> list[dict]:
    haystack = " ".join(str(medicine[k]) for k in (
        "name", "genericName", "composition", "therapeuticClass") if medicine.get(k)).lower()
    if not haystack.strip():
        return []
    words = [w for w in re.split(r"[^a-z0-9]+", haystack) if w]
    flags, seen = [], set()
    for raw in allergies:
        allergy = str(raw or "").strip()
        if not allergy or _NONE_KNOWN.match(allergy) or allergy.lower() in seen:
            continue
        seen.add(allergy.lower())
        tokens = [t for t in re.split(r"[^a-z0-9]+", allergy.lower())
                  if len(t) >= 4 and t not in _NOISE]
        if not tokens:
            continue
        if any(word.startswith(token) for token in tokens for word in words):
            flags.append({"allergy": allergy, "reason": "name"})
        elif any(any(t in terms for t in tokens)
                 and any(word.startswith(m) for m in members for word in words)
                 for terms, members in _CLASSES):
            flags.append({"allergy": allergy, "reason": "class"})
    return flags


def evaluate(medicine: dict, allergies: list, active: list[dict], rules: list[dict]) -> dict:
    """evaluateOrderSafety."""
    mine = {"medicineId": medicine["id"], "name": medicine["name"],
            "genericName": medicine["genericName"], "composition": medicine["composition"]}
    others = [{"medicineId": o["medicineId"], "name": o["medicineName"],
               "genericName": o["genericName"], "composition": o["composition"]}
              for o in active if o["medicineId"] != medicine["id"]]
    interactions = [
        f for f in (_interactions([mine, *others], rules) if rules else [])
        if medicine["id"] in (f["first"]["medicineId"], f["second"]["medicineId"])]
    generic = (medicine["genericName"] or "").strip().lower()
    duplicates = [
        {"orderId": o["orderId"], "medicineName": o["medicineName"]} for o in active
        if o["medicineId"] == medicine["id"]
        or (medicine["genericName"] and o["genericName"]
            and o["genericName"].strip().lower() == generic)]
    flags = _allergy_flags(allergies, medicine) if allergies else []
    return {
        "allergies": flags, "interactions": interactions, "duplicates": duplicates,
        "isHighAlert": is_high_alert(medicine),
        "requiresOverride": bool(flags or duplicates)
        or any(f["severity"] == "Major" for f in interactions),
    }
