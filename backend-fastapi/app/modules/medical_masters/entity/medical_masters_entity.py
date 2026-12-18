"""Medical masters entity: tables, column lists, resources and list-query config."""

from app.common.pipes.pagination import Config

PERMISSION_PREFIX = "tenant:medical-masters."

# resource -> permission feature; symptom locations and durations share Symptoms.
FEATURES = {
    "diagnoses": "diagnoses", "chief-complaints": "chief-complaints", "symptoms": "symptoms",
    "symptom-locations": "symptoms", "symptom-durations": "symptoms", "allergies": "allergies",
    "pre-op-checklists": "pre-op-checklists", "post-op-instructions": "post-op-instructions",
}

# resource -> (activity kind, table suffix)
NAMED = {
    "chief-complaints": ("chief-complaint", "chief_complaint"),
    "symptoms": ("symptom", "symptom"),
    "symptom-locations": ("symptom-location", "symptom_location"),
    "symptom-durations": ("symptom-duration", "symptom_duration"),
    "allergies": ("allergy", "allergy"),
    "pre-op-checklists": ("pre-op-checklist", "pre_op_checklist"),
    "post-op-instructions": ("post-op-instruction", "post_op_instruction"),
}
RESOURCES = ("diagnoses", *NAMED)

DIAGNOSIS_COLUMNS = ("id", "code", "description", "category", "signs", "severeByDefinition",
                     "source", "isActive", "createdAt", "updatedAt")
VIEW_SELECT = ", ".join(f'd."{c}"' for c in DIAGNOSIS_COLUMNS)
# A clinic's own code hides the system entry that shares it.
VISIBLE = (
    '(d."tenantId" = :tenant OR d."tenantId" IS NULL)',
    '(d."tenantId" = :tenant OR NOT EXISTS (SELECT 1 FROM tenant_diagnosis_master own'
    ' WHERE own."tenantId" = :tenant AND own."deletedAt" IS NULL'
    " AND LOWER(own.code) = LOWER(d.code)))",
)
DIAGNOSIS_PAGINATION = Config(
    columns={c: f'd."{c}"' for c in DIAGNOSIS_COLUMNS},
    sortable=("code", "description", "source", "isActive", "createdAt", "updatedAt"),
    searchable=("code", "description"),
    filterable={"source": ("$eq", "$in"), "isActive": ("$eq",)},
    default_sort=(("description", "ASC"),),
)
OWN_DIAGNOSIS = ('id, code, description, category, signs, "severeByDefinition", "isActive",'
                 ' "createdAt", "updatedAt"')
NAMED_COLUMNS = 'id, name, description, "isActive", "createdAt", "updatedAt"'
LIVE = '"deletedAt" IS NULL'
PUNCTUATION = " _-,;:!?.'\"()[]{}@*/\\&#%`^+<=>|~$"
