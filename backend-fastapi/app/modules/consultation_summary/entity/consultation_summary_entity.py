"""Consultation summary entity: tables and constants."""

PRESCRIPTIONS = "appointment_prescriptions"
PRESCRIPTION_ITEMS = "appointment_prescription_items"
APPOINTMENTS = "appointments"
PRINT_TEMPLATES = ("classic", "minimal", "rx-pad", "bold")
PRINTABLE_SECTIONS = ("chiefComplaint", "symptoms", "diagnosis", "diagnosisGrading",
                      "prescriptions", "allergies", "followUp", "clinicalNotes", "labOrders",
                      "procedures")
JSON_COLUMNS = ("exercises", "advisedProcedures", "aiState")
