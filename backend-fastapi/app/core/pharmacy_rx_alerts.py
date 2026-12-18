"""What the counter is warned of for a patient: recorded allergies and pregnancy."""

import re

from sqlalchemy.engine import Connection

from app.core.pharmacy_common import fetch_all

_MARKERS = ("[START_CONSULTATION_SYMPTOMS]", "[START_CONSULTATION_ALLERGIES]",
            "[START_CONSULTATION_FOLLOW_UP_NOTES]", "[START_CONSULTATION_EXAMINATION]")
_ALLERGIES = "[START_CONSULTATION_ALLERGIES]"
_NOT_RELEVANT = re.compile(r"^(not applicable|n/?a|no|not pregnant|none)$", re.I)
_NO_ALLERGY = re.compile(r"^(nil|none|no|na|n/a|nkda|nka|no known( drug)? allerg(y|ies)"
                         r"|not known)$", re.I)
_NOISE = {"allergy", "allergic", "to", "drug", "drugs", "reaction", "group", "class",
          "antibiotic", "antibiotics", "and", "or", "the", "of"}
_CLASSES = [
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
]


def noted_allergies(notes: str | None) -> list:
    """parsePrescriptionAdditionalNotes(...).allergies."""
    value = (notes or "").strip()
    found = sorted((value.index(m), m) for m in _MARKERS if m in value)
    for position, (start, marker) in enumerate(found):
        if marker != _ALLERGIES:
            continue
        end = found[position + 1][0] if position + 1 < len(found) else len(value)
        return [line.strip() for line in value[start + len(marker):end].strip().split("\n")
                if line.strip()]
    return []


def normalize(*sources) -> list:
    """normalizeAllergyList: trimmed, de-duplicated, "nil" dropped."""
    seen, result = set(), []
    for source in sources:
        for raw in source or []:
            value = str(raw if raw is not None else "").strip()
            if not value or _NO_ALLERGY.match(value):
                continue
            if value.lower() not in seen:
                seen.add(value.lower())
                result.append(value)
    return result


def flags(allergies: list, medicine: dict) -> list:
    """findAllergyFlags: the recorded wording of each allergy the medicine may trigger."""
    haystack = " ".join(str(medicine.get(k)) for k in
                        ("name", "genericName", "composition", "therapeuticClass")
                        if medicine.get(k)).lower()
    if not haystack.strip():
        return []
    words = [w for w in re.split(r"[^a-z0-9]+", haystack) if w]
    found = []
    for allergy in normalize(allergies):
        tokens = [t for t in re.split(r"[^a-z0-9]+", allergy.lower())
                  if len(t) >= 4 and t not in _NOISE]
        if not tokens:
            continue
        if any(w.startswith(t) for t in tokens for w in words):
            found.append(allergy)
        elif any(any(t in terms for t in tokens) and any(w.startswith(m) for m in members
                                                         for w in words)
                 for terms, members in _CLASSES):
            found.append(allergy)
    return found


def clinical_alerts(conn: Connection, tenant: str, patient_ids: list) -> dict:
    """getClinicalAlerts: {patientId: {allergies, pregnancyStatus}} for patients linked to `tenant`."""
    ids = list(dict.fromkeys(str(i) for i in patient_ids if i))
    if not ids:
        return {}
    patients = fetch_all(
        conn, 'SELECT p.id, p.allergies, p."pregnancyStatus" FROM patients p JOIN'
              ' patient_tenant_links l ON l."patientId" = p.id AND l."tenantId" = :t WHERE'
              ' p.id = ANY(CAST(:ids AS uuid[])) AND p."deletedAt" IS NULL', t=tenant, ids=ids)
    rows = fetch_all(
        conn, 'SELECT "patientId", "additionalNotes" FROM appointment_prescriptions WHERE'
              ' "tenantId" = :t AND "patientId" = ANY(CAST(:ids AS uuid[])) AND'
              ' "additionalNotes" IS NOT NULL AND "deletedAt" IS NULL'
              ' ORDER BY "updatedAt" DESC LIMIT :n', t=tenant, ids=ids, n=len(ids) * 5)
    noted: dict = {}
    for row in rows:
        found = noted_allergies(row["additionalNotes"])
        if found:
            noted.setdefault(str(row["patientId"]), []).extend(found)
    result = {}
    for patient in patients:
        pregnancy = (patient["pregnancyStatus"] or "").strip() or None
        result[str(patient["id"])] = {
            "allergies": normalize(patient["allergies"], noted.get(str(patient["id"]))),
            "pregnancyStatus": None if pregnancy and _NOT_RELEVANT.match(pregnancy) else pregnancy}
    return result
