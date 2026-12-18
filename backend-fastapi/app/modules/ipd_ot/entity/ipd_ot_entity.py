"""Theatre case constants: roles, priorities and the WHO checklists. Port of ipd-ot.ts."""

ROLES = ("Surgeon", "Assistant", "Anaesthetist", "ScrubNurse", "CirculatingNurse")
PRIORITIES = ("Elective", "Urgent", "Emergency")
ANAESTHESIA = ("General", "Spinal", "Epidural", "Regional", "Local", "Sedation", "None")
ROOM_TYPES = ["OT", "Minor OT"]


def _phase(label: str, *items: tuple[str, str]) -> dict:
    return {"label": label, "items": [{"key": k, "label": v} for k, v in items]}


CHECKLISTS = {
    "preOp": _phase(
        "Pre-operative checklist",
        ("identityBandChecked", "Identity band checked"),
        ("consentVerified", "Surgical consent signed and verified"),
        ("siteMarked", "Operation site marked"),
        ("npoConfirmed", "Fasting (nil by mouth) confirmed"),
        ("allergiesChecked", "Allergies checked and noted"),
        ("bloodAvailable", "Blood available if needed"),
        ("preOpMedicationGiven", "Pre-operative medication given"),
        ("jewelleryRemoved", "Jewellery, dentures and prostheses removed")),
    "signIn": _phase(
        "Sign in (before anaesthesia)",
        ("patientIdentityConfirmed", "Patient confirmed identity, site, procedure and consent"),
        ("siteMarkedConfirmed", "Site marked, or not applicable"),
        ("anaesthesiaCheckComplete", "Anaesthesia machine and medication check complete"),
        ("pulseOximeterOn", "Pulse oximeter on the patient and working"),
        ("allergyKnownReviewed", "Known allergy reviewed"),
        ("airwayRiskAssessed", "Difficult airway or aspiration risk assessed")),
    "timeOut": _phase(
        "Time out (before incision)",
        ("teamIntroduced", "All team members introduced by name and role"),
        ("procedureConfirmed", "Patient, site and procedure confirmed aloud"),
        ("antibioticProphylaxisGiven",
         "Antibiotic prophylaxis given within the last 60 minutes, or not needed"),
        ("criticalStepsReviewed", "Critical steps and anticipated blood loss reviewed"),
        ("imagingDisplayed", "Essential imaging displayed, or not needed")),
    "signOut": _phase(
        "Sign out (before the patient leaves theatre)",
        ("procedureRecorded", "Name of the procedure recorded"),
        ("countsCorrect", "Instrument, swab and needle counts correct"),
        ("specimenLabelled", "Specimen labelled, or no specimen"),
        ("equipmentProblemsAddressed", "Equipment problems addressed"),
        ("recoveryPlanReviewed", "Key concerns for recovery and management reviewed")),
}

TABLE = "ipd_ot_cases"
TEAM_TABLE = "ipd_ot_team"
CLOSED = "This admission is closed. Its record is final."
# NestJS journals Object.keys(dto): every declared field, whether sent or not.
UPDATE_KEYS = ("roomId", "procedureName", "priority", "scheduledStart", "scheduledEnd",
               "anaesthesiaType", "notes", "team")
