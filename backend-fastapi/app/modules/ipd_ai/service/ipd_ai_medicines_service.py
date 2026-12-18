"""Matching a spoken medicine to the pharmacy master, and the safety check on the match.

The safety rules are those of evaluateOrderSafety (ipd-orders.ts), findAllergyFlags
(prescription-fulfilment.rules.ts) and findInteractions (pharmacy.drug-interactions.ts).
"""

import math
import re

from app.core import ipd_second as db
from app.modules.ipd_ai.repository import ipd_ai_repository as repo

FORM_WORDS = {"tab", "tabs", "tablet", "tablets", "cap", "caps", "capsule", "capsules", "inj",
              "injection", "syp", "syrup", "susp", "suspension", "drops", "oint", "ointment",
              "cream", "gel", "iv", "infusion"}
HIGH_ALERT_WORDS = (
    "insulin", "heparin", "enoxaparin", "warfarin", "digoxin", "morphine", "fentanyl",
    "pethidine", "midazolam", "methotrexate", "vincristine", "oxytocin", "adrenaline",
    "epinephrine", "noradrenaline", "norepinephrine", "dopamine", "dobutamine", "amiodarone",
    "magnesium", "potassium", "colchicine", "tramadol")
ALLERGY_CLASSES = (
    (("penicillin", "penicillins", "betalactam"),
     ("penicillin", "amoxicillin", "ampicillin", "cloxacillin", "dicloxacillin", "flucloxacillin",
      "piperacillin", "benzathine")),
    (("cephalosporin", "cephalosporins"), ("cef", "ceph")),
    (("sulfa", "sulpha", "sulfonamide", "sulphonamide"),
     ("sulfamethoxazole", "sulfadiazine", "sulfasalazine", "dapsone")),
    (("nsaid", "nsaids"),
     ("aspirin", "ibuprofen", "diclofenac", "aceclofenac", "naproxen", "mefenamic", "ketorolac",
      "piroxicam", "indomethacin")),
    (("fluoroquinolone", "fluoroquinolones", "quinolone"),
     ("ciprofloxacin", "levofloxacin", "ofloxacin", "moxifloxacin", "norfloxacin")),
    (("macrolide", "macrolides"), ("azithromycin", "clarithromycin", "erythromycin")),
    (("tetracycline", "tetracyclines"), ("tetracycline", "doxycycline", "minocycline")),
)
ALLERGY_NOISE = {"allergy", "allergic", "to", "drug", "drugs", "reaction", "group", "class",
                 "antibiotic", "antibiotics", "and", "or", "the", "of"}
NO_ALLERGY = re.compile(r"(nil|none|no|na|n/a|nkda|nka|no known( drug)? allerg(y|ies)|not known)",
                        re.IGNORECASE)
_SEVERITY = {"Major": 0, "Moderate": 1, "Minor": 2}


def _clean(value: str) -> str:
    return re.sub(r"\s+", " ", re.sub(r"[.,;:()]", " ", value.lower())).strip()


def _core(name: str) -> str:
    """The drug name with dosage-form words and strengths taken out."""
    stripped = re.sub(r"\b\d+(?:\.\d+)?\s*(?:mg|g|mcg|ml|iu|%|units?)\b", " ", _clean(name),
                      flags=re.ASCII)
    return " ".join(w for w in stripped.split(" ") if w and w not in FORM_WORDS
                    and not re.fullmatch(r"\d+(\.\d+)?", w)).strip()


def search_terms(spoken: str) -> list[str]:
    words = [w for w in _core(spoken).split(" ") if len(w) >= 2]
    terms = [" ".join(words), words[0] if words else ""]
    return list(dict.fromkeys(t for t in terms if len(t) >= 2))


def _strength(value: str) -> str | None:
    found = re.search(r"(\d+(?:\.\d+)?)\s*(mg|g|mcg|ml|iu|%|units?)", _clean(value))
    if not found:
        return None
    unit = re.sub(r"^units?$", "units", found[2])
    return f"{db.num(float(found[1]))}{unit}"


def _similarity(a: str, b: str) -> float:
    """Dice coefficient on character pairs."""
    if not a or not b:
        return 0
    if a == b:
        return 1
    left = [f" {a} "[i:i + 2] for i in range(len(a) + 1)]
    right = [f" {b} "[i:i + 2] for i in range(len(b) + 1)]
    pool: dict = {}
    for gram in right:
        pool[gram] = pool.get(gram, 0) + 1
    shared = 0
    for gram in left:
        if pool.get(gram, 0) > 0:
            shared += 1
            pool[gram] -= 1
    return 2 * shared / (len(left) + len(right))


def _rounded(value: float):
    return db.num(math.floor(value * 100 + 0.5) / 100)


def match(name: str, strength: str, candidates: list[dict]) -> dict:
    spoken = _core(name)
    wanted = _strength(strength) or _strength(name)
    scored = []
    for candidate in candidates:
        score = max(_similarity(spoken, _core(candidate["name"])),
                    _similarity(spoken, _core(candidate["genericName"] or "")))
        held = _strength(candidate["strength"]) or _strength(candidate["name"])
        if wanted and held:
            score += 0.1 if wanted == held else -0.25
        scored.append((max(0, min(1.1, score)), candidate))
    scored.sort(key=lambda entry: -entry[0])
    if not scored or scored[0][0] < 0.55:
        return {"status": "unmatched", "medicineId": None,
                "confidence": _rounded(scored[0][0]) if scored else 0, "candidates": []}
    top = scored[0]
    clear = len(scored) == 1 or top[0] - scored[1][0] >= 0.1
    confidence = _rounded(min(1, top[0]))
    if top[0] >= 0.9 and clear:
        return {"status": "matched", "medicineId": top[1]["id"], "confidence": confidence,
                "candidates": [top[1]]}
    return {"status": "ambiguous", "medicineId": None, "confidence": confidence,
            "candidates": [c for _, c in scored[:3]]}


def search(conn, tenant: str, term: str) -> list[dict]:
    """IpdOrdersService.searchMedicines, without the fields a candidate drops."""
    term = term.strip()
    if len(term) < 2:
        return []
    like = "%" + re.sub(r"[\\%_]", lambda m: "\\" + m[0], term) + "%"
    found = repo.search_medicines(conn, tenant, like)
    return [{"id": str(r["id"]), "name": r["name"], "genericName": r["genericName"],
             "strength": r["strength"] or "", "dosageForm": r["dosageForm"]} for r in found]


def is_high_alert(medicine: dict) -> bool:
    if medicine["isNarcotic"] or medicine["isHighRisk"]:
        return True
    if (medicine["schedule"] or "").upper() in ("H1", "X", "NDPS"):
        return True
    words = re.split(r"[^a-z]+",
                     f"{medicine['name'] or ''} {medicine['genericName'] or ''}".lower())
    return any(word in words for word in HIGH_ALERT_WORDS)


def allergy_flags(allergies: list[str], medicine: dict) -> list[dict]:
    hay = " ".join(medicine[k] for k in ("name", "genericName", "composition", "therapeuticClass")
                   if medicine[k]).lower()
    if not hay.strip():
        return []
    words = [w for w in re.split(r"[^a-z0-9]+", hay) if w]
    seen, flags = set(), []
    for raw in allergies:
        allergy = str(raw or "").strip()
        if not allergy or NO_ALLERGY.fullmatch(allergy) or allergy.lower() in seen:
            continue
        seen.add(allergy.lower())
        tokens = [t for t in re.split(r"[^a-z0-9]+", allergy.lower())
                  if len(t) >= 4 and t not in ALLERGY_NOISE]
        if not tokens:
            continue
        if any(word.startswith(token) for token in tokens for word in words):
            flags.append({"allergy": allergy, "reason": "name"})
        elif any(any(t in terms for t in tokens)
                 and any(word.startswith(m) for m in members for word in words)
                 for terms, members in ALLERGY_CLASSES):
            flags.append({"allergy": allergy, "reason": "class"})
    return flags


def _ingredient(value) -> str:
    text = re.sub(r"\(.*?\)", " ", str(value or "").lower())
    text = re.sub(r"\d+(\.\d+)?\s*(mg|mcg|µg|g|ml|iu|%|w/w|w/v)\b", " ", text, flags=re.ASCII)
    return re.sub(r"\s+", " ", re.sub(r"[^a-z\s-]", " ", text)).strip()


def _ingredients(item: dict) -> list[str]:
    parts = []
    for source in (item["genericName"], item["composition"]):
        for part in re.split(r"\+|,|/|&|;|\band\b|\bwith\b", str(source or ""),
                             flags=re.IGNORECASE | re.ASCII):
            cleaned = _ingredient(part)
            if len(cleaned) >= 3:
                parts.append(cleaned)
    return list(dict.fromkeys(parts))


def _mentions(ingredient: str, term: str) -> bool:
    wanted = _ingredient(term)
    return bool(wanted) and bool(re.search(rf"(^|\s){re.escape(wanted)}(\s|$)", ingredient))


def interactions(items: list[dict], rules: list[dict]) -> list[dict]:
    """Every pair the clinic's interaction master names, most severe first."""
    unique = [(item, _ingredients(item))
              for item in {i["medicineId"]: i for i in items}.values()]
    found, seen = [], set()
    for i, left in enumerate(unique):
        for right in unique[i + 1:]:
            for rule in rules:
                for first, second in ((left, right), (right, left)):
                    a = any(_mentions(x, rule["ingredientA"]) for x in first[1])
                    b = any(_mentions(x, rule["ingredientB"]) for x in second[1])
                    if a and b:
                        key = (rule["id"], *sorted((left[0]["medicineId"],
                                                    right[0]["medicineId"])))
                        if key not in seen:
                            seen.add(key)
                            found.append({"rule": rule, "first": first[0], "second": second[0]})
                        break
    return sorted(found, key=lambda f: _SEVERITY[f["rule"]["severity"]])


def safety(conn, tenant: str, admission: dict, medicine_id: str) -> dict:
    """IpdOrdersService.checkSafety for an admission already scoped to the caller."""
    medicine = repo.find_medicine(conn, tenant, medicine_id)
    patient = repo.find_patient_allergies(conn, admission["patientId"])
    allergies = [a for a in ((patient or {}).get("allergies") or []) if a]
    active = repo.find_active_medications(conn, tenant, admission["id"])
    rules = repo.find_interaction_rules(conn, tenant)
    own = str(medicine["id"])
    pairs = []
    if rules:
        items = [{"medicineId": own, "name": medicine["name"],
                  "genericName": medicine["genericName"], "composition": medicine["composition"]}]
        items += [{"medicineId": str(a["medicineId"]), "name": a["medicineName"],
                   "genericName": a["genericName"], "composition": a["composition"]}
                  for a in active if str(a["medicineId"]) != own]
        pairs = [f for f in interactions(items, rules)
                 if own in (f["first"]["medicineId"], f["second"]["medicineId"])]
    generic = (medicine["genericName"] or "").strip().lower()
    duplicates = [
        {"orderId": str(a["orderId"]), "medicineName": a["medicineName"]} for a in active
        if str(a["medicineId"]) == own or (medicine["genericName"] and a["genericName"]
                                           and a["genericName"].strip().lower() == generic)]
    flags = allergy_flags(allergies, medicine) if allergies else []
    return {
        "patientAllergies": allergies, "allergies": flags,
        "interactions": [{"severity": f["rule"]["severity"], "effect": f["rule"]["effect"],
                          "advice": f["rule"]["advice"], "withMedicine": f["first"]["name"]}
                         for f in pairs],
        "duplicates": duplicates, "isHighAlert": is_high_alert(medicine),
        "requiresOverride": bool(flags or duplicates
                                 or any(f["rule"]["severity"] == "Major" for f in pairs))}
