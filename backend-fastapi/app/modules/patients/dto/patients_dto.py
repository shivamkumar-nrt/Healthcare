"""CreatePatientDto and its companions (dto/patient.dto.ts).

Rules are listed in the order class-validator runs them: decorators bottom-up.
"""

import re

from app.core.dto import Field, boolean, one_of, string
from app.common.pipes.validation import is_email, is_india_phone

FAMILY_RELATIONS = ("Self", "Spouse", "Child", "Parent", "Sibling", "Grandparent", "Grandchild",
                    "Other")
STATUSES = ("ACTIVE", "INACTIVE")


def _text(key: str, maximum: int) -> Field:
    return Field(*string(key, maximum), optional=True)


def _flag(key: str) -> Field:
    return Field(*boolean(key), optional=True)


def _phone(key: str) -> Field:
    return Field((is_india_phone, f"{key} must be a valid Indian phone number."), optional=True)


def _date_text(key: str) -> Field:
    """@ValidateIf(value !== '') with @Matches."""
    pattern = r"[0-9]{4}-[0-9]{2}-[0-9]{2}"
    return Field(
        (lambda v: v == "" or bool(isinstance(v, str) and re.fullmatch(pattern, v)),
         f"{key} must be in YYYY-MM-DD format."),
        optional=True)


def _texts(key: str, maximum_items: int) -> Field:
    return Field(
        (lambda v: all(isinstance(i, str) for i in (v if isinstance(v, list) else [v])),
         f"each value in {key} must be a string"),
        (lambda v: isinstance(v, list) and len(v) <= maximum_items,
         f"{key} must contain no more than {maximum_items} elements"),
        (lambda v: isinstance(v, list), f"{key} must be an array"),
        optional=True)


PATIENT = {
    "registerAsFamilyMember": _flag("registerAsFamilyMember"),
    "familyRelation": Field(*one_of("familyRelation", FAMILY_RELATIONS), optional=True),
    "fullName": Field(*string("fullName", 160, 2)),
    "email": Field((is_email, "email must be an email"), optional=True),
    "phone": _phone("phone"),
    "gender": _text("gender", 20),
    "dateOfBirth": _date_text("dateOfBirth"),
    "bloodGroup": _text("bloodGroup", 10),
    "address": _text("address", 255),
    "city": _text("city", 120),
    "state": _text("state", 120),
    "pincode": _text("pincode", 20),
    "emergencyContact": _text("emergencyContact", 160),
    "emergencyPhone": _phone("emergencyPhone"),
    "relationship": _text("relationship", 80),
    "insuranceProvider": _text("insuranceProvider", 160),
    "policyNumber": _text("policyNumber", 120),
    "insuranceExpiry": _date_text("insuranceExpiry"),
    "allergies": _texts("allergies", 50),
    "medicalHistory": _texts("medicalHistory", 50),
    "currentMedications": _texts("currentMedications", 50),
    "primaryDoctor": _text("primaryDoctor", 160),
    "branch": _text("branch", 160),
    "notes": _text("notes", 2000),
    "alternatePhone": _phone("alternatePhone"),
    "occupation": _text("occupation", 120),
    "referralSource": _text("referralSource", 60),
    "concernAreas": _texts("concernAreas", 20),
    "concernDetail": _text("concernDetail", 2000),
    "concernDuration": _text("concernDuration", 120),
    "concernAreaAffected": _text("concernAreaAffected", 255),
    "pastTreatments": _text("pastTreatments", 2000),
    "pregnancyStatus": _text("pregnancyStatus", 30),
    "photoConsentRecord": _flag("photoConsentRecord"),
    "photoConsentEducation": _flag("photoConsentEducation"),
    "photoConsentMarketing": _flag("photoConsentMarketing"),
    "aiAssistConsent": _flag("aiAssistConsent"),
    "aiRecordingConsent": _flag("aiRecordingConsent"),
    "aiDeclined": _flag("aiDeclined"),
    "intakeDeclarationAccepted": _flag("intakeDeclarationAccepted"),
    "guardianName": _text("guardianName", 160),
    "guardianRelationship": _text("guardianRelationship", 80),
}

NOTES = {"notes": Field(*string("notes", 5000))}

_PHOTO = r"data:image/(jpeg|jpg|png|webp);base64,[A-Za-z0-9+/=]+"
AVATAR = {"avatar": Field(
    (lambda v: isinstance(v, str) and bool(v == "" or re.fullmatch(_PHOTO, v)),
     "The photo must be a JPEG, PNG or WebP image."),
    *string("avatar", 3000000))}

STATUS = {"status": Field(*one_of("status", STATUSES))}

FAMILY_QUERY = {"phone": Field(*string("phone", 20, 6))}
