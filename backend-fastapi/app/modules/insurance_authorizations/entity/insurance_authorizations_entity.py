"""Authorisation entities: tables, statuses and list-query config."""

from app.core import insurance_workflow as workflow

PRE_AUTH_TABLE = "pre_authorizations"
DISCHARGE_TABLE = "discharge_authorizations"

PRE_AUTH_NON_TERMINAL = ("DRAFT", "SUBMITTED", "UNDER_REVIEW", "QUERY", "APPROVED",
                         "PARTIALLY_APPROVED")
DISCHARGE_NON_TERMINAL = ("DRAFT", "SUBMITTED", "UNDER_REVIEW", "QUERY")

PRE_AUTH_PAGINATION = workflow.config(
    sortable=("preAuthNumber", "status", "requestedAmount", "approvedAmount", "createdAt"),
    searchable=("preAuthNumber", "diagnosis", "procedure", "patientInsuranceLink.patient.fullName",
                "patientInsuranceLink.patient.patientNumber",
                "patientInsuranceLink.insurer.name"),
    filterable=("status", "patientInsuranceLinkId", "dischargeAuthorizationId", "admissionId"))

DISCHARGE_PAGINATION = workflow.config(
    sortable=("dischargeAuthNumber", "status", "requestedAmount", "approvedAmount", "createdAt"),
    searchable=("dischargeAuthNumber", "billReference", "patientInsuranceLink.patient.fullName",
                "patientInsuranceLink.patient.patientNumber",
                "patientInsuranceLink.insurer.name"),
    filterable=("status", "patientInsuranceLinkId", "preAuthorizationId", "admissionId"))
