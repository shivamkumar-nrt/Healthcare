"""Request bodies. Port of staff-invite.dto.ts and staff-onboarding.dto.ts.

Rules are listed in class-validator's order: the decorators bottom-up.
"""

import re
from urllib.parse import urlsplit

from app.core import dto, iso_dates
from app.core.nest_rules import uuid_value
from app.common.pipes.validation import is_email, is_india_phone

GENDERS = ("female", "male", "other", "undisclosed")
CATEGORIES = ("dermatologist", "aesthetic_physician", "therapist", "nurse", "pharmacist",
              "front_office", "management")
EMPLOYMENT_TYPES = ("full_time", "part_time", "visiting_consultant", "locum", "trainee")
QUALIFICATION_KINDS = ("undergraduate", "postgraduate", "fellowship", "certification", "highest")
COUNCIL_KINDS = ("medical", "pharmacy")
LINK_SITES = ("linkedin", "researchgate", "pubmed", "google_scholar", "other")
ONBOARDING_STATUSES = ("draft", "submitted", "verified")
CONSENT_KEYS = (
    "display_name", "photograph", "designation_qualifications", "council_registration_number",
    "years_in_practice", "conditions_treated", "languages", "profile_summary", "gender",
    "memberships_publications_awards", "consultation_fee", "live_availability", "branch",
    "marketing_use", "patient_messages", "third_party_listings", "patient_reviews")
SLOT_RULE_KEYS = (
    "default_appointment_length", "gap_between_appointments", "patients_per_slot",
    "online_booking_may_fill", "tentative_holds_per_slot", "release_unconfirmed_holds",
    "minimum_notice", "bookable_up_to", "walk_ins")
SLOT_RULE_UNITS = ("minutes", "hours", "days", "weeks", "months")
BREAK_TYPES = ("lunch", "procedure_block", "teaching", "administrative", "personal", "other")
DAYS = ("Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday")
FREQUENCIES = ("every_week", "first_third", "second_fourth", "alternate")
SITTING_TYPES = ("OPD", "Procedure", "Both")

_HH_MM = re.compile(r"([01]\d|2[0-3]):[0-5]\d")


def _optional(*rules: tuple) -> dto.Field:
    return dto.Field(*rules, optional=True)


def _required(*rules: tuple) -> dto.Field:
    return dto.Field(*rules)


def _uuid(key: str) -> tuple:
    return uuid_value(key)


def _objects(key: str, maximum: int, items: dict, optional: bool = True) -> dto.Field:
    return dto.Field(*dto.object_list(key, maximum), optional=optional, items=items)


def _object(key: str, items: dict) -> dto.Field:
    rule = (lambda v: isinstance(v, (dict, list)),
            f"nested property {key} must be either object or array")
    return dto.Field(rule, optional=True, items=items)


def _date(key: str) -> dto.Field:
    return _optional(*iso_dates.rule(key))


def _text(key: str, maximum: int, minimum: int = 0, optional: bool = True) -> dto.Field:
    return dto.Field(*dto.string(key, maximum, minimum), optional=optional)


def _int(key: str, low: int, high: int, optional: bool = True) -> dto.Field:
    return dto.Field(*dto.integer(key, low, high), optional=optional)


def _strings(key: str, items: int, length: int) -> dto.Field:
    return _optional(*dto.string_list(key, items, length))


def _bool(key: str, optional: bool = True) -> dto.Field:
    return dto.Field(*dto.boolean(key), optional=optional)


def _choice(key: str, values: tuple, optional: bool = True) -> dto.Field:
    return dto.Field(*dto.one_of(key, values), optional=optional)


def _time(message: str) -> tuple:
    return ((lambda v: isinstance(v, str) and bool(_HH_MM.fullmatch(v)), message),)


def _break_time(key: str) -> dto.Field:
    return _required(*_time("Break times must be HH:mm."), *dto.string(key, 5))


def _is_number_string(value) -> bool:
    return isinstance(value, str) and bool(re.fullmatch(r"[+-]?([0-9]*[.])?[0-9]+", value))


def _is_url(value) -> bool:
    """validator.js isURL with require_protocol and http/https only."""
    if not isinstance(value, str) or len(value) > 2083 or re.search(r"[\s<>]", value):
        return False
    if not re.match(r"https?://", value, re.IGNORECASE):
        return False
    try:
        parts = urlsplit(value)
        port = parts.port
    except ValueError:
        return False
    host = parts.hostname or ""
    if port == 0:
        return False
    if re.fullmatch(r"(\d{1,3}\.){3}\d{1,3}", host):
        return all(int(n) <= 255 for n in host.split("."))
    if ":" in host:
        return True
    labels = host.split(".")
    if len(labels) < 2 or not re.fullmatch(r"([a-z¡-￿]{2,}|xn[a-z0-9-]{2,})",
                                           labels[-1], re.IGNORECASE):
        return False
    return all(len(p) <= 63 and re.fullmatch(r"[a-z¡-￿0-9-]+", p, re.IGNORECASE)
               and not p.startswith("-") and not p.endswith("-") for p in labels)


_COUNCIL = {
    "kind": _choice("kind", COUNCIL_KINDS),
    "councilName": _text("councilName", 160, 2, optional=False),
    "registrationNumber": _text("registrationNumber", 80, 1, optional=False),
    "registeredSince": _int("registeredSince", 1900, 2200),
    "validTill": _date("validTill"),
}
_QUALIFICATION = {
    "kind": _choice("kind", QUALIFICATION_KINDS, optional=False),
    "title": _text("title", 200, 1, optional=False),
    "institution": _text("institution", 200),
    "year": _int("year", 1900, 2200),
}
_MEMBERSHIP = {
    "body": _text("body", 200, 1, optional=False),
    "membershipNumber": _text("membershipNumber", 80),
    "memberSince": _int("memberSince", 1900, 2200),
}
_LINK = {
    "site": _choice("site", LINK_SITES, optional=False),
    "url": _required(
        (lambda v: isinstance(v, str) and len(v) <= 500,
         "url must be shorter than or equal to 500 characters"),
        (_is_url, "url must be a URL address")),
}
_CONSULTATION_TYPE = {
    "name": _text("name", 160, 1, optional=False),
    "duration": _int("duration", 1, 1440, optional=False),
    "durationUnit": _choice("durationUnit", ("minutes", "hours")),
    "amount": _required((_is_number_string, "amount must be a number string")),
    "taxRateId": _optional(*_uuid("taxRateId")),
}
_SLOT_RULE = {
    "ruleKey": _choice("ruleKey", SLOT_RULE_KEYS, optional=False),
    "numericValue": _int("numericValue", 0, 100000),
    "unit": _choice("unit", SLOT_RULE_UNITS),
    "textValue": _text("textValue", 48),
}
_BREAK = {
    "type": _choice("type", BREAK_TYPES),
    "startTime": _break_time("startTime"),
    "endTime": _break_time("endTime"),
    "note": _text("note", 200),
}
_SITTING = {
    "startTime": _required(*_time("Sitting times must be HH:mm.")),
    "endTime": _required(*_time("Sitting times must be HH:mm.")),
    "type": _choice("type", SITTING_TYPES),
}
_DAY = {
    "day": _choice("day", DAYS, optional=False),
    "isWorking": _bool("isWorking", optional=False),
    "frequency": _choice("frequency", FREQUENCIES),
    "sessions": _objects("sessions", 2, _SITTING, optional=False),
    "breaks": _objects("breaks", 4, _BREAK),
}
_SCHEDULE = {
    "branchId": _optional(*_uuid("branchId")),
    "slotMinutes": _int("slotMinutes", 5, 180, optional=False),
    "patientsPerSlot": _int("patientsPerSlot", 1, 50, optional=False),
    "days": _objects("days", 7, _DAY, optional=False),
}
_CONSENT = {
    "consentKey": _choice("consentKey", CONSENT_KEYS, optional=False),
    "isGranted": _bool("isGranted", optional=False),
}
ONBOARDING = {
    "gender": _choice("gender", GENDERS),
    "dateOfBirth": _date("dateOfBirth"),
    "displayName": _text("displayName", 160),
    "staffCategory": _choice("staffCategory", CATEGORIES),
    "reportsToUserId": _optional(*_uuid("reportsToUserId")),
    "employmentType": _choice("employmentType", EMPLOYMENT_TYPES),
    "dateOfJoining": _date("dateOfJoining"),
    "employeeCode": _text("employeeCode", 40),
    "councilRegistrations": _objects("councilRegistrations", 40, _COUNCIL),
    "qualifications": _objects("qualifications", 40, _QUALIFICATION),
    "indemnityInsurer": _text("indemnityInsurer", 160),
    "indemnityValidTill": _date("indemnityValidTill"),
    "deviceCompetencies": _strings("deviceCompetencies", 40, 120),
    "acceptingOnlineBookings": _bool("acceptingOnlineBookings"),
    "acceptingNewPatients": _bool("acceptingNewPatients"),
    "teleconsultationEnabled": _bool("teleconsultationEnabled"),
    "recurringDaysOff": _strings("recurringDaysOff", 7, 16),
    "leaveNoticeDays": _int("leaveNoticeDays", 0, 365),
    "consultationTypes": _objects("consultationTypes", 40, _CONSULTATION_TYPE),
    "slotRules": _objects("slotRules", 40, _SLOT_RULE),
    "schedule": _object("schedule", _SCHEDULE),
    "uiLanguage": _text("uiLanguage", 10),
    "professionalHeadline": _text("professionalHeadline", 200),
    "yearsInPractice": _int("yearsInPractice", 0, 90),
    "profileSummary": _text("profileSummary", 600),
    "conditionsTreated": _strings("conditionsTreated", 40, 120),
    "consultationLanguages": _strings("consultationLanguages", 40, 60),
    "memberships": _objects("memberships", 40, _MEMBERSHIP),
    "publications": _text("publications", 4000),
    "awards": _text("awards", 4000),
    "profileLinks": _objects("profileLinks", 40, _LINK),
    "consents": _objects("consents", len(CONSENT_KEYS), _CONSENT),
    "declarationSignedName": _text("declarationSignedName", 160),
    "declarationSigned": _bool("declarationSigned"),
    "dataUseAcknowledged": _bool("dataUseAcknowledged"),
    "onboardingStatus": _choice("onboardingStatus", ONBOARDING_STATUSES),
}

INVITE = {
    "fullName": _text("fullName", 120, 2, optional=False),
    "email": _required((is_email, "email must be an email")),
    "roleId": _required(*_uuid("roleId")),
    "designation": _text("designation", 120),
    "primaryBranchId": _required(*_uuid("primaryBranchId")),
    "departmentId": _optional(*_uuid("departmentId")),
}
REVIEW_NOTE = {"note": _text("note", 2000, 3, optional=False)}

TOKEN = {"token": _text("token", 200, 20, optional=False)}
DOCUMENT = {"documentId": _required(*_uuid("documentId")), **TOKEN}


def _phone(key: str) -> dto.Field:
    return _optional(
        (is_india_phone, f"{key} must be a valid Indian phone number."),
        *dto.string(key, 20))


# Own fields report before inherited ones.
_SAVE_OWN = {
    "fullName": _text("fullName", 120, 2),
    "phoneNumber": _phone("phoneNumber"),
    "departmentId": _optional(*_uuid("departmentId")),
    "specialization": _text("specialization", 160),
    "emergencyContactName": _text("emergencyContactName", 120),
    "emergencyContactPhone": _phone("emergencyContactPhone"),
    "emergencyContactRelation": _text("emergencyContactRelation", 80),
    "staffOnboarding": _object("staffOnboarding", ONBOARDING),
}
SAVE = {**_SAVE_OWN, **TOKEN}
SUBMIT = {"password": _text("password", 72, 8), **_SAVE_OWN, **TOKEN}
