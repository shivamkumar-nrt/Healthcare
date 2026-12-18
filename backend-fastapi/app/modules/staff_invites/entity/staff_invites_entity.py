"""Staff invite constants: document rules, onboarding profile keys, role names, link lifetime."""

# --- invite links
TTL_HOURS = 72
INVALID_LINK = ("This onboarding link is invalid or has expired. Ask your clinic administrator"
                " to send a new one.")
POLICY_KEYS = ("minPasswordLength", "requireUppercase", "requireLowercase", "requireNumbers",
               "requireSpecialChars", "allowedSpecialChars")
# What a member may say about themselves, and nothing else.
SELF_FIELDS = ("fullName", "phoneNumber", "departmentId", "specialization",
               "emergencyContactName", "emergencyContactPhone", "emergencyContactRelation")
CLINIC_SETS = ("reportsToUserId", "employeeCode", "dateOfJoining", "onboardingStatus")

# --- members
DIRECTORS = ("director", "owner super admin", "tenant admin")
DUPLICATE_EMAIL = "Email already exists. Please use a different email address."

# --- documents
KINDS = ("profile_photograph", "government_photo_id", "council_certificate",
         "degree_certificate", "training_certificate", "pharmacy_registration_certificate",
         "digital_signature", "indemnity_policy")
MULTIPLE = ("degree_certificate", "training_certificate")
MAX_PER_KIND = 10
IMAGE_ONLY = ("profile_photograph", "digital_signature")
IMAGE_TYPES = ("image/jpeg", "image/png", "image/webp")
DOCUMENT_TYPES = (*IMAGE_TYPES, "application/pdf")
MB = 1024 * 1024
MAX_UPLOAD = 10 * MB

EXTENSIONS = ("jpg", "jpeg", "png", "webp", "gif", "pdf", "txt", "doc", "docx", "xls", "xlsx",
               "csv")
EXECUTABLE = ("js", "mjs", "cjs", "ts", "tsx", "jsx", "exe", "dll", "bat", "cmd", "com", "msi",
              "ps1", "sh", "bash", "zsh", "php", "py", "rb", "pl", "jar", "war", "class", "scr",
              "vbs")
MIME_TYPES = (*DOCUMENT_TYPES, "image/gif", "text/plain", "application/msword",
              "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
              "application/vnd.ms-excel",
              "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "text/csv")

DOCUMENT_SELECT = (
    'SELECT d.id, d.kind, d."createdAt", d."isVerified", d."fileId", f.name,'
    ' f."mimeType", f.size, f."storagePath" FROM staff_documents d'
    ' LEFT JOIN file_manager_files f ON f.id = d."fileId" AND f."deletedAt" IS NULL'
    ' WHERE d."tenantId" = :tenant AND d."userId" = :user AND d."deletedAt" IS NULL')

# --- onboarding profile keys
DIRECT = ("gender", "dateOfBirth", "staffCategory", "employmentType", "dateOfJoining",
          "indemnityValidTill")
TRIMMED = ("displayName", "employeeCode", "indemnityInsurer", "professionalHeadline",
           "profileSummary", "publications", "awards", "declarationSignedName")
FLAGS = ("acceptingOnlineBookings", "acceptingNewPatients", "teleconsultationEnabled",
         "leaveNoticeDays")
TAGS = ("deviceCompetencies", "recurringDaysOff", "conditionsTreated", "consultationLanguages")
EXEMPT = (None, "0.00", "exempt")
