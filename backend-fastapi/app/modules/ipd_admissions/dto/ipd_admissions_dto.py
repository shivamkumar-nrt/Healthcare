"""Admissions request validation schemas."""

from app.core.dto import Field, boolean, number, one_of, string, uuid_value
from app.core.iso8601 import date_string
from app.modules.ipd_admissions.entity.ipd_admissions_entity import PAYMENT, TYPES


def _not_empty(key: str) -> tuple:
    return (lambda v: v is not None and v != "", f"{key} should not be empty")


def _required_text(key: str, maximum: int, optional: bool = False) -> Field:
    """@IsString, @IsNotEmpty, @MaxLength."""
    longest, is_text = string(key, maximum)
    return Field(longest, _not_empty(key), is_text, optional=optional)


def _optional(key: str, maximum: int) -> Field:
    return Field(*string(key, maximum), optional=True)


def _uuid(key: str, optional: bool = False) -> Field:
    return Field(*uuid_value(key), optional=optional)


def _date(key: str) -> Field:
    return Field(*date_string(key), optional=True)


def _choice(key: str, values: tuple, optional: bool = False) -> Field:
    return Field(*one_of(key, values), optional=optional)


def _money(key: str) -> Field:
    return Field(*number(key, 0), optional=True)


def _each_string(value) -> bool:
    return all(isinstance(v, str) for v in (value if isinstance(value, list) else [value]))


def _is_number(value) -> bool:
    return isinstance(value, (int, float)) and not isinstance(value, bool)


COMPLAINTS = Field(
    (_each_string, "each value in chiefComplaints must be a string"),
    (lambda v: isinstance(v, list) and len(v) <= 50,
     "chiefComplaints must contain no more than 50 elements"),
    (lambda v: isinstance(v, list), "chiefComplaints must be an array"),
    optional=True)

ATTENDANT = {
    "name": _required_text("name", 160), "phone": _required_text("phone", 30),
    "relationship": _choice("relationship", ("Spouse", "Parent", "Child", "Sibling", "Other")),
    "gender": _choice("gender", ("Male", "Female", "Other")),
    "age": Field(
        (lambda v: _is_number(v) and v <= 120, "age must not be greater than 120"),
        (lambda v: _is_number(v) and v >= 1, "age must not be less than 1"),
        (lambda v: _is_number(v) and float(v).is_integer(), "age must be an integer number")),
    "idProofType": _choice("idProofType",
                           ("Aadhaar", "PAN", "Voter ID", "Driving Licence", "Passport")),
    "idNumber": _required_text("idNumber", 30), "address": _required_text("address", 500),
}

CREATE_FIELDS = {
    "patientId": _uuid("patientId"), "doctorId": _uuid("doctorId"),
    "departmentId": _uuid("departmentId", True), "bedId": _uuid("bedId"),
    "branchId": _uuid("branchId"), "admissionType": _choice("admissionType", TYPES),
    "admittedOn": _date("admittedOn"), "expectedDischarge": _date("expectedDischarge"),
    "provisionalDiagnosis": Field(*string("provisionalDiagnosis", 255)),
    "icdCode": _optional("icdCode", 40), "chiefComplaints": COMPLAINTS,
    "referralSource": _optional("referralSource", 120),
    "paymentMode": _choice("paymentMode", PAYMENT),
    "insuranceProvider": _optional("insuranceProvider", 160),
    "policyNumber": _optional("policyNumber", 120),
    "advanceDeposit": _money("advanceDeposit"), "totalCharges": _money("totalCharges"),
    "emergencyContact": Field(*string("emergencyContact", 160)),
    "emergencyPhone": Field(*string("emergencyPhone", 30)),
    "relationship": _optional("relationship", 80), "notes": _optional("notes", 2000),
    "consentObtained": Field(
        (lambda v: v is True, "consentObtained: general admission consent must be obtained"),
        *boolean("consentObtained")),
    "consentGivenBy": _choice("consentGivenBy", ("Patient", "Attendant")),
    "consentSignerName": _required_text("consentSignerName", 160),
    "isMlc": Field(*boolean("isMlc"), optional=True),
    "mlcNumber": _required_text("mlcNumber", 60),
    "mlcPoliceStation": _required_text("mlcPoliceStation", 160),
    "mlcInformedOn": _date("mlcInformedOn"), "mlcOfficerName": _optional("mlcOfficerName", 160),
    "draftId": _uuid("draftId", True), "appointmentId": _uuid("appointmentId", True),
    "attendant": Field(
        (lambda v: v is not None, "attendant should not be null or undefined"),
        (lambda v: isinstance(v, (dict, list)),
         "nested property attendant must be either object or array"),
        items=ATTENDANT),
}

UPDATE_FIELDS = {
    "doctorId": _uuid("doctorId", True), "departmentId": _uuid("departmentId", True),
    "admissionType": _choice("admissionType", TYPES, True),
    "expectedDischarge": _date("expectedDischarge"),
    "provisionalDiagnosis": _required_text("provisionalDiagnosis", 255, True),
    "icdCode": _optional("icdCode", 40), "chiefComplaints": COMPLAINTS,
    "referralSource": _optional("referralSource", 120),
    "paymentMode": _choice("paymentMode", PAYMENT, True),
    "insuranceProvider": _optional("insuranceProvider", 160),
    "policyNumber": _optional("policyNumber", 120),
    "advanceDeposit": _money("advanceDeposit"), "totalCharges": _money("totalCharges"),
    "emergencyContact": _required_text("emergencyContact", 160, True),
    "emergencyPhone": _required_text("emergencyPhone", 30, True),
    "relationship": _optional("relationship", 80), "notes": _optional("notes", 2000),
    "isMlc": Field(*boolean("isMlc"), optional=True),
    "mlcNumber": _required_text("mlcNumber", 60),
    "mlcPoliceStation": _required_text("mlcPoliceStation", 160),
    "mlcInformedOn": _date("mlcInformedOn"), "mlcOfficerName": _optional("mlcOfficerName", 160),
}

TRANSFER_FIELDS = {"toBedId": _uuid("toBedId"), "reason": Field(*string("reason", 500, 3)),
                   "transferredAt": _date("transferredAt")}
DISCHARGE_FIELDS = {
    "outcome": _choice("outcome", ("Discharged", "LAMA", "Transferred", "Expired")),
    "dischargedOn": _date("dischargedOn"), "timeOfDeath": _date("timeOfDeath"),
    "causeOfDeath": _optional("causeOfDeath", 300),
    "deathCertificateRef": _optional("deathCertificateRef", 80),
    "overrideReason": Field(*string("overrideReason", 500, 10), optional=True),
}
