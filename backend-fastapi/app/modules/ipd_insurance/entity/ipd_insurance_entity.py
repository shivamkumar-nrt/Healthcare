"""IPD insurance entity: the insurance documents read for an admission."""

# (table, kind, reference column, requested column, has a settled amount)
DOCUMENTS = (
    ("pre_authorizations", "pre-authorization", "preAuthNumber", "requestedAmount", False),
    ("cashless_claims", "cashless-claim", "claimNumber", "requestedAmount", True),
    ("reimbursement_claims", "reimbursement-claim", "claimNumber", "claimedAmount", True),
    ("discharge_authorizations", "discharge-authorization", "dischargeAuthNumber",
     "requestedAmount", False),
)
