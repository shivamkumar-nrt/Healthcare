"""The paper intake form: the prompt, and the model's answer cleaned for the form.

Port of patient-intake-extraction.normalize.ts.
"""

import json
import re
from datetime import UTC, date, datetime

GENDERS = ("Male", "Female", "Other")
REFERRAL_SOURCES = ("Google", "Instagram", "Friend / family", "Existing patient", "Walk-in")
CONCERN_AREAS = ("Skin", "Hair", "Nails", "Acne", "Pigmentation / melasma",
                 "Anti-ageing / aesthetic", "Laser / hair removal", "Allergy / rash", "Other")
CONDITIONS = ("Diabetes", "Thyroid disorder", "Hypertension", "PCOS / PCOD", "Asthma / allergy",
              "Heart condition", "Kidney / liver disease", "Autoimmune disorder")
PREGNANCY = ("Pregnant", "Breastfeeding", "Planning pregnancy", "Not applicable")
GUARDIANS = ("Mother", "Father", "Spouse", "Sibling", "Guardian", "Other")
BLOOD_GROUPS = ("A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-")
EMERGENCY = ("Spouse", "Father", "Mother", "Son", "Daughter", "Sibling", "Friend", "Other")
SYNONYMS = {"husband": "Spouse", "wife": "Spouse", "brother": "Sibling", "sister": "Sibling",
            "mom": "Mother", "mum": "Mother", "dad": "Father"}
TEXT_FIELDS = ("name", "age", "address", "city", "state", "occupation", "emergencyContact",
               "concernDetail", "concernDuration", "concernAreaAffected", "allergies",
               "currentMedications", "pastTreatments", "guardianName")
FIELD_KEYS = (*TEXT_FIELDS, "dateOfBirth", "gender", "phone", "alternatePhone", "email",
              "pincode", "bloodGroup", "emergencyPhone", "emergencyRelationship",
              "referralSource", "concernAreas", "medicalHistory", "pregnancyStatus",
              "photoConsentRecord", "photoConsentEducation", "photoConsentMarketing",
              "aiAssistConsent", "aiRecordingConsent", "guardianRelationship",
              "noKnownConditions", "noKnownAllergies", "aiDeclined", "declarationSigned")
_NO_GUARDIAN = re.compile(r"not applicable|^n/?a\Z|\badult\b|^none\Z|^nil\Z|^-+\Z",
                          re.IGNORECASE | re.ASCII)


def _list(values) -> str:
    return ", ".join(f'"{value}"' for value in values)


def build_prompt() -> str:
    return "\n".join([
        "You are reading a scanned, filled-in paper Patient Intake Form from a dermatology clinic. The answers are usually handwritten in capital letters; the questions and tick boxes are printed.",
        'Extract the answers exactly as written. Never guess or invent a value: if a field is blank, crossed out or unreadable, return "" (or false / [] for boxes) and add its key to "uncertainFields" when something was written but you could not read it confidently.',
        "A tick box counts only when it is clearly ticked, crossed or filled. The printed empty boxes are NOT answers.",
        'Ignore the shaded "Registration no." and "Date" boxes at the top (filled by the clinic) and the "Completed with the patient by" staff section. Do not transcribe any signature; only report whether the declaration is signed (declarationSigned).',
        "",
        "Fields:",
        '- name: Section 1 "Full name".',
        '- dateOfBirth: "Date of birth (DD/MM/YYYY)" converted to YYYY-MM-DD. Day comes first on this form.',
        '- age: the "Age" box, digits only.',
        f"- gender: one of {_list(GENDERS)}, from the ticked box.",
        '- phone: "Mobile no.", digits only. alternatePhone: "Alternate no.", digits only.',
        '- email, address ("Residential address", all lines joined with ", "), city, state, pincode, occupation.',
        f'- bloodGroup: "Blood group", the ticked box, one of {_list(BLOOD_GROUPS)}; "" when "Don\'t know" is ticked or nothing is.',
        f'- emergencyContact: the "Emergency contact" "Name". emergencyPhone: its "Mobile no.", digits only. emergencyRelationship: its "Relationship", one of {_list(EMERGENCY)} (write the word as given if it is none of these).',
        f'- referralSource: "How did you hear about us?", one of {_list(REFERRAL_SOURCES)}.',
        f'- concernAreas: Section 2 "Main area of concern", every ticked box, from {_list(CONCERN_AREAS)}.',
        '- concernDetail: "Please describe your concern". concernDuration: "Since when? (duration)". concernAreaAffected: "Area(s) affected".',
        f'- medicalHistory: Section 3 ticked conditions, from {_list(CONDITIONS)}. "None of these" means []. noKnownConditions: true only when "None of these" is ticked.',
        '- allergies: "Known allergies" — "" when "No" is ticked, otherwise the text written after "Yes →". noKnownAllergies: true only when "No" is ticked.',
        '- currentMedications: "Current medicines / supplements". pastTreatments: "Past skin / hair treatments or procedures".',
        f'- pregnancyStatus: "For women", one of {_list(PREGNANCY)}, or "".',
        "- photoConsentRecord / photoConsentEducation / photoConsentMarketing: Section 4, the three consent boxes in order (stored record / anonymised education / website & social media).",
        '- aiAssistConsent: Section 5 "I consent to an AI-based assistant…". aiRecordingConsent: "I also consent to my consultation being audio-recorded…". aiDeclined: true when "I do not wish AI to be used" is ticked — then aiAssistConsent and aiRecordingConsent are both false.',
        '- declarationSigned: true when the "Declaration & data privacy" section has the patient / guardian name and a signature.',
        f'- guardianName and guardianRelationship: Section 1 "If the patient is a minor" — "Guardian name" and "Relationship of guardian" (one of {_list(GUARDIANS)}). On an older form without that box, only when page 2\'s "If the patient is a minor, relationship of guardian" is filled — then guardianName is the "Patient / guardian name". Otherwise both "".',
        "",
        "Return ONLY JSON (no prose, no markdown) in exactly this shape:",
        '{"name":"","dateOfBirth":"","age":"","gender":"","bloodGroup":"","phone":"","alternatePhone":"","email":"","address":"","city":"","state":"","pincode":"","occupation":"","emergencyContact":"","emergencyPhone":"","emergencyRelationship":"","referralSource":"","concernAreas":[],"concernDetail":"","concernDuration":"","concernAreaAffected":"","medicalHistory":[],"allergies":"","currentMedications":"","pastTreatments":"","pregnancyStatus":"","photoConsentRecord":false,"photoConsentEducation":false,"photoConsentMarketing":false,"aiAssistConsent":false,"aiRecordingConsent":false,"guardianName":"","guardianRelationship":"","noKnownConditions":false,"noKnownAllergies":false,"aiDeclined":false,"declarationSigned":false,"uncertainFields":[]}',
    ])


def _key(value: str) -> str:
    return re.sub(r"[^a-z0-9]", "", value.lower())


def _match(value, options) -> str | None:
    if not isinstance(value, str) or not _key(value):
        return None
    return next((option for option in options if _key(option) == _key(value)), None)


def _matches(value, options) -> list[str]:
    if not isinstance(value, list):
        return []
    matched = {_match(entry, options) for entry in value}
    return [option for option in options if option in matched]


def _clean(value) -> str:
    if isinstance(value, bool) or not isinstance(value, (str, int, float)):
        return ""
    if isinstance(value, float) and value.is_integer():
        value = int(value)
    return re.sub(r"\s+", " ", str(value)).strip()[:500]


def _title(value: str) -> str:
    """The form asks for capitals; the record should not shout."""
    if not value or value != value.upper() or not re.search("[A-Z]", value):
        return value
    return re.sub(r"(^|[\s,./-])([a-z])", lambda m: m[1] + m[2].upper(), value.lower())


def _blood(value) -> str | None:
    written = _clean(value).upper()
    if not written or re.search(r"DON'?T KNOW|NOT KNOWN|UNKNOWN|^N/?A$", written):
        return ""
    compact = re.sub("[−–—]", "-", written)
    for pattern, sign in ((r"-\s*VE\b", "-"), (r"\+\s*VE\b", "+"),
                          (r"\bNEGATIVE\b|\bNEG\b", "-"), (r"\bPOSITIVE\b|\bPOS\b", "+"),
                          (r"\s+", "")):
        compact = re.sub(pattern, sign, compact)
    match = re.fullmatch(r"(AB|A|B|O)([+-])", compact)
    return match[1] + match[2] if match else None


def _relationship(written: str, options) -> str:
    matched = _match(written, options)
    if matched:
        return matched
    synonym = SYNONYMS.get(_key(written))
    return synonym if synonym in options else "Other"


def _phone(value) -> str | None:
    digits = re.sub(r"[^0-9]", "", _clean(value))
    if not digits:
        return ""
    if len(digits) == 12 and digits.startswith("91"):
        digits = digits[2:]
    elif len(digits) == 11 and digits.startswith("0"):
        digits = digits[1:]
    return digits if re.fullmatch(r"[6-9][0-9]{9}", digits) else None


def _date(value, today: str) -> str | None:
    written = _clean(value)
    if not written:
        return ""
    iso = re.fullmatch(r"([0-9]{4})-([0-9]{1,2})-([0-9]{1,2})", written)
    local = re.fullmatch(r"([0-9]{1,2})[/.-]([0-9]{1,2})[/.-]([0-9]{4})", written)
    if iso:
        year, month, day = (int(part) for part in iso.groups())
    elif local:
        day, month, year = (int(part) for part in local.groups())
    else:
        return None
    try:
        result = date(year, month, day).isoformat()
    except ValueError:
        return None
    return result if year >= 1900 and result <= today else None


def normalize(parsed, today: str | None = None) -> dict:
    """A value that fails its check is blanked and named in `uncertainFields`."""
    raw = parsed if isinstance(parsed, dict) else {}
    listed = raw.get("uncertainFields")
    uncertain = {k for k in listed if isinstance(k, str)} if isinstance(listed, list) else set()
    words = {key: _clean(raw.get(key)) for key in TEXT_FIELDS}

    def checked(key: str, value: str | None) -> str:
        if value is None:
            if _clean(raw.get(key)):
                uncertain.add(key)
            return ""
        return value

    def option(key: str, options) -> str:
        return checked(key, _match(raw.get(key), options) if _clean(raw.get(key)) else "")

    today = today or datetime.now(UTC).date().isoformat()
    phone = checked("phone", _phone(raw.get("phone")))
    alternate = checked("alternatePhone", _phone(raw.get("alternatePhone")))
    date_of_birth = checked("dateOfBirth", _date(raw.get("dateOfBirth"), today))
    email = re.sub(r"\s", "", _clean(raw.get("email")).lower())
    email = checked("email", email if not email or re.fullmatch(
        r"[^@\s]+@[^@\s]+\.[a-z]{2,}", email) else None)
    pincode = re.sub(r"\s", "", _clean(raw.get("pincode")))
    pincode = checked("pincode",
                      pincode if not pincode or re.fullmatch(r"[0-9]{6}", pincode) else None)
    gender = option("gender", GENDERS)
    referral = option("referralSource", REFERRAL_SOURCES)
    pregnancy = option("pregnancyStatus", PREGNANCY)
    emergency_phone = checked("emergencyPhone", _phone(raw.get("emergencyPhone")))
    blood = checked("bloodGroup", _blood(raw.get("bloodGroup")))
    written = _clean(raw.get("emergencyRelationship"))
    emergency_relationship = _relationship(written, EMERGENCY) if written else ""

    written = _clean(raw.get("guardianRelationship"))
    no_guardian = bool(_NO_GUARDIAN.search(written))
    written = "" if no_guardian else written
    guardian_relationship = _relationship(written, GUARDIANS) if written else ""
    guardian, name = _title(words["guardianName"]), _title(words["name"])
    if no_guardian or _NO_GUARDIAN.search(guardian):
        guardian = ""
    elif not (guardian_relationship or _key(guardian) != _key(name)):
        guardian = ""

    declined = raw.get("aiDeclined") is True
    assist = not declined and raw.get("aiAssistConsent") is True
    allergies = words["allergies"]
    if re.fullmatch(r"(no|none|nil|n/a|na|no known allergies)", allergies, re.IGNORECASE):
        allergies = ""
    conditions = _matches(raw.get("medicalHistory"), CONDITIONS)
    return {
        "name": name,
        "dateOfBirth": date_of_birth,
        "age": re.sub(r"[^0-9]", "", words["age"])[:3],
        "gender": gender,
        "phone": phone,
        "alternatePhone": alternate,
        "email": email,
        "address": _title(words["address"]),
        "city": _title(words["city"]),
        "state": _title(words["state"]),
        "pincode": pincode,
        "bloodGroup": blood,
        "occupation": _title(words["occupation"]),
        "emergencyContact": _title(words["emergencyContact"]),
        "emergencyPhone": emergency_phone,
        "emergencyRelationship": emergency_relationship,
        "referralSource": referral,
        "concernAreas": _matches(raw.get("concernAreas"), CONCERN_AREAS),
        "concernDetail": words["concernDetail"],
        "concernDuration": words["concernDuration"],
        "concernAreaAffected": words["concernAreaAffected"],
        "medicalHistory": conditions,
        "allergies": allergies,
        "currentMedications": words["currentMedications"],
        "pastTreatments": words["pastTreatments"],
        "pregnancyStatus": pregnancy,
        "photoConsentRecord": raw.get("photoConsentRecord") is True,
        "photoConsentEducation": raw.get("photoConsentEducation") is True,
        "photoConsentMarketing": raw.get("photoConsentMarketing") is True,
        "aiAssistConsent": assist,
        "aiRecordingConsent": assist and raw.get("aiRecordingConsent") is True,
        "guardianName": guardian,
        "guardianRelationship": guardian_relationship,
        "noKnownConditions": raw.get("noKnownConditions") is True and not conditions,
        "noKnownAllergies": raw.get("noKnownAllergies") is True and not allergies,
        "aiDeclined": declined,
        "declarationSigned": raw.get("declarationSigned") is True,
        "uncertainFields": [key for key in FIELD_KEYS if key in uncertain],
    }


def parse_reply(reply: str):
    """The JSON value in a model's reply, fenced or not; None when there is none."""
    trimmed = reply.strip()
    fenced = re.search(r"```(?:json)?\s*([\s\S]*?)```", trimmed, re.IGNORECASE)
    candidate = (fenced[1].strip() if fenced else "") or trimmed
    first, last = candidate.find("{"), candidate.rfind("}")
    if first != -1 and last >= first:
        candidate = candidate[first:last + 1]
    try:
        return json.loads(candidate)
    except ValueError:
        return None
