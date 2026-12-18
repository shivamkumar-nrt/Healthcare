"""Patient entity: tables, column lists, list-query config and visit-status constants."""

from app.common.pipes.pagination import Config

NO_CONTACT = "A patient email or phone number is required"
CONSENTS = ("photoConsentRecord", "photoConsentEducation", "photoConsentMarketing",
            "aiAssistConsent", "aiRecordingConsent", "aiDeclined", "intakeDeclarationAccepted")
# Sent keys are trimmed, blank stored as NULL.
BASIC_TEXT = ("gender", "bloodGroup", "address", "city", "state", "pincode", "emergencyContact",
              "emergencyPhone", "relationship", "insuranceProvider", "policyNumber",
              "primaryDoctor", "branch", "notes")
INTAKE_TEXT = ("alternatePhone", "occupation", "referralSource", "concernDetail",
               "concernDuration", "concernAreaAffected", "pastTreatments", "pregnancyStatus")
BASIC_ARRAYS = ("allergies", "medicalHistory", "currentMedications")
VISIT_COLUMNS = ("lastVisit", "totalVisits", "nextAppointment")
SORTABLE = ("patientNumber", "fullName", "email", "phone", "bloodGroup", "status", "createdAt",
            "updatedAt")
SEARCHABLE = ("patientNumber", "fullName", "email", "phone", "primaryDoctor", "branch")
LIST_CONFIG = Config(
    columns={name: f'p."{name}"' for name in (*SORTABLE, *SEARCHABLE, "gender")},
    sortable=SORTABLE,
    searchable=SEARCHABLE,
    default_sort=(("createdAt", "DESC"),),
    filterable={"status": ("$eq",), "gender": ("$eq",), "bloodGroup": ("$eq",)},
)
LINKED = ('patients p JOIN patient_tenant_links link ON link."patientId" = p.id'
          ' AND link."tenantId" = :tenant AND link."deletedAt" IS NULL')
FIND = f'SELECT p.* FROM {LINKED} WHERE p.id = :id AND p."deletedAt" IS NULL'

# Visit statuses used by the detail and the list.
COUNTED = ("in_consultation", "completed")
LAST_VISIT = ("completed",)
UPCOMING = ("scheduled", "confirmed", "checked_in")
ACTIVE = ("scheduled", "confirmed", "checked_in", "in_consultation", "completed")

# Patient documents.
UPLOAD_TYPES = {"image/jpeg", "image/png", "image/webp", "application/pdf"}
DOCUMENT_SELECT = (
    'SELECT d.*, d."documentType"::text AS kind, d.source::text AS origin,'
    ' f."storagePath", f."mimeType", f.size FROM patient_documents d'
    ' LEFT JOIN file_manager_files f ON f.id = d."fileId" AND f."deletedAt" IS NULL'
    ' WHERE d."tenantId" = :t AND d."patientId" = :p AND d."deletedAt" IS NULL'
)
