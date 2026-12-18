"""Insurance master entity: the `Master` description every CRUD flow runs from, and constants."""

from collections.abc import Callable
from dataclasses import dataclass, field

from app.common.pipes.pagination import Config

BRANCH = {"branch": ("branchId", "branches", None)}
INSURER_TPA = {
    **BRANCH,
    "insurer": ("insurerId", "insurance_providers", None),
    "tpa": ("tpaId", "insurance_tpas", None),
}
POLICY_RELATIONS = {**BRANCH, "policy": ("policyId", "policies", None)}

NETWORK_TYPES = ("NETWORK", "NON_NETWORK", "PREFERRED")
CHANNELS = ("PORTAL", "EMAIL", "PHONE", "API")
CATEGORIES = ("HOSPITALIZATION", "DAYCARE", "OPD", "ICU", "AMBULANCE", "PRE_HOSPITALIZATION",
              "POST_HOSPITALIZATION")
SLA_TYPES = ("ELIGIBILITY", "PRE_AUTHORIZATION", "DISCHARGE_AUTHORIZATION", "CASHLESS_CLAIM",
             "REIMBURSEMENT_CLAIM", "QUERY")


@dataclass(frozen=True)
class Master:
    path: str
    permission: str
    table: str
    entity_type: str
    singular: str  # "Claim type" in "Claim type created successfully"
    plural: str
    missing: str
    fields: dict
    normalize: Callable[[dict], dict]  # DTO -> columns, branch excluded
    sortable: tuple
    searchable: tuple
    default_sort: tuple
    response: Callable[[dict, dict], dict]
    relations: dict = field(default_factory=dict)
    filterable: tuple = ()
    numeric: tuple = ()
    # (conn, tenant, branch, dto, columns) -> raises when a chosen row is not in the branch
    check: Callable | None = None
    # (dto, columns) -> (SQL condition, params, message)
    unique: Callable | None = None
    # (conn, tenant, ids) -> {id: {count name: n}}
    counts: Callable | None = None
    no_counts: dict = field(default_factory=dict)
    joins: str = ""
    join_columns: dict = field(default_factory=dict)
    crash: Callable | None = None  # a DTO the NestJS service throws on, after its checks

    def pagination(self) -> Config:
        columns = {name: f't."{name}"' for name in
                   {*self.sortable, *self.searchable, *self.filterable} if "." not in name}
        columns |= self.join_columns
        return Config(columns=columns, sortable=self.sortable, searchable=self.searchable,
                      default_sort=self.default_sort,
                      filterable={name: ("$eq",) for name in self.filterable})
