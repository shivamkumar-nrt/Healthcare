"""Insurance settlements entity: tables, relations and list-query config."""

from app.common.pipes.pagination import Config

# claim_settlements
SETTLEMENT_TABLE = "claim_settlements"
SETTLEMENT_ENTITY = "claim_settlement"
SETTLEMENT_BRANCH = {"branch": ("branchId", "branches", None)}
SETTLEMENT_SORTABLE = ("settlementNumber", "status", "claimedAmount", "approvedAmount",
                       "settledAmount", "settlementDate", "createdAt")
SETTLEMENT_FILTERABLE = ("status", "claimType", "claimId")
SETTLEMENT_PAGINATION = Config(
    columns={name: f't."{name}"'
             for name in (*SETTLEMENT_SORTABLE, "paymentReference", *SETTLEMENT_FILTERABLE)},
    sortable=SETTLEMENT_SORTABLE, searchable=("settlementNumber", "paymentReference"),
    default_sort=(("createdAt", "DESC"),),
    filterable={name: ("$eq",) for name in SETTLEMENT_FILTERABLE})

# payment_reconciliations
RECONCILIATION_TABLE = "payment_reconciliations"
RECONCILIATION_ENTITY = "payment_reconciliation"
RECONCILIATION_RELATIONS = {"branch": ("branchId", "branches", None),
                            "settlement": ("settlementId", "claim_settlements", None)}
RECONCILIATION_SORTABLE = ("reconciliationNumber", "status", "expectedAmount", "receivedAmount",
                           "variance", "reconciliationDate", "createdAt")
RECONCILIATION_FILTERABLE = ("status", "settlementId")
RECONCILIATION_PAGINATION = Config(
    columns={name: f't."{name}"' for name in (*RECONCILIATION_SORTABLE, "bankReference",
                                              *RECONCILIATION_FILTERABLE)},
    sortable=RECONCILIATION_SORTABLE, searchable=("reconciliationNumber", "bankReference"),
    default_sort=(("createdAt", "DESC"),),
    filterable={name: ("$eq",) for name in RECONCILIATION_FILTERABLE})

# Shared with the claim screens
CLAIM_TABLES = {"CASHLESS_CLAIM": "cashless_claims",
                "REIMBURSEMENT_CLAIM": "reimbursement_claims"}
NOT_LINKED = {"claimReference": None, "patientName": None, "insurerName": None}
