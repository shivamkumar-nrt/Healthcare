"""IPD rounds entity: tables, messages and limits."""

VISITS_TABLE = "ipd_doctor_visits"
NOTES_TABLE = "ipd_clinical_notes"
ADDENDA_TABLE = "ipd_note_addenda"

CLOSED = "Admission is no longer active"
ALREADY_OPEN = "You already have a visit open for this patient. End it first."
NOTHING_WRITTEN = "Write something in at least one section of the note"
# More visits than this on one admission is a data problem, not a chart.
VISIT_LIST_MAX = 2000
SOAP = ("subjective", "objective", "assessment", "plan")

VISIT_TYPES = ("Round", "Emergency call", "Consult", "Procedure review", "Discharge review")
NOTE_TYPES = ("Admission", "Progress", "Consult", "Procedure", "Discharge")
