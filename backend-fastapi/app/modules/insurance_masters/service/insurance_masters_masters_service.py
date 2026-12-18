"""The eleven insurance masters: what each one validates, normalises, checks and returns."""

from collections.abc import Callable

from sqlalchemy.engine import Connection

from app.core import iso_dates
from app.core.insurance import clean, fixed2, num
from app.common.filters.errors import bad_request
from app.modules.insurance_masters.dto import insurance_masters_dto as fields
from app.modules.insurance_masters.repository import insurance_masters_repository as repo
from app.modules.insurance_masters.entity.insurance_masters_entity import (
    BRANCH, INSURER_TPA, POLICY_RELATIONS, Master,
)


def related_name(entity: dict, relation: str, key: str = "name"):
    related = entity.get(relation)
    return None if related is None else related[key]


def _in_branch(table: str, column: str, message: str) -> Callable:
    def check(conn, tenant_id, branch_id, dto_, columns):
        value = dto_.get(column)
        if not value:
            return
        if not repo.exists_in_branch(conn, table, value, tenant_id, branch_id):
            raise bad_request(message)
    return check


def _all(*checks: Callable) -> Callable:
    def check(*args):
        for one in checks:
            one(*args)
    return check


INSURER_CHECK = _in_branch("insurance_providers", "insurerId",
                           "Selected insurance provider does not belong to this branch.")
TPA_CHECK = _in_branch("insurance_tpas", "tpaId", "Selected TPA does not belong to this branch.")
POLICY_CHECK = _in_branch("policies", "policyId",
                          "Selected policy does not belong to this branch.")


def _counter(*sources: tuple[str, str, str]) -> Callable:
    """sources: (count name, table, foreign key column)."""
    def counts(conn: Connection, tenant_id: str, ids: list) -> dict:
        found = {row_id: {name: 0 for name, _, _ in sources} for row_id in ids}
        for name, table, column in sources:
            for row_id, count in repo.count_by(conn, table, column, tenant_id, ids):
                found[str(row_id)][name] = count
        return found
    return counts


def _code_name_unique(label: str) -> Callable:
    def unique(dto_, columns):
        return ("(UPPER(code) = :code OR LOWER(name) = LOWER(:name))",
                {"code": columns["code"].upper(), "name": columns["name"]},
                f"{label} with this code or name already exists for this branch.")
    return unique


def _named(dto_: dict) -> dict:
    return {"code": dto_["code"].strip().upper(), "name": dto_["name"].strip()}


def _active(dto_: dict, key: str = "isActive") -> bool:
    value = dto_.get(key)
    return True if value is None else value


def _contact(dto_: dict) -> dict:
    return {key: clean(dto_.get(key)) for key in ("contactPerson", "email", "phone", "address")}


def _copy(entity: dict, *keys: str) -> dict:
    return {key: entity[key] for key in keys}


CLAIM_TYPE = Master(
    path="claim-types", permission="claim-type", table="insurance_claim_types",
    entity_type="insurance_claim_type", singular="Claim type", plural="Claim types",
    missing="Claim type not found",
    fields=fields.CLAIM_TYPE,
    normalize=lambda d: {**_named(d), "description": clean(d.get("description")),
                         "isActive": _active(d)},
    sortable=("name", "code", "isActive", "createdAt"),
    searchable=("name", "code", "description"), filterable=("isActive",),
    default_sort=(("name", "ASC"),), relations=BRANCH,
    unique=_code_name_unique("A claim type"),
    response=lambda e, c: _copy(e, "code", "name", "description"),
)


def _hbp_normalize(d: dict) -> dict:
    return {
        "packageCode": d["packageCode"].strip().upper(), "packageName": d["packageName"].strip(),
        "specialty": clean(d.get("specialty")),
        "procedureCategory": clean(d.get("procedureCategory")), "rate": fixed2(d["rate"]),
        "requiresPreAuth": _active(d, "requiresPreAuth"),
        "expectedStayDays": None if d.get("expectedStayDays") is None else int(d["expectedStayDays"]),
        "description": clean(d.get("description")), "isActive": _active(d),
    }


HBP_PACKAGE = Master(
    path="hbp-packages", permission="hbp-package", table="insurance_hbp_packages",
    entity_type="insurance_hbp_package", singular="HBP package", plural="HBP packages",
    missing="HBP package not found",
    fields=fields.HBP_PACKAGE,
    numeric=("rate", "expectedStayDays"),
    normalize=_hbp_normalize,
    sortable=("packageCode", "packageName", "specialty", "rate", "isActive", "createdAt"),
    searchable=("packageCode", "packageName", "specialty"),
    filterable=("isActive", "specialty", "branchId"),
    default_sort=(("packageCode", "ASC"),), relations=BRANCH,
    unique=lambda d, c: ('UPPER("packageCode") = :code', {"code": c["packageCode"].upper()},
                         "An HBP package with this code already exists for this branch."),
    response=lambda e, c: {
        **_copy(e, "packageCode", "packageName", "specialty", "procedureCategory",
                "requiresPreAuth", "expectedStayDays", "description"),
        "rate": num(e["rate"])},
)

PROVIDER_TYPE = Master(
    path="provider-types", permission="provider-type", table="insurance_provider_types",
    entity_type="insurance_provider_type", singular="Insurance provider type",
    plural="Insurance provider types", missing="Insurance provider type not found",
    fields=fields.PROVIDER_TYPE,
    normalize=CLAIM_TYPE.normalize,
    sortable=("name", "code", "isActive", "createdAt"),
    searchable=("name", "code", "description"), filterable=("isActive",),
    default_sort=(("name", "ASC"),), relations=BRANCH,
    unique=_code_name_unique("An insurance provider type"),
    counts=_counter(("providerCount", "insurance_providers", "providerTypeId")),
    no_counts={"providerCount": 0},
    response=lambda e, c: {**_copy(e, "code", "name", "description"), **c},
)

PROVIDER = Master(
    path="providers", permission="provider", table="insurance_providers",
    entity_type="insurance_provider", singular="Insurance provider",
    plural="Insurance providers", missing="Insurance provider not found",
    fields=fields.PROVIDER,
    normalize=lambda d: {
        "providerTypeId": d["providerTypeId"], **_named(d), **_contact(d),
        "isActive": _active(d), "integrationStatus": d.get("integrationStatus") or "MANUAL"},
    sortable=("name", "code", "isActive", "createdAt"),
    searchable=("name", "code", "contactPerson", "email", "phone"),
    filterable=("isActive", "providerTypeId"), default_sort=(("name", "ASC"),),
    relations={**BRANCH, "providerType": ("providerTypeId", "insurance_provider_types", None)},
    check=_in_branch("insurance_provider_types", "providerTypeId",
                     "Selected provider type does not belong to this branch."),
    unique=_code_name_unique("An insurance provider"),
    counts=_counter(("policyCount", "policies", "insurerId"),
                    ("mappingCount", "insurance_tpa_mappings", "insurerId"),
                    ("hospitalMappingCount", "hospital_insurance_mappings", "insurerId")),
    no_counts={"policyCount": 0, "mappingCount": 0, "hospitalMappingCount": 0},
    response=lambda e, c: {
        **_copy(e, "providerTypeId", "code", "name", "contactPerson", "email", "phone",
                "address", "integrationStatus"),
        "providerTypeName": related_name(e, "providerType"), **c},
)

TPA = Master(
    path="tpas", permission="tpa", table="insurance_tpas", entity_type="insurance_tpa",
    singular="TPA", plural="TPAs", missing="TPA not found",
    fields=fields.TPA,
    normalize=lambda d: {**_named(d), **_contact(d), "city": clean(d.get("city")),
                         "isActive": _active(d)},
    sortable=("name", "code", "city", "isActive", "createdAt"),
    searchable=("name", "code", "contactPerson", "email", "phone", "city"),
    filterable=("isActive",), default_sort=(("name", "ASC"),), relations=BRANCH,
    unique=_code_name_unique("A TPA"),
    counts=_counter(("mappingCount", "insurance_tpa_mappings", "tpaId")),
    no_counts={"mappingCount": 0},
    response=lambda e, c: {
        **_copy(e, "code", "name", "contactPerson", "email", "phone", "address", "city"), **c},
)



def _effective(d: dict) -> dict:
    return {"effectiveFrom": d.get("effectiveFrom") or None,
            "effectiveTo": d.get("effectiveTo") or None}


def _pair(e: dict) -> dict:
    return {**_copy(e, "insurerId", "tpaId"), "insurerName": related_name(e, "insurer"),
            "tpaName": related_name(e, "tpa")}


def _mapping_unique(d, c):
    condition = '"insurerId" = :insurer AND "tpaId" = :tpa'
    return (condition, {"insurer": d["insurerId"], "tpa": d["tpaId"]},
            "A mapping between this insurer and TPA already exists for this branch.")


TPA_MAPPING = Master(
    path="tpa-mappings", permission="tpa-mapping", table="insurance_tpa_mappings",
    entity_type="insurance_tpa_mapping", singular="Insurance-TPA mapping",
    plural="Insurance-TPA mappings", missing="Insurance-TPA mapping not found",
    fields=fields.TPA_MAPPING,
    normalize=lambda d: {
        "insurerId": d["insurerId"], "tpaId": d["tpaId"], **_effective(d),
        "cashlessSupport": _active(d, "cashlessSupport"), "isActive": _active(d)},
    sortable=("effectiveFrom", "effectiveTo", "isActive", "createdAt"),
    searchable=("insurer.name", "insurer.code", "tpa.name", "tpa.code"),
    filterable=("insurerId", "tpaId", "isActive"), default_sort=(("createdAt", "DESC"),),
    relations=INSURER_TPA, check=_all(INSURER_CHECK, TPA_CHECK), unique=_mapping_unique,
    joins=(' LEFT JOIN insurance_providers i ON i.id = t."insurerId" AND i."deletedAt" IS NULL'
           ' LEFT JOIN insurance_tpas p ON p.id = t."tpaId" AND p."deletedAt" IS NULL'),
    join_columns={"insurer.name": "i.name", "insurer.code": "i.code",
                  "tpa.name": "p.name", "tpa.code": "p.code"},
    response=lambda e, c: {
        **_pair(e), **_copy(e, "effectiveFrom", "effectiveTo", "cashlessSupport")},
)


def _hospital_unique(d, c):
    params = {"insurer": d["insurerId"]}
    condition = '"insurerId" = :insurer AND "tpaId" IS NULL'
    if d.get("tpaId"):
        condition = '"insurerId" = :insurer AND "tpaId" = :tpa'
        params["tpa"] = d["tpaId"]
    return (condition, params,
            "A mapping for this insurer (and TPA) already exists for this branch.")



HOSPITAL_MAPPING = Master(
    path="hospital-mappings", permission="hospital-mapping",
    table="hospital_insurance_mappings", entity_type="hospital_insurance_mapping",
    singular="Hospital-insurance mapping", plural="Hospital-insurance mappings",
    missing="Hospital-insurance mapping not found",
    fields=fields.HOSPITAL_MAPPING,
    normalize=lambda d: {
        "insurerId": d["insurerId"], "tpaId": d.get("tpaId"), "networkType": d["networkType"],
        "authorizationChannel": d["authorizationChannel"], **_effective(d), "isActive": _active(d)},
    sortable=("networkType", "authorizationChannel", "effectiveFrom", "effectiveTo", "isActive",
              "createdAt"),
    searchable=(), filterable=("insurerId", "tpaId", "networkType", "isActive"),
    default_sort=(("createdAt", "DESC"),), relations=INSURER_TPA,
    check=_all(INSURER_CHECK, TPA_CHECK), unique=_hospital_unique,
    response=lambda e, c: {
        **_pair(e),
        **_copy(e, "networkType", "authorizationChannel", "effectiveFrom", "effectiveTo")},
)


def _policy_check(conn, tenant_id, branch_id, d, columns):
    INSURER_CHECK(conn, tenant_id, branch_id, d, columns)
    start, end = iso_dates.parse(d["startDate"]), iso_dates.parse(d["endDate"])
    if start and end and start >= end:
        raise bad_request("Policy end date must be after the start date.")


def _policy_normalize(d: dict) -> dict:
    return {
        "insurerId": d["insurerId"], "policyNumber": d["policyNumber"].strip(),
        "planName": d["planName"].strip(), "policyType": d["policyType"],
        "startDate": d["startDate"], "endDate": d["endDate"],
        "sumInsured": fixed2(d["sumInsured"]), "deductible": fixed2(d.get("deductible")),
        "coPay": fixed2(d.get("coPay")), "isActive": _active(d),
    }


POLICY = Master(
    path="policies", permission="policy", table="policies", entity_type="policy",
    singular="Policy", plural="Policies", missing="Policy not found",
    fields=fields.POLICY,
    numeric=("sumInsured", "deductible", "coPay"),
    normalize=_policy_normalize,
    sortable=("policyNumber", "planName", "policyType", "startDate", "endDate", "isActive",
              "createdAt"),
    searchable=("policyNumber", "planName"),
    filterable=("insurerId", "policyType", "isActive"), default_sort=(("createdAt", "DESC"),),
    relations={**BRANCH, "insurer": (
        "insurerId", "insurance_providers",
        {"providerType": ("providerTypeId", "insurance_provider_types", None)})},
    check=_policy_check,
    # The number is compared as it was typed, though it is stored trimmed.
    unique=lambda d, c: ('"policyNumber" = :number', {"number": d["policyNumber"]},
                         "A policy with this policy number already exists for this branch."),
    counts=_counter(("coverageCount", "policy_coverages", "policyId"),
                    ("exclusionCount", "policy_exclusions", "policyId")),
    no_counts={"coverageCount": 0, "exclusionCount": 0},
    response=lambda e, c: {
        **_copy(e, "insurerId", "policyNumber", "planName", "policyType", "startDate", "endDate"),
        "insurerName": related_name(e, "insurer"), "insurerCode": related_name(e, "insurer", "code"),
        "insurerProviderTypeCode": (
            related_name(e["insurer"], "providerType", "code") if e["insurer"] else None),
        "sumInsured": num(e["sumInsured"]), "deductible": num(e["deductible"]),
        "coPay": num(e["coPay"]), **c},
)


POLICY_COVERAGE = Master(
    path="policy-coverages", permission="policy-coverage", table="policy_coverages",
    entity_type="policy_coverage", singular="Policy coverage rule",
    plural="Policy coverage rules", missing="Policy coverage rule not found",
    fields=fields.POLICY_COVERAGE,
    numeric=("limitAmount",),
    normalize=lambda d: {
        "policyId": d["policyId"], "coverageCategory": d["coverageCategory"],
        "limitAmount": fixed2(d.get("limitAmount")), "conditions": clean(d.get("conditions")),
        "isActive": _active(d)},
    sortable=("coverageCategory", "limitAmount", "isActive", "createdAt"),
    searchable=(), filterable=("policyId", "coverageCategory", "isActive"),
    default_sort=(("createdAt", "DESC"),), relations=POLICY_RELATIONS, check=POLICY_CHECK,
    unique=lambda d, c: (
        '"policyId" = :policy AND "coverageCategory" = :category',
        {"policy": d["policyId"], "category": d["coverageCategory"]},
        "A coverage rule for this category already exists on this policy."),
    # `limitAmount: null` passes validation, then NestJS calls null.toFixed.
    crash=lambda d: "limitAmount" in d and d["limitAmount"] is None,
    response=lambda e, c: {
        **_copy(e, "policyId", "coverageCategory", "conditions"),
        "policyNumber": related_name(e, "policy", "policyNumber"), "limitAmount": num(e["limitAmount"])},
)

POLICY_EXCLUSION = Master(
    path="policy-exclusions", permission="policy-exclusion", table="policy_exclusions",
    entity_type="policy_exclusion", singular="Policy exclusion", plural="Policy exclusions",
    missing="Policy exclusion not found",
    fields=fields.POLICY_EXCLUSION,
    normalize=lambda d: {
        "policyId": d["policyId"], "exclusionCode": d["exclusionCode"].strip(),
        "name": d["name"].strip(), "description": clean(d.get("description")), **_effective(d),
        "isActive": _active(d)},
    sortable=("exclusionCode", "name", "isActive", "createdAt"),
    searchable=("exclusionCode", "name", "description"), filterable=("policyId", "isActive"),
    default_sort=(("createdAt", "DESC"),), relations=POLICY_RELATIONS, check=POLICY_CHECK,
    unique=lambda d, c: (
        '"policyId" = :policy AND "exclusionCode" = :code',
        {"policy": d["policyId"], "code": d["exclusionCode"]},
        "An exclusion with this code already exists on this policy."),
    response=lambda e, c: {
        **_copy(e, "policyId", "exclusionCode", "name", "description", "effectiveFrom",
                "effectiveTo"),
        "policyNumber": related_name(e, "policy", "policyNumber")},
)


SLA_RULE = Master(
    path="sla-rules", permission="sla-rule", table="insurance_sla_rules",
    entity_type="insurance_sla_rule", singular="SLA rule", plural="SLA rules",
    missing="SLA rule not found",
    fields=fields.SLA_RULE,
    numeric=("turnaroundHours",),
    normalize=lambda d: {
        "insurerId": d.get("insurerId"), "tpaId": d.get("tpaId"),
        "transactionType": d["transactionType"], "turnaroundHours": d["turnaroundHours"],
        **_effective(d), "isActive": _active(d)},
    sortable=("transactionType", "turnaroundHours", "isActive", "createdAt"),
    searchable=(), filterable=("insurerId", "tpaId", "transactionType", "isActive"),
    default_sort=(("createdAt", "DESC"),), relations=INSURER_TPA,
    check=_all(INSURER_CHECK, TPA_CHECK),
    response=lambda e, c: {
        **_pair(e),
        **_copy(e, "transactionType", "turnaroundHours", "effectiveFrom", "effectiveTo")},
)

MASTERS = (CLAIM_TYPE, HBP_PACKAGE, PROVIDER_TYPE, PROVIDER, TPA, TPA_MAPPING, HOSPITAL_MAPPING,
           POLICY, POLICY_COVERAGE, POLICY_EXCLUSION, SLA_RULE)
