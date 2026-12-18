"""Insurance claim register constants, statuses and pagination config."""

from app.common.pipes.pagination import Config

ENTITY = "insurance_claim"
MAX_DOCUMENT_BYTES = 10 * 1024 * 1024
DOCUMENT_TYPES = ("discharge_summary", "final_bill", "investigation_report", "prescription",
                  "policy_copy", "id_proof", "pre_authorization", "query_response", "other")
TRANSITIONS = {
    "draft": ("submitted",),
    "submitted": ("under_review", "query_raised", "approved", "partially_approved", "rejected"),
    "under_review": ("query_raised", "approved", "partially_approved", "rejected"),
    "query_raised": ("submitted", "under_review", "rejected"),
    "approved": ("settled",),
    "partially_approved": ("settled",),
    "rejected": (),
    "settled": (),
}
EDITABLE = ("draft", "query_raised")
STATUS_LABELS = {
    "draft": "Draft", "submitted": "Submitted", "under_review": "Under Review",
    "query_raised": "Query Raised", "approved": "Approved",
    "partially_approved": "Partially Approved", "rejected": "Rejected", "settled": "Settled",
}
SIGNATURES = {
    "application/pdf": (("pdf",), ((0, b"%PDF"),)),
    "image/jpeg": (("jpg", "jpeg"), ((0, b"\xff\xd8\xff"),)),
    "image/png": (("png",), ((0, b"\x89PNG\r\n\x1a\n"),)),
    "image/webp": (("webp",), ((0, b"RIFF"), (8, b"WEBP"))),
}
INSTANTS = ("submittedAt", "decidedAt", "settledAt", "createdAt", "updatedAt")

SORTABLE = ("claimNumber", "status", "claimType", "claimedAmount", "approvedAmount",
            "insurerName", "submittedAt", "createdAt", "updatedAt")
SEARCHABLE = ("claimNumber", "insurerName", "tpaName", "policyNumber", "patient.fullName",
              "patient.patientNumber")
COLUMNS = {name: f't."{name}"' for name in
            (*SORTABLE, "tpaName", "policyNumber", "tenantId", "patientId")}
PAGINATION = Config(
    columns={**COLUMNS, "patient.fullName": 'p."fullName"',
             "patient.patientNumber": 'p."patientNumber"',
             # The column is naive UTC; as an instant it compares rightly with a zoned filter.
             "createdAt": "(t.\"createdAt\" AT TIME ZONE 'UTC')"},
    sortable=SORTABLE, searchable=SEARCHABLE, default_sort=(("createdAt", "DESC"),),
    filterable={"tenantId": ("$eq",), "status": ("$eq", "$in"), "claimType": ("$eq",),
                "patientId": ("$eq",), "createdAt": ("$gte", "$lte", "$btw"),
                "submittedAt": ("$gte", "$lte", "$btw")})
