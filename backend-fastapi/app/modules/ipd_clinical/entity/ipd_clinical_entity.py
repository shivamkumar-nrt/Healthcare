"""IPD clinical chart constants: ward joins, chart columns, vitals vocabularies, retention."""

from datetime import timedelta

CLOSED = "Admission is no longer active"
# A scheduled dose may be given up to this long before its time.
EARLY_GIVE = timedelta(hours=1)
# On the ward-wide chart, pending doses are listed up to this far ahead.
WARD_CHART_HORIZON = timedelta(hours=12)

WARD_JOINS = (
    ' LEFT JOIN hospital_beds bed ON bed.id = admission."bedId" AND bed."deletedAt" IS NULL'
    ' LEFT JOIN procedure_rooms room ON room.id = bed."roomId" AND room."deletedAt" IS NULL'
    ' LEFT JOIN hospital_wards ward ON ward.id = room."wardId" AND ward."deletedAt" IS NULL')

PLACED = ("patient_name", "joined_bed_id", "bed_number", "ward_name")
CHART_COLUMNS = ('patient."fullName" AS patient_name, bed.id AS joined_bed_id,'
                 ' bed."bedNumber" AS bed_number, ward.name AS ward_name,'
                 ' admission.status AS admission_status')

CONSCIOUSNESS = ("Alert", "Confusion", "Voice", "Pain", "Unresponsive")
GLUCOSE_TYPES = ("Fasting", "Random", "After meal")
MEASUREMENTS = ("systolic", "diastolic", "pulse", "temperature", "spo2", "respiratoryRate",
                "painScore", "weightKg", "bloodSugar", "consciousness")
ADVICE = {
    "Low": "Continue routine monitoring.",
    "Low-medium": "One measurement is in the red zone. Inform the nurse in charge and review soon.",
    "Medium": "Urgent review by a doctor and increase monitoring to hourly.",
    "High": "Emergency: call the doctor now and monitor continuously.",
}

ADMINISTER_STATUSES = ("Administered", "Held", "Refused", "Omitted", "Missed")
REASON_CODES = ("NPO", "LOW_BP", "LOW_HEART_RATE", "DOCTOR_REQUEST", "PATIENT_REFUSED",
                "PATIENT_AWAY", "NO_STOCK", "ALREADY_GIVEN", "OTHER")
CATEGORIES = ("Assessment", "Medication", "Post-Op", "Alert", "Handover", "Progress")
NUMERIC = ("systolic", "diastolic", "pulse", "temperature", "spo2", "respiratoryRate",
           "painScore", "weightKg", "bloodSugar", "oxygenFlowLpm")

PURGE_LOCK_KEY = 7_240_001  # held for the length of the purge, like the NestJS service
DEFAULT_AI_DRAFT_RETENTION_DAYS = 30
