"""Prescription template constants, selects and pagination config."""

from app.common.pipes.pagination import Config

MAX_TEMPLATES_PER_DOCTOR = 200
ITEM_FIELDS = ("type", "dosage", "frequency", "timing", "duration", "startFrom", "instructions")
SELECT = ('t.id, t.name, t."doctorId", t."isActive", t.diagnoses, t.items,'
          ' t."generalInstructions", t."lastUsedAt", t."createdAt", t."updatedAt",'
          ' u.email, p."firstName", p."lastName"')
SOURCE = ('prescription_templates t'
          ' LEFT JOIN users u ON u.id = t."doctorId" AND u."deletedAt" IS NULL'
          ' LEFT JOIN user_profiles p ON p."userId" = u.id AND p."deletedAt" IS NULL')
SCOPED = 't."tenantId" = :tenant AND t."deletedAt" IS NULL'
VISIBLE = '(t."doctorId" = :doctor OR t."doctorId" IS NULL)'
PAGINATION = Config(
    columns={c: f't."{c}"' for c in ("name", "isActive", "createdAt", "updatedAt", "doctorId")},
    sortable=("name", "isActive", "createdAt", "updatedAt"),
    searchable=(),
    filterable={"isActive": ("$eq",), "doctorId": ("$eq", "$null")},
    default_sort=(("name", "ASC"),),
)
