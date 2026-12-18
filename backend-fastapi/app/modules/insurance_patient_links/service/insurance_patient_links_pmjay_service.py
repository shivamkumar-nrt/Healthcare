"""PM-JAY rules of a patient insurance link: who matches whom, and the snapshot kept."""

import re
from datetime import UTC, datetime

from app.common.filters.errors import bad_request
from app.core.insurance import num
from app.core.insurance_gateway import js_round
from app.modules.insurance_patient_links.entity.insurance_patient_links_entity import PMJAY_FIELDS

PROVIDER_CODE = "AYUSHMAN"
AGE_TOLERANCE_YEARS = 3
NAME_MATCH_THRESHOLD = 0.67

FIELDS = PMJAY_FIELDS


def is_pmjay(insurer: dict | None) -> bool:
    return insurer is not None and insurer["code"] == PROVIDER_CODE


def utc_today() -> str:
    return datetime.now(UTC).date().isoformat()


def _edit_distance_at_most_one(a: str, b: str) -> bool:
    if abs(len(a) - len(b)) > 1:
        return False
    i = j = edits = 0
    while i < len(a) and j < len(b):
        if a[i] == b[j]:
            i, j = i + 1, j + 1
            continue
        edits += 1
        if edits > 1:
            return False
        if len(a) > len(b):
            i += 1
        elif len(b) > len(a):
            j += 1
        else:
            i, j = i + 1, j + 1
    return edits + (len(a) - i) + (len(b) - j) <= 1


def _tokens_match(a: str, b: str) -> bool:
    if a == b:
        return True
    if len(a) == 1 or len(b) == 1:
        return a[0] == b[0]  # an initial
    if len(a) < 4 or len(b) < 4:
        return False
    return _edit_distance_at_most_one(a, b)


def _name_similarity(a: str, b: str) -> float:
    left, right = (re.sub(r"[^a-z\s]", " ", v.lower()).split() for v in (a, b))
    if not left or not right:
        return 0
    pool, matched = list(right), 0
    for token in left:
        for index, candidate in enumerate(pool):
            if _tokens_match(token, candidate):
                matched += 1
                del pool[index]
                break
    return matched / min(len(left), len(right))


def _gender(value: str | None) -> str | None:
    first = (value or "").strip()[:1].upper()
    return first if first in ("M", "F") else None


def _age(date_of_birth: str | None) -> int | None:
    if not date_of_birth:
        return None
    # new Date('YYYY-MM-DD') is UTC midnight, read back in local time.
    born = datetime.fromisoformat(date_of_birth).replace(tzinfo=UTC).astimezone()
    now = datetime.now()
    return now.year - born.year - ((now.month, now.day) < (born.month, born.day))


def match_patient(patient: dict, beneficiary: dict) -> dict:
    reasons = []
    name = patient["fullName"]
    score = _name_similarity(name, beneficiary["beneficiaryName"])
    if score < NAME_MATCH_THRESHOLD:
        reasons.append(f'Name differs: patient "{name}" vs PM-JAY'
                       f' "{beneficiary["beneficiaryName"]}".')
    gender = _gender(patient["gender"])
    gender_matches = (gender is None or beneficiary["gender"] == "O"
                      or gender == beneficiary["gender"])
    if not gender_matches:
        reasons.append(f"Gender differs: patient {gender} vs PM-JAY {beneficiary['gender']}.")
    age = _age(patient["dateOfBirth"])
    age_matches = age is None or abs(age - beneficiary["age"]) <= AGE_TOLERANCE_YEARS
    if not age_matches:
        reasons.append(f"Age differs: patient {age} vs PM-JAY {num(beneficiary['age'])}"
                       f" (tolerance ±{AGE_TOLERANCE_YEARS} years).")
    return {"status": "MISMATCH" if reasons else "MATCHED",
            "nameScore": num(js_round(score * 100) / 100), "genderMatches": gender_matches,
            "ageMatches": age_matches, "reasons": reasons, "patientName": name}


def snapshot(insurer: dict | None, dto_: dict, existing: dict | None, load_patient) -> dict:
    """The PM-JAY columns of a create or update. `load_patient()` is read only when needed."""
    beneficiary = dto_.get("pmjayBeneficiary")
    if not is_pmjay(insurer):
        if beneficiary is not None:
            raise bad_request("PM-JAY beneficiary details can only be attached to the Ayushman"
                              " Bharat (PM-JAY) insurer.")
        return dict.fromkeys(FIELDS)

    member_id = dto_["memberId"].strip()
    if beneficiary is None:
        # Editing without a new search keeps the snapshot already taken.
        if (existing and existing["pmjayBeneficiaryName"] and existing["memberId"] == member_id
                and existing["patientId"] == dto_["patientId"]):
            return {name: existing[name] for name in FIELDS}
        raise bad_request("Search the PM-JAY beneficiary (BIS) and select the member this patient"
                          " is, before linking.")
    if beneficiary["pmjayId"].strip() != member_id:
        raise bad_request("Member ID must be the selected beneficiary's PMJAY ID.")
    if beneficiary["validTill"] < utc_today():
        raise bad_request("This PM-JAY card's enrolment validity ended on"
                          f" {beneficiary['validTill']}.")

    match = match_patient(load_patient(), beneficiary)
    status, remarks = "MATCHED", None
    if match["status"] == "MISMATCH":
        reason = (dto_.get("matchOverrideReason") or "").strip()
        if len(reason) < 5:
            raise bad_request(
                "The PM-JAY beneficiary does not match this patient."
                f" {' '.join(match['reasons'])} Confirm the correct member, or provide an"
                " override reason.")
        status, remarks = "OVERRIDDEN", f"{' '.join(match['reasons'])} Override: {reason}"

    return {
        "pmjayFamilyId": beneficiary["familyId"].strip(),
        "pmjayBeneficiaryName": beneficiary["beneficiaryName"].strip(),
        "pmjayGender": beneficiary["gender"], "pmjayAge": int(beneficiary["age"]),
        "pmjayState": beneficiary["state"].strip(),
        "pmjayDistrict": beneficiary["district"].strip(),
        "pmjayCategory": beneficiary["category"],
        "pmjayCardStatus": beneficiary["cardStatus"], "pmjayValidTill": beneficiary["validTill"],
        "patientMatchStatus": status, "patientMatchRemarks": remarks,
    }
