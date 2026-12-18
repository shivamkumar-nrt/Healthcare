"""Patient journey constants: scopes, lookup lists, templates and the AI prompt."""

from zoneinfo import ZoneInfo

# The journey dates everything by the default clinic zone, not the tenant's.
CLINIC_ZONE = ZoneInfo("Asia/Kolkata")

PATIENT = ('SELECT p.* FROM patients p WHERE p.id = :patient AND p."deletedAt" IS NULL AND EXISTS'
           ' (SELECT 1 FROM patient_tenant_links l WHERE l."patientId" = p.id'
           ' AND l."tenantId" = :tenant AND l."deletedAt" IS NULL)')

SCOPE = '"patientId" = :patient AND "tenantId" = :tenant AND "deletedAt" IS NULL'

BILLING = "tenant:finance.billing:invoice"

# Drugs needing periodic monitoring: substring, days between labs, what to book.
MONITORING = (
    ("isotretinoin", 60, "LFT + lipids"),
    ("methotrexate", 90, "LFT + CBC"),
    ("acitretin", 90, "LFT + lipids"),
    ("cyclosporine", 60, "Renal function + BP"),
    ("dapsone", 90, "CBC + reticulocytes"),
    ("terbinafine", 60, "LFT"),
    ("azathioprine", 90, "CBC + LFT"),
)

MARKERS = ("[START_CONSULTATION_SYMPTOMS]", "[START_CONSULTATION_ALLERGIES]",
           "[START_CONSULTATION_FOLLOW_UP_NOTES]", "[START_CONSULTATION_EXAMINATION]")

# A hit red-flags the message and opens an escalation trail.
COMPLICATIONS = (
    "blister", "burn", "burning", "swelling", "swollen", "pus", "infection", "infected",
    "bleeding", "scar", "scarring", "rash spreading", "severe pain", "unbearable", "allergic",
    "allergy", "reaction", "fever", "numb", "discharge", "worse", "worsening", "emergency")

TEMPLATES = tuple(
    {"key": key, "label": label, "purpose": purpose, "body": body}
    for key, label, purpose, body in (
        ("clinical_followup_due", "Follow-up due", "CLINICAL",
         "Your follow-up with the clinic is due. Please reply to book a slot."),
        ("clinical_lab_pending", "Lab test pending", "CLINICAL",
         "Your prescribed lab test is still pending. Please complete it before your next visit."),
        ("clinical_package_sitting", "Package sitting due", "CLINICAL",
         "A sitting on your treatment package is due. Reply to schedule it."),
        ("clinical_medication_review", "Medication review", "CLINICAL",
         "Your current medication needs a review with the doctor. Please book a consultation."),
        ("promo_seasonal_offer", "Seasonal offer", "PROMOTIONAL",
         "A seasonal offer is running on select treatments at the clinic this month."),
        ("promo_new_service", "New service announcement", "PROMOTIONAL",
         "We have added a new treatment at the clinic that may interest you."),
    ))

# Advised plans.
DIRECTOR_ROLES = ("director", "owner super admin", "tenant admin")
JSON_COLUMNS = ("items", "packagePricing", "screeningCautions", "injectablesGate")
DIRECTOR_SPECIAL = "Director-approved special"
DISCOUNT_CAPS = {"Full payment now": 25, "50% now, balance before session 2": 15, "Per session": 10}

# The AI history.
SOURCE_TYPES = ("CONSULT", "PRESCRIPTION", "PROCEDURE", "LAB", "COMMUNICATION", "PAYMENT")
MAX_POINTS = 8
SOURCE_LIMIT = 120
PENDING_LABS = ["pending", "ordered", "sample_collected", "processing", "in_progress"]

SYSTEM_PROMPT = " ".join((
    "You are a clinical assistant summarising a dermatology patient record for the treating team.",
    f"Return between 5 and {MAX_POINTS - 1} points.",
    "Each point covers one TREATMENT PHASE, not one visit — consecutive visits for the same"
    " problem belong in a single point.",
    "Order the points oldest first. Consolidate older years aggressively so the count stays within"
    " range however long the history is.",
    "Respond with a JSON array only. Each element must be an object with exactly these keys:",
    '"monthTag" (e.g. "Mar 2024" or "Mar-Aug 2024"), "text" (one factual sentence), "sourceType"'
    " (one of CONSULT, PRESCRIPTION, PROCEDURE, LAB, COMMUNICATION, PAYMENT), and"
    ' "sourceRecordId" (the id of the record the point is anchored to).',
    "Use only ids present in the supplied records. Do not invent data, diagnoses, or advice. No"
    " markdown, no prose outside the JSON array.",
))
