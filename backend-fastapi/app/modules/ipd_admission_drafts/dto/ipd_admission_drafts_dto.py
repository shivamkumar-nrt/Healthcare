"""Request validation schemas for admission drafts."""

from app.core.dto import Field, boolean, integer, string, uuid_value


def _text(key: str, maximum: int = 300) -> Field:
    return Field(*string(key, maximum), optional=True)


DATA = {key: _text(key, maximum) for key, maximum in (
    ("appointmentId", 64), ("patientId", 64), ("admittedOn", 32), ("expectedDischarge", 32),
    ("admissionType", 32), ("departmentId", 64), ("doctorId", 64), ("ward", 64), ("bedId", 64),
    ("provisionalDiagnosis", 500), ("icdCode", 64), ("chiefComplaints", 2000),
    ("referralSource", 300))}
DATA["isMlc"] = Field(*boolean("isMlc"), optional=True)
DATA |= {key: _text(key, maximum) for key, maximum in (
    ("mlcNumber", 160), ("mlcPoliceStation", 160), ("mlcInformedOn", 32), ("mlcOfficerName", 160),
    ("paymentMode", 32), ("insuranceProvider", 160), ("policyNumber", 160),
    ("advanceDeposit", 32), ("emergencyContact", 160), ("emergencyPhone", 32),
    ("relationship", 64), ("notes", 2000), ("attendantName", 160), ("attendantPhone", 32),
    ("attendantRelationship", 64), ("attendantGender", 32), ("attendantAge", 8),
    ("attendantIdProofType", 32), ("attendantIdNumber", 64), ("attendantAddress", 500))}
DATA["consentObtained"] = Field(*boolean("consentObtained"), optional=True)
DATA["consentGivenBy"] = _text("consentGivenBy", 32)
DATA["consentSignerName"] = _text("consentSignerName", 160)


def _steps(test):
    return lambda value: all(test(v) for v in (value if isinstance(value, list) else [value]))


def _is_int(v) -> bool:
    return isinstance(v, (int, float)) and not isinstance(v, bool) and float(v).is_integer()


STEPS = Field(
    (_steps(lambda v: _is_int(v) and v <= 20), "each value in completedSteps must not be greater than 20"),
    (_steps(lambda v: _is_int(v) and v >= 0), "each value in completedSteps must not be less than 0"),
    (_steps(_is_int), "each value in completedSteps must be an integer number"),
    (lambda v: isinstance(v, list) and len(v) <= 20,
     "completedSteps must contain no more than 20 elements"),
    (lambda v: isinstance(v, list), "completedSteps must be an array"),
)
SAVE = {
    "branchId": Field(*uuid_value("branchId"), optional=True),
    "step": Field(*integer("step", 0, 20)),
    "reachedStep": Field(*integer("reachedStep", 0, 20)),
    "completedSteps": STEPS,
    "emergencySameAsAttendant": Field(*boolean("emergencySameAsAttendant")),
    "data": Field(
        (lambda v: v is not None, "data should not be null or undefined"),
        (lambda v: isinstance(v, (dict, list)),
         "nested property data must be either object or array"),
        items=DATA),
}
