"""Procedure record entity: columns, SELECT list and constants."""

LIVE = '"deletedAt" IS NULL'
NIL_USER = "00000000-0000-0000-0000-000000000000"
INJECTABLE = ("Skin Booster / Mesotherapy", "PRP / GFC / Hair Treatment",
              "Intralesional Injection")

UUIDS = ("id", "tenantId", "patientId", "procedureScheduledCaseId", "appointmentId",
         "branchId", "treatingDoctorId", "performedByStaffId", "assistedByStaffId")
JSON_COLUMNS = ("preFlags", "procedureDetails", "immediateResponse", "postFlags", "consumables",
                "signOffs", "amendments", "equipmentUsed", "screeningFlags")
COLUMNS = (
    "tenantId", "patientId", "procedureScheduledCaseId", "appointmentId", "branchId",
    "recordDate", "treatingDoctorId", "performedByStaffId", "assistedByStaffId",
    "procedureCategory", "diagnosis", "areaTreated", "preNotes", "preFlags", "procedureDetails",
    "immediateResponse", "postNotes", "postFlags", "followUpPlan", "consumables", "status",
    "signOffs", "lockedAt", "amendments", "equipmentUsed", "stockCommittedAt", "concernZones",
    "patientExpectation", "treatmentsTried", "timelineDriver", "fitzpatrickType", "glogauType",
    "attachedReports", "areaFindings", "screeningFlags",
)
SELECT = ", ".join(
    f'"{c}"::text AS "{c}"' if c in UUIDS or c == "recordDate" else f'"{c}"'
    for c in ("id", "createdAt", "updatedAt", "deletedAt", *COLUMNS))
# Copied as sent: an empty one clears the column.
AS_IS = ("procedureScheduledCaseId", "appointmentId", "treatingDoctorId", "performedByStaffId",
         "assistedByStaffId", "diagnosis", "areaTreated", "concernZones", "screeningFlags",
         "preNotes", "preFlags", "procedureDetails", "immediateResponse", "postNotes",
         "postFlags", "followUpPlan", "recordDate", "procedureCategory")
OR_NULL = ("patientExpectation", "treatmentsTried", "timelineDriver", "fitzpatrickType",
           "glogauType", "attachedReports", "areaFindings")
CONSUMABLE_KEYS = ("productName", "qty", "batchNo", "expiry", "openedById", "verifiedById",
                   "consumableId", "unitCost")

# The read-only account of a performed sitting.
PEOPLE_COLUMNS = (("treatingDoctor", "treatingDoctorId"), ("performedBy", "performedByStaffId"),
                  ("assistedBy", "assistedByStaffId"))
RECORD_VIEW = (
    "diagnosis", "areaTreated", "concernZones", "patientExpectation", "treatmentsTried",
    "timelineDriver", "fitzpatrickType", "glogauType", "attachedReports", "areaFindings",
    "screeningFlags", "preNotes", "preFlags", "procedureDetails", "immediateResponse",
    "postNotes", "postFlags", "followUpPlan", "consumables", "equipmentUsed", "signOffs",
)
