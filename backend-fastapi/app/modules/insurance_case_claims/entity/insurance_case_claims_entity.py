"""Cashless and reimbursement claim tables, relations and pagination config."""

from app.core import insurance_workflow as workflow

CASHLESS_TABLE = "cashless_claims"
CASHLESS_ENTITY = "cashless_claim"
CASHLESS_RELATIONS = {
    "admission": ("admissionId", "ipd_admissions", None),
    "branch": ("branchId", "branches", None),
    "patientInsuranceLink": workflow.LINK_RELATION,
    "preAuthorization": ("preAuthorizationId", "pre_authorizations", None),
    "dischargeAuthorization": ("dischargeAuthorizationId", "discharge_authorizations", None)}
CASHLESS_PAGINATION = workflow.config(
    sortable=("claimNumber", "status", "requestedAmount", "approvedAmount", "settledAmount",
              "createdAt"),
    searchable=("claimNumber", "diagnosis"),
    filterable=("status", "patientInsuranceLinkId", "dischargeAuthorizationId", "admissionId"))

REIMBURSEMENT_TABLE = "reimbursement_claims"
REIMBURSEMENT_ENTITY = "reimbursement_claim"
REIMBURSEMENT_RELATIONS = {
    "admission": ("admissionId", "ipd_admissions", None),
    "branch": ("branchId", "branches", None),
    "patientInsuranceLink": workflow.LINK_RELATION}
REIMBURSEMENT_PAGINATION = workflow.config(
    sortable=("claimNumber", "status", "treatmentDate", "billAmount", "claimedAmount",
              "approvedAmount", "settledAmount", "createdAt"),
    searchable=("claimNumber", "diagnosis", "billReference"),
    filterable=("status", "patientInsuranceLinkId", "dischargeAuthorizationId", "admissionId"))
