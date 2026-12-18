"""Insurance queries entity: table, relations, constants and list-query config."""

from app.common.pipes.pagination import Config

TABLE = "insurance_queries"
ENTITY = "insurance_query"
RELATIONS = {"branch": ("branchId", "branches", None)}
LINKED = {"PRE_AUTHORIZATION": ("pre_authorizations", "preAuthNumber"),
          "CASHLESS_CLAIM": ("cashless_claims", "claimNumber"),
          "REIMBURSEMENT_CLAIM": ("reimbursement_claims", "claimNumber")}
LINK_AND_TPA = {"patientInsuranceLink": (
    "patientInsuranceLinkId", "patient_insurance_links",
    {"tpa": ("tpaId", "insurance_tpas", None)})}
NOT_IN_BRANCH = "Selected record does not belong to this branch."
NOT_VIDAL = ("Inbound VINGS query sync is only available for records linked to Vidal Health"
             " (VINGS).")
SORTABLE = ("queryNumber", "priority", "status", "dueDate", "createdAt")
FILTERABLE = ("status", "priority", "entityType", "entityId")
PAGINATION = Config(
    columns={name: f't."{name}"' for name in (*SORTABLE, "queryText", *FILTERABLE)},
    sortable=SORTABLE, searchable=("queryNumber", "queryText"),
    default_sort=(("createdAt", "DESC"),), filterable={name: ("$eq",) for name in FILTERABLE})
