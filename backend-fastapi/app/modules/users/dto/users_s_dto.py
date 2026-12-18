"""Request bodies for staff accounts. Port of user.dto.ts and staff-onboarding.dto.ts.

Rules are listed bottom-up, the order class-validator runs the decorators in.
"""

import re
from urllib.parse import urlsplit

from app.core.dto import (
    Field,
    boolean,
    integer,
    object_list,
    one_of,
    string,
    string_list,
    uuid_list,
    uuid_value,
)
from app.core.iso8601 import date_string
from app.common.pipes.validation import is_email, is_india_phone

CATEGORIES = ("dermatologist", "aesthetic_physician", "therapist", "nurse", "pharmacist",
              "front_office", "management")
CONSENT_KEYS = (
    "display_name", "photograph", "designation_qualifications", "council_registration_number",
    "years_in_practice", "conditions_treated", "languages", "profile_summary", "gender",
    "memberships_publications_awards", "consultation_fee", "live_availability", "branch",
    "marketing_use", "patient_messages", "third_party_listings", "patient_reviews")
SLOT_RULE_KEYS = (
    "default_appointment_length", "gap_between_appointments", "patients_per_slot",
    "online_booking_may_fill", "tentative_holds_per_slot", "release_unconfirmed_holds",
    "minimum_notice", "bookable_up_to", "walk_ins")
DAYS = ("Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday")
_HH_MM = re.compile(r"([01][0-9]|2[0-3]):[0-5][0-9]")


def opt(*rules, **kwargs) -> Field:
    return Field(*rules, optional=True, **kwargs)


def _text(key: str, maximum: int) -> Field:
    return opt(*string(key, maximum))


def _required_text(key: str, maximum: int, minimum: int) -> Field:
    return Field(*string(key, maximum, minimum))


def _phone(key: str) -> Field:
    return opt((is_india_phone, f"{key} must be a valid Indian phone number."), *string(key, 20))


def _year(key: str) -> Field:
    return opt(*integer(key, 1900, 2200))


def _time(key: str, message: str) -> tuple:
    return ((lambda v: isinstance(v, str) and bool(_HH_MM.fullmatch(v)), message),)


def _nested(key: str, fields: dict) -> Field:
    """@ValidateNested on one object."""
    return opt((lambda v: isinstance(v, (dict, list)),
                f"nested property {key} must be either object or array"), items=fields)


def _objects(key: str, maximum: int, fields: dict, optional: bool = True) -> Field:
    return Field(*object_list(key, maximum), items=fields, optional=optional)


def _is_url(value) -> bool:
    """validator.js isURL with http(s) and a required protocol."""
    if not isinstance(value, str) or not value or len(value) >= 2083:
        return False
    if re.search(r"[\s<>]", value) or not re.match(r"https?://", value, re.IGNORECASE):
        return False
    try:
        parts = urlsplit(value)
        port = parts.port
    except ValueError:
        return False
    host = parts.hostname or ""
    if port is not None and not 0 < port <= 65535:
        return False
    if ":" in host or re.fullmatch(r"(\d{1,3}\.){3}\d{1,3}", host):
        return all(int(p) <= 255 for p in host.split(".")) if ":" not in host else True
    labels = host.split(".")
    if len(labels) < 2 or not re.fullmatch(r"[^\W\d_]{2,}|xn[a-z0-9-]{2,}", labels[-1]):
        return False
    return all(
        re.fullmatch(r"[^\W_]([\w-]{0,61}[^\W_])?", label) and "_" not in label for label in labels)


def _decimal(key: str) -> tuple:
    def test(value):
        return (isinstance(value, str) and value not in ("", "-", "+")
                and bool(re.fullmatch(r"[-+]?([0-9]+)?(\.[0-9]{0,2})?", value)))

    return ((test, f"{key} is not a valid decimal number."),)


REGISTRATION = {
    "kind": opt(*one_of("kind", ("medical", "pharmacy"))),
    "councilName": _required_text("councilName", 160, 2),
    "registrationNumber": _required_text("registrationNumber", 80, 1),
    "registeredSince": _year("registeredSince"),
    "validTill": opt(*date_string("validTill")),
}
QUALIFICATION = {
    "kind": Field(*one_of("kind", ("undergraduate", "postgraduate", "fellowship",
                                   "certification", "highest"))),
    "title": _required_text("title", 200, 1),
    "institution": _text("institution", 200),
    "year": _year("year"),
}
MEMBERSHIP = {
    "body": _required_text("body", 200, 1),
    "membershipNumber": _text("membershipNumber", 80),
    "memberSince": _year("memberSince"),
}
PROFILE_LINK = {
    "site": Field(*one_of("site", ("linkedin", "researchgate", "pubmed", "google_scholar",
                                   "other"))),
    "url": Field((lambda v: isinstance(v, str) and len(v) <= 500,
                  "url must be shorter than or equal to 500 characters"),
                 (_is_url, "url must be a URL address")),
}
CONSULTATION_TYPE = {
    "name": _required_text("name", 160, 1),
    "duration": Field(*integer("duration", 1, 1440)),
    "durationUnit": opt(*one_of("durationUnit", ("minutes", "hours"))),
    "amount": Field((lambda v: isinstance(v, str)
                     and bool(re.fullmatch(r"[+-]?([0-9]*[.])?[0-9]+", v)),
                     "amount must be a number string")),
    "taxRateId": opt(*uuid_value("taxRateId")),
}
SLOT_RULE = {
    "ruleKey": Field(*one_of("ruleKey", SLOT_RULE_KEYS)),
    "numericValue": opt(*integer("numericValue", 0, 100000)),
    "unit": opt(*one_of("unit", ("minutes", "hours", "days", "weeks", "months"))),
    "textValue": _text("textValue", 48),
}


def _break_time(key: str) -> Field:
    maximum, is_string = string(key, 5)
    return Field(*_time(key, "Break times must be HH:mm."), maximum, is_string)


BREAK = {
    "type": opt(*one_of("type", ("lunch", "procedure_block", "teaching", "administrative", "personal",
                                  "other"))),
    "startTime": _break_time("startTime"),
    "endTime": _break_time("endTime"),
    "note": _text("note", 200),
}
SITTING = {
    "startTime": Field(*_time("startTime", "Sitting times must be HH:mm.")),
    "endTime": Field(*_time("endTime", "Sitting times must be HH:mm.")),
    "type": opt(*one_of("type", ("OPD", "Procedure", "Both"))),
}
DAY = {
    "day": Field(*one_of("day", DAYS)),
    "isWorking": Field(*boolean("isWorking")),
    "frequency": opt(*one_of("frequency", ("every_week", "first_third", "second_fourth",
                                           "alternate"))),
    "sessions": _objects("sessions", 2, SITTING, optional=False),
    "breaks": _objects("breaks", 4, BREAK),
}
SCHEDULE = {
    "branchId": opt(*uuid_value("branchId")),
    "slotMinutes": Field(*integer("slotMinutes", 5, 180)),
    "patientsPerSlot": Field(*integer("patientsPerSlot", 1, 50)),
    "days": _objects("days", 7, DAY, optional=False),
}
CONSENT = {
    "consentKey": Field(*one_of("consentKey", CONSENT_KEYS)),
    "isGranted": Field(*boolean("isGranted")),
}
STAFF_ONBOARDING = {
    "gender": opt(*one_of("gender", ("female", "male", "other", "undisclosed"))),
    "dateOfBirth": opt(*date_string("dateOfBirth")),
    "displayName": _text("displayName", 160),
    "staffCategory": opt(*one_of("staffCategory", CATEGORIES)),
    "reportsToUserId": opt(*uuid_value("reportsToUserId")),
    "employmentType": opt(*one_of("employmentType", (
        "full_time", "part_time", "visiting_consultant", "locum", "trainee"))),
    "dateOfJoining": opt(*date_string("dateOfJoining")),
    "employeeCode": _text("employeeCode", 40),
    "councilRegistrations": _objects("councilRegistrations", 40, REGISTRATION),
    "qualifications": _objects("qualifications", 40, QUALIFICATION),
    "indemnityInsurer": _text("indemnityInsurer", 160),
    "indemnityValidTill": opt(*date_string("indemnityValidTill")),
    "deviceCompetencies": opt(*string_list("deviceCompetencies", 40, 120)),
    "acceptingOnlineBookings": opt(*boolean("acceptingOnlineBookings")),
    "acceptingNewPatients": opt(*boolean("acceptingNewPatients")),
    "teleconsultationEnabled": opt(*boolean("teleconsultationEnabled")),
    "recurringDaysOff": opt(*string_list("recurringDaysOff", 7, 16)),
    "leaveNoticeDays": opt(*integer("leaveNoticeDays", 0, 365)),
    "consultationTypes": _objects("consultationTypes", 40, CONSULTATION_TYPE),
    "slotRules": _objects("slotRules", 40, SLOT_RULE),
    "schedule": _nested("schedule", SCHEDULE),
    "uiLanguage": _text("uiLanguage", 10),
    "professionalHeadline": _text("professionalHeadline", 200),
    "yearsInPractice": opt(*integer("yearsInPractice", 0, 90)),
    "profileSummary": _text("profileSummary", 600),
    "conditionsTreated": opt(*string_list("conditionsTreated", 40, 120)),
    "consultationLanguages": opt(*string_list("consultationLanguages", 40, 60)),
    "memberships": _objects("memberships", 40, MEMBERSHIP),
    "publications": _text("publications", 4000),
    "awards": _text("awards", 4000),
    "profileLinks": _objects("profileLinks", 40, PROFILE_LINK),
    "consents": _objects("consents", len(CONSENT_KEYS), CONSENT),
    "declarationSignedName": _text("declarationSignedName", 160),
    "declarationSigned": opt(*boolean("declarationSigned")),
    "dataUseAcknowledged": opt(*boolean("dataUseAcknowledged")),
    "onboardingStatus": opt(*one_of("onboardingStatus", ("draft", "submitted", "verified"))),
}


def _branch_ids() -> Field:
    all_uuids, _, is_array = uuid_list("branchIds", 0)  # no size limit of its own
    return opt(all_uuids, is_array)


def _password(optional: bool) -> Field:
    return Field(*string("password", 72, 8), optional=optional)


def _user(update: bool) -> dict:
    return {
        "fullName": Field(*string("fullName", 120, 2), optional=update),
        "email": Field((is_email, "email must be an email"), optional=update),
        "username": _text("username", 30),
        "phoneNumber": _phone("phoneNumber"),
        "departmentId": opt(*uuid_value("departmentId")),
        "branchId": opt(*uuid_value("branchId")),
        "branchIds": _branch_ids(),
        "primaryBranchId": opt(*uuid_value("primaryBranchId")),
        "designation": _text("designation", 120),
        "specialization": _text("specialization", 160),
        "licenseNo": _text("licenseNo", 120),
        "qualification": _text("qualification", 160),
        "experience": _text("experience", 120),
        "consultationFee": opt(*_decimal("consultationFee")),
        "workingDays": _text("workingDays", 120),
        "workingHours": _text("workingHours", 120),
        "emergencyContactName": _text("emergencyContactName", 120),
        "emergencyContactPhone": _phone("emergencyContactPhone"),
        "emergencyContactRelation": _text("emergencyContactRelation", 80),
        "password": _password(update),
        "roleId": Field(*uuid_value("roleId"), optional=update),
        "isActive": opt(*boolean("isActive")),
        "bio": _text("bio", 500),
        "staffOnboarding": _nested("staffOnboarding", STAFF_ONBOARDING),
    }


CREATE_USER = _user(False)
UPDATE_USER = _user(True)
UPDATE_STATUS = {"isActive": Field(*boolean("isActive"))}
