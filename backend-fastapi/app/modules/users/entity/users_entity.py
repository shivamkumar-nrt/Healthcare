"""Staff account entity: list-query config, select lists and constants."""

from app.common.pipes.pagination import Config

SEEDED_ADMIN_EMAIL = "admin@klinivate.com"
EMAIL_TAKEN = "Email already exists. Please use a different email address."
CLINICIAN_ROLES = {"doctors", "aesthetic consultant", "therapist", "dermatologist",
                   "aesthetic consultant / counsellor"}
BRANCH_KEYS = ("branchId", "branchIds", "primaryBranchId")

PAGINATION = Config(
    columns={
        "email": "u.email", "isActive": 'u."isActive"', "createdAt": 'u."createdAt"',
        "updatedAt": 'u."updatedAt"', "roleId": 'u."roleId"',
        "profile.firstName": 'p."firstName"', "profile.lastName": 'p."lastName"',
        "profile.designation": "p.designation", "profile.specialization": "p.specialization",
        "profile.department": "p.department", "profile.departmentId": 'p."departmentId"',
        "profile.branchId": 'p."branchId"', "role.name": "r.name",
    },
    sortable=("email", "isActive", "createdAt", "updatedAt", "profile.firstName",
              "profile.lastName", "profile.designation", "profile.specialization",
              "profile.department", "role.name"),
    searchable=("email", "profile.firstName", "profile.lastName", "profile.department",
                "profile.designation", "profile.specialization"),
    default_sort=(("createdAt", "DESC"),),
    filterable={"roleId": ("$eq", "$in"), "isActive": ("$eq",),
                "profile.departmentId": ("$eq",), "profile.branchId": ("$eq",)},
)


# Permission keys: (admin keys, tenant key)
READ = (("admin:user:read",), "tenant:staff:read")
CREATE = (("admin:user:create",), "tenant:staff:create")
UPDATE = (("admin:user:update", "admin:user:edit"), "tenant:staff:update")
DELETE = (("admin:user:delete",), "tenant:staff:delete")

ONBOARDING_ARRAYS = ("deviceCompetencies", "recurringDaysOff", "conditionsTreated",
                     "consultationLanguages")

# Weekly timings
DAYS = ("Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday")
SITTING_NAMES = ("morning", "evening")


# Documents
KINDS = ("profile_photograph", "government_photo_id", "council_certificate", "degree_certificate",
         "training_certificate", "pharmacy_registration_certificate", "digital_signature",
         "indemnity_policy")
MULTIPLE = {"degree_certificate", "training_certificate"}
IMAGE_ONLY = {"profile_photograph", "digital_signature"}
MAX_PER_KIND = 10
MB = 1024 * 1024
IMAGES = {"image/jpeg", "image/png", "image/webp"}
EXTENSIONS = {"image/jpeg": ".jpg", "image/png": ".png", "image/webp": ".webp",
               "application/pdf": ".pdf"}
PREFIX = "/private/"

# safe-upload.util.ts
SAFE_TYPES = IMAGES | {
    "image/gif", "application/pdf", "text/plain", "application/msword",
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    "application/vnd.ms-excel",
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "text/csv"}
SAFE_EXTENSIONS = {"jpg", "jpeg", "png", "webp", "gif", "pdf", "txt", "doc", "docx", "xls",
                    "xlsx", "csv"}
EXECUTABLE = {"js", "mjs", "cjs", "ts", "tsx", "jsx", "exe", "dll", "bat", "cmd", "com", "msi",
               "ps1", "sh", "bash", "zsh", "php", "py", "rb", "pl", "jar", "war", "class",
               "scr", "vbs"}


# Lists
LIST_SOURCE = (
    'users u LEFT JOIN user_profiles p ON p."userId" = u.id AND p."deletedAt" IS NULL'
    ' LEFT JOIN roles r ON r.id = u."roleId" AND r."deletedAt" IS NULL'
    ' LEFT JOIN departments d ON d.id = p."departmentId" AND d."deletedAt" IS NULL'
)

LIST_SELECT = (
    'u.id, u.email, u."isActive", u."isTenantOwner", u."roleId", u."createdAt", u."updatedAt",'
    ' u."lastLoginAt", p.id AS "profileId", p."firstName", p."lastName", p."phoneNumber", p.bio,'
    ' p."jobRole", p.designation, p.specialization, p.department, d.name AS "departmentName",'
    ' p.avatar, p."onboardingStatus", p."onboardingReviewOutcome",'
    ' r.id AS "roleRef", r.name AS "roleName", r.scope::text AS "roleScope"'
)
