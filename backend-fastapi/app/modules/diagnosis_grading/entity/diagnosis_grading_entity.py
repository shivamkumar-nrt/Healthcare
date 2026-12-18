"""Diagnosis grading entity: stored gradings table, grading scales and bands."""

import json
from pathlib import Path

# category -> {"lesion" | "location" | "associated": [field]}
TEMPLATES: dict = json.loads((Path(__file__).parents[1] / "templates.json").read_text("utf-8"))

LESION_BANDS = tuple(
    {"min": low, "max": high, "phrase": phrase, "meaning": meaning}
    for low, high, phrase, meaning in (
        (0, 0, "none", "None - lesion type absent"),
        (1, 3, "mild", "Mild - 1 to 5 lesions"),
        (4, 6, "moderate", "Moderate - 6 to 20 lesions"),
        (7, 10, "severe", "Severe - more than 20 lesions, extensive or confluent")))
INVOLVEMENT_BANDS = tuple(
    {"min": value, "max": value, "phrase": phrase, "meaning": meaning}
    for value, phrase, meaning in (
        (0, "none", "None/Absent"), (1, "trace", "Trace"), (2, "mild", "Mild"),
        (3, "moderate", "Moderate"), (4, "marked", "Marked"), (5, "severe", "Severe/Extensive")))
KINDS = ("lesion", "location", "associated")
SCALE_MAX = {"lesion": 10, "location": 5, "associated": 5}
URGENT_REFERRAL = ("Severe by definition - urgent specialist referral advised without waiting for"
                   " the scheduled follow-up.")
# Eponyms keep their capital inside the sentence.
EPONYMS = ("auspitz", "koebner", "nikolsky", "darier", "wickham", "gottron", "raynaud")



TABLE = "appointment_diagnosis_gradings"
FIELDS = ("id", "diagnosisDescription", "diagnosisCode", "category", "scores", "generatedText",
          "severeByDefinition", "assessedAt")
SELECT = ("SELECT " + ", ".join(f'"{name}"' for name in FIELDS)
          + f" FROM {TABLE}")

CATALOGUE_PERMISSIONS = ("tenant:medical-masters.diagnoses:read",
                         "tenant:opd.consultation:emr", "tenant:opd.consultation:view")
CONSULTATION_PERMISSIONS = ("tenant:opd.consultation:emr", "tenant:opd.consultation:view")
WRITE_PERMISSION = "tenant:opd.consultation:emr"
