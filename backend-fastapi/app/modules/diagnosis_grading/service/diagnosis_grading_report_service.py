"""Grading scales and the sentence a consultation's clicks compile to.
Port of diagnosis-grading.ts and diagnosis-grading-report.util.ts."""

import math

from app.modules.diagnosis_grading.entity.diagnosis_grading_entity import (
    EPONYMS, INVOLVEMENT_BANDS, LESION_BANDS, SCALE_MAX, URGENT_REFERRAL)


def _phrase(kind: str, value: float) -> str:
    bands = LESION_BANDS if kind == "lesion" else INVOLVEMENT_BANDS
    clamped = max(0, min(SCALE_MAX[kind], math.floor(value + 0.5)))
    return next((b["phrase"] for b in bands if b["min"] <= clamped <= b["max"]), "none")


def _name(kind: str, field: str) -> str:
    # Only a location keeps what follows a slash: "elbows/knees" is one site.
    name = field.strip() if kind == "location" else field.split("/")[0].strip()
    words = name.split()
    if words and words[0].lower().startswith(EPONYMS):
        return name
    return name[:1].lower() + name[1:]


def _join(parts: list) -> str:
    if len(parts) <= 2:
        return " and ".join(parts)
    return f"{', '.join(parts[:-1])}, and {parts[-1]}"


def sentence(description: str, severe: bool, fields: list) -> str:
    description = description.strip()
    if not description:
        return ""
    if severe:
        return f"{description} - {URGENT_REFERRAL}"

    def active(kind):
        found = [f for f in fields if f["kind"] == kind and f["value"] > 0]
        return sorted(found, key=lambda f: -f["value"])

    lesion = [f"{_phrase('lesion', f['value'])} {_name('lesion', f['field'])}"
              for f in active("lesion")]
    location = [f"{_name('location', f['field'])} ({_phrase('location', f['value'])})"
                for f in active("location")]
    associated = [f"{_phrase('associated', f['value'])} {_name('associated', f['field'])}"
                  for f in active("associated")]
    clauses = []
    if lesion:
        clauses.append(f"with {_join(lesion)}")
    if location:
        clauses.append(f"predominantly involving the {_join(location)}")
    if associated:
        clauses.append(f"with {_join(associated)}")
    if not clauses:
        return f"{description} - no active findings recorded on examination."
    return f"{description} {', '.join(clauses)}."
