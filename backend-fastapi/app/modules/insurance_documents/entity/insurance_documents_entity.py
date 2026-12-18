"""Insurance document entity: table mapping, linked record types and list-query config."""

from app.common.pipes.pagination import Config

TABLE = "insurance_documents"
ENTITY = "insurance_document"
RELATIONS = {"branch": ("branchId", "branches", None)}
# record type -> (table, column shown as its reference, columns VINGS knows it by, fallback code)
LINKED = {
    "PATIENT_INSURANCE_LINK": (
        "patient_insurance_links", "memberId", ("policyNumberSnapshot", "memberId"), "PIL"),
    "PRE_AUTHORIZATION": ("pre_authorizations", "preAuthNumber", ("preAuthNumber",), "PA"),
    "DISCHARGE_AUTHORIZATION": (
        "discharge_authorizations", "dischargeAuthNumber", ("dischargeAuthNumber",), "DA"),
    "CASHLESS_CLAIM": (
        "cashless_claims", "claimNumber", ("settlementReference", "claimNumber"), "CLM"),
    "REIMBURSEMENT_CLAIM": ("reimbursement_claims", "claimNumber", (), None),
}
DOCUMENT_TYPES = ("INSURANCE_CARD", "MEDICAL_REPORT", "PRESCRIPTION", "INVESTIGATION_REPORT",
                  "DISCHARGE_SUMMARY", "BILL", "OTHER")
SORTABLE = ("fileName", "documentType", "verificationStatus", "fileSize", "createdAt")
FILTERABLE = ("entityType", "entityId", "documentType", "verificationStatus")
PAGINATION = Config(
    columns={name: f't."{name}"' for name in (*SORTABLE, *FILTERABLE)},
    sortable=SORTABLE, searchable=("fileName",),
    default_sort=(("createdAt", "DESC"),), filterable={name: ("$eq",) for name in FILTERABLE})
FORM_FIELDS = ("branchId", "entityType", "entityId", "documentType")
