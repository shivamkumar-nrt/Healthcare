"""prescription-fulfilment.rules, prescription-qty.rules and the parts of pharmacy.refill
they use: how much a line asks for and how much of it is still owed."""

import hashlib
import json
import math
import re

_A = re.ASCII
_AI = re.ASCII | re.IGNORECASE

# Refill authorisation


def _parse_refills(refills) -> int | None:
    value = str(refills or "").strip()
    if not value or re.search(r"\b(nil|none|no|0)\b", value, _AI):
        return 0
    found = re.search(r"(?:x\s*)?(\d+)\s*(?:times?|refills?)?", value, _AI)
    return int(found[1]) if found else None


def refill_authorisation(count, valid_until: str | None, refills) -> tuple[int | None, str | None]:
    """(count, valid until). The structured fields win over the free text."""
    until = (valid_until or "").strip() or None
    if count is not None:
        return max(0, int(count)), until
    if until:
        return _parse_refills(refills), until
    value = str(refills or "").strip()
    if not value or re.search(r"\b(nil|none|no|0)\b", value, _AI):
        return 0, None
    found = re.search(r"(\d{4}-\d{2}-\d{2})", value, _A)
    return _parse_refills(value), found[1] if found else None


# The medicine a line names

def _alphanumeric(value) -> str:
    return re.sub(r"[^a-z0-9]", "", str("" if value is None else value).lower())


def match_medicine(medication: str, dosage: str | None, medicines: list) -> dict | None:
    wanted = _alphanumeric(medication)
    if not wanted:
        return None
    with_dose = _alphanumeric(f"{medication} {dosage or ''}")

    def strengths(item):
        strength = "null" if item["strength"] is None else item["strength"]
        return (_alphanumeric(f"{item['name']} {strength}"),
                _alphanumeric(f"{item['genericName']} {strength}"))

    tests = (
        lambda m: wanted in (_alphanumeric(m["name"]), _alphanumeric(m["genericName"])),
        lambda m: with_dose in strengths(m),
        lambda m: any(wanted in full for full in strengths(m)),
    )
    for test in tests:
        for item in medicines:
            if test(item):
                return item
    return None


# Fulfilment

def line_quantity(quantity) -> int:
    """The first whole number written; a line that says nothing countable is one unit."""
    found = re.search(r"\d+", str(quantity or ""), _A)
    return max(1, int(found[0])) if found else 1


def line_fulfilment(prescribed: int, dispensed: int, returned: int, refill_count,
                    valid_until, refills, today: str, overage: int) -> dict:
    prescribed = max(1, int(prescribed))
    dispensed, returned = max(0, int(dispensed)), max(0, int(returned))
    net = max(0, dispensed - returned)
    count, until = refill_authorisation(refill_count, valid_until, refills)
    authorised = max(0, count or 0)
    capacity = prescribed + max(0, int(overage))
    started = 0 if net <= 0 else math.ceil(net / capacity)
    pending = (prescribed if started == 0
               else max(0, prescribed - (net - (started - 1) * capacity)))
    remaining = (0 if until and today > until
                 else max(0, 1 + authorised - max(1, started)))
    return {"prescribed": prescribed, "returned": returned, "net": net, "pending": pending,
            "authorised": authorised, "remaining": remaining, "validUntil": until}


def per_pack(value) -> int:
    return max(1, int(value or 1) or 1)


def pack_allowance(prescribed: int, units_per_pack: int) -> int:
    prescribed, size = max(1, int(prescribed)), per_pack(units_per_pack)
    return math.ceil(prescribed / size) * size - prescribed


def max_dispensable(pending: int, quantity_read: bool, units_per_pack: int) -> int | None:
    if not quantity_read:
        return None
    if pending <= 0:
        return 0
    size = per_pack(units_per_pack)
    return math.ceil(pending / size) * size


def status_of(lines: list) -> str:
    supplied = [line for line in lines if line["matchedMedicineId"]]
    if not supplied:
        return "Pending"
    if sum(line["pendingQty"] for line in supplied) <= 0:
        return "Dispensed"
    return ("Partially Dispensed" if sum(line["dispensedQty"] for line in supplied) > 0
            else "Pending")


# Reading a quantity from what the doctor wrote

_MAX_PER_DOSE = 4
_MAX_QTY = 1000
_WORDS = {"half": 0.5, "one": 1, "two": 2, "three": 3, "four": 4, "five": 5, "six": 6,
          "seven": 7, "eight": 8, "nine": 9, "ten": 10, "eleven": 11, "twelve": 12,
          "fifteen": 15, "twenty": 20, "thirty": 30}
_COUNT_UNIT = re.compile("(tab|tabs|tablet|tablets|cap|caps|capsule|capsules|pill|pills|sachet"
                         "|sachets|lozenge|lozenges|softgel|softgels|caplet|caplets|no|nos)")
_PACK_UNIT = re.compile("(strip|strips|pack|packs|packet|packets|bottle|bottles|tube|tubes|box"
                        "|boxes|piece|pieces|pc|pcs|jar|jars|vial|vials|unit|units)")
_SCALES = {
    **{unit: ("volume", scale) for unit, scale in (
        ("ml", 1), ("cc", 1), ("l", 1000), ("ltr", 1000), ("litre", 1000), ("liter", 1000),
        ("tsp", 5), ("teaspoon", 5), ("tbsp", 15), ("tablespoon", 15))},
    **{unit: ("mass", scale) for unit, scale in (
        ("mg", 0.001), ("mcg", 0.000001), ("g", 1), ("gm", 1), ("gms", 1), ("gram", 1),
        ("grams", 1), ("kg", 1000))},
}
_FREQUENCIES = tuple((re.compile(pattern, _AI), per_day) for pattern, per_day in (
    (r"\balternate\s*day|\beod\b|every\s*other\s*day", 0.5),
    (r"\bweekly\b|once\s*a\s*week", 1 / 7),
    (r"\b(q4h)\b", 6), (r"\b(q6h)\b", 4), (r"\b(q8h)\b", 3), (r"\b(q12h)\b", 2),
    (r"\b(qds|qid|four\s*times)\b", 4),
    (r"\b(tds|tid|thrice\s*(a\s*)?(daily|day)|three\s*times)\b", 3),
    (r"\b(bd|bid|twice\s*(a\s*)?(daily|day)|b\.?i\.?d)\b", 2),
    (r"\b(od|once\s*(a\s*)?day|daily|hs|nocte|mane)\b", 1)))
_AS_NEEDED = r"\b(sos|prn|as\s*(and\s*when\s*)?(needed|required)|when\s*required)\b"


def _number(token: str) -> float | None:
    word = _WORDS.get(token.lower())
    if word is not None:
        return word
    if token == "½":
        return 0.5
    fraction = re.fullmatch(r"(\d+)/(\d+)", token, _A)
    if fraction:
        bottom = int(fraction[2])
        return int(fraction[1]) / bottom if bottom else None
    return float(token) if re.fullmatch(r"\d+(\.\d+)?", token, _A) else None


def _amount(value) -> dict | None:
    """"1 tab", "one ml", "5 mg", "1/2", "2.5ml", "2": an amount and what it counts."""
    raw = str(value or "").strip().lower()
    found = re.fullmatch(
        "(\\d+(?:\\.\\d+)?(?:/\\d+)?|½|[a-z]+)\\s*([a-z.]*)\\b(.*)", raw, _A)
    if not found:
        return None
    amount = _number(found[1])
    # A second number is not instruction text ("1 tab 2 times"): left unread.
    if amount is None or amount <= 0 or re.search(r"\d", found[3], _A):
        return None
    unit = found[2].replace(".", "")
    result = {"amount": amount, "dimension": "none", "base": amount, "unit": unit}
    if not unit:
        return result
    if _COUNT_UNIT.fullmatch(unit):
        return {**result, "dimension": "count"}
    if _PACK_UNIT.fullmatch(unit):
        return {**result, "dimension": "pack"}
    if unit in _SCALES:
        dimension, scale = _SCALES[unit]
        return {**result, "dimension": dimension, "base": amount * scale}
    return None


def _duration_days(value) -> int | None:
    found = re.fullmatch(
        r"(?:for\s+|x\s*)?(\d+(?:\.\d+)?|[a-z]+)\s*"
        r"(days?|d|din|weeks?|wks?|w|months?|mths?|m|years?|yrs?)?\.?",
        str(value or "").strip().lower(), _A)
    if not found:
        return None
    count = _number(found[1])
    if count is None or count <= 0:
        return None
    unit = found[2] or "days"
    per_unit = (7 if re.fullmatch("weeks?|wks?|w", unit)
                else 30 if re.fullmatch("months?|mths?|m", unit)
                else 365 if re.fullmatch("years?|yrs?", unit) else 1)
    return math.floor(count * per_unit + 0.5)


def _pack_content(pack_size) -> dict | None:
    found = re.search(r"(\d+(?:\.\d+)?)\s*(ml|l|ltr|g|gm|gms|gram|grams|kg|mg)\b",
                      str(pack_size or "").lower(), _A)
    return _amount(f"{found[1]} {found[2]}") if found else None


def _strength(strength) -> dict | None:
    found = re.fullmatch(r"\s*(\d+(?:\.\d+)?)\s*(mg|mcg|g|gm)\s*",
                         str(strength or "").lower(), _A)
    return _amount(f"{found[1]} {found[2]}") if found else None


def _doses_per_day(frequency: str) -> float | None:
    """None when there is no fixed number of doses a day (as needed, or unreadable)."""
    value = frequency.strip()
    if not value or re.search(_AS_NEEDED, value, _AI):
        return None
    slot = r"(\d+(?:\.\d+)?(?:/\d+)?)"
    slots = re.search(rf"(?<![\d./]){slot}\s*-\s*{slot}\s*-\s*{slot}(?:\s*-\s*{slot})?",
                      value, _A)
    if slots:
        total = 0.0
        for text_ in (s for s in slots.groups() if s is not None):
            top, _, bottom = text_.partition("/")
            if not bottom:
                total += float(top)
            elif float(bottom):
                total += float(top) / float(bottom)
        if total > 0:
            return total
    for pattern, per_day in _FREQUENCIES:
        if pattern.search(value):
            return per_day
    times = re.search(r"(\d+(?:\.\d+)?)\s*(?:times|x)\s*(?:a\s*|per\s*)?day", value, _AI)
    return float(times[1]) if times and float(times[1]) > 0 else None


def is_count_unit(label) -> bool:
    return bool(_COUNT_UNIT.fullmatch(str(label or "").strip().lower()))


def _plural(word: str, qty: float) -> str:
    lower = word.strip().lower() or "unit"
    return lower if qty == 1 or lower.endswith("s") else f"{lower}s"


def _trim(value: float) -> str:
    rounded = math.floor(value * 1000 + 0.5) / 1000
    return str(int(rounded)) if rounded.is_integer() else repr(rounded)


def _sane(qty) -> bool:
    return 1 <= qty <= _MAX_QTY


def _read(qty: int, source: str, basis: str) -> dict | None:
    return {"qty": qty, "source": source, "basis": basis} if _sane(qty) else None


def _from_quantity_box(quantity: str, medicine: dict) -> dict | None:
    parsed = _amount(quantity)
    if not parsed:
        return None
    sales_unit = medicine["salesUnitLabel"] or "unit"
    size = per_pack(medicine["unitsPerPurchaseUnit"])
    purchase = str(medicine["purchaseUnitLabel"] or "").lower()
    pack = parsed["dimension"] == "pack"
    if pack and ((purchase and parsed["unit"].startswith(re.sub("s$", "", purchase)))
                 or re.fullmatch("strips?", parsed["unit"])):
        qty = math.ceil(parsed["amount"] * size)
        return _read(qty, "quantity", f"{_trim(parsed['amount'])} {parsed['unit']} × {size}"
                                      f" = {qty} {_plural(sales_unit, qty)}")
    if parsed["dimension"] in ("volume", "mass"):
        content = _pack_content(medicine["packSize"])
        if not content or content["dimension"] != parsed["dimension"]:
            return None
        qty = max(1, math.ceil(parsed["base"] / content["base"] - 1e-9))
        return _read(qty, "quantity", f"{quantity.strip()} in packs of {medicine['packSize']}"
                                      f" = {qty} {_plural(sales_unit, qty)}")
    qty = math.ceil(parsed["amount"])
    return _read(qty, "quantity", f"{qty} {_plural(sales_unit, qty)} as written")


def estimate_quantity(line: dict, medicine: dict) -> dict | None:
    """The quantity in sales units, or None where the wording could mean two things."""
    quantity = str(line["quantity"] or "").strip()
    if quantity:
        return _from_quantity_box(quantity, medicine)
    frequency = str(line["frequency"] or "").strip()
    per_day = _doses_per_day(frequency)
    days = _duration_days(line["duration"])
    if not per_day or not days:
        return None
    found = re.search(r"[\d./]+(?:\s*-\s*[\d./]+){2,3}", frequency, _A)
    whole_doses = not found or bool(re.fullmatch(r"[01](?:\s*-\s*[01]){2,3}", found[0], _A))
    dosage = str(line["dosage"] or "").strip()
    dose = _amount(dosage) if dosage else None
    if dosage and not dose:
        return None
    sales_unit = medicine["salesUnitLabel"] or "unit"
    day_text = f"{days} day{'' if days == 1 else 's'}"

    if is_count_unit(medicine["salesUnitLabel"]):
        per_dose, dose_text = 1, ""
        if dose:
            if dose["dimension"] in ("count", "none"):
                per_dose = dose["amount"]
            elif dose["dimension"] == "mass":
                strength = _strength(medicine["strength"])
                if not strength:
                    return None
                per_dose = dose["base"] / strength["base"]
                # Halves and quarters are dispensed; 0.37 of a tablet is a misreading.
                if abs(per_dose * 4 - math.floor(per_dose * 4 + 0.5)) > 1e-6:
                    return None
                dose_text = f" ({dosage} of {medicine['strength']})"
            else:
                return None
            if per_dose > _MAX_PER_DOSE or (per_dose != 1 and not whole_doses):
                return None
        qty = math.ceil(per_dose * per_day * days - 1e-9)
        return _read(qty, "calculated",
                     f"{_trim(per_dose)} {_plural(sales_unit, per_dose)}{dose_text} × "
                     f"{_trim(per_day)} a day × {day_text} = {qty} {_plural(sales_unit, qty)}")

    # A tube, bottle or jar: the course in ml or g, then whole packs of it.
    content = _pack_content(medicine["packSize"])
    measured = dose
    if dose and content and dose["dimension"] == "none":
        measured = {**dose, "dimension": content["dimension"], "unit": content["unit"],
                    "base": dose["amount"] * (content["base"] / content["amount"])}
    if (not measured or not content or measured["dimension"] != content["dimension"]
            or not whole_doses):
        return None
    total = measured["base"] * per_day * days
    qty = max(1, math.ceil(total / content["base"] - 1e-9))
    unit = "ml" if measured["dimension"] == "volume" else "g"
    shown = f"{dosage} {measured['unit']}" if dose["dimension"] == "none" else dosage
    return _read(qty, "calculated",
                 f"{shown} × {_trim(per_day)} a day × {day_text} = {_trim(total)} {unit};"
                 f" packs of {medicine['packSize']} = {qty} {_plural(sales_unit, qty)}")


def input_hash(line: dict, medicine: dict) -> str:
    """Changes whenever anything the quantity was read from changes."""
    values = [line[k] if line[k] is not None else ""
              for k in ("quantity", "dosage", "frequency", "duration")]
    values.append(medicine["id"])
    values += [medicine["salesUnitLabel"] or "", medicine["purchaseUnitLabel"] or "",
               int(medicine["unitsPerPurchaseUnit"] or 1) or 1, medicine["packSize"] or "",
               medicine["strength"] or ""]
    encoded = json.dumps(values, ensure_ascii=False, separators=(",", ":"))
    return hashlib.sha1(encoded.encode()).hexdigest()
