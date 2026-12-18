"""Request validation schemas for the eleven insurance masters."""

from app.core import dto as rules
from app.core.insurance import (
    bool_field, date_field, in_field, number_field, text_field, uuid_field,
)
from app.common.pipes.validation import is_email
from app.modules.insurance_masters.entity.insurance_masters_entity import CATEGORIES, CHANNELS, NETWORK_TYPES, SLA_TYPES


def _branch_dto(**more) -> dict:
    return {"branchId": uuid_field("branchId"), **more, "isActive": bool_field("isActive")}


def _code_fields(code: int, name: int) -> dict:
    return {"code": text_field("code", code, 1), "name": text_field("name", name, 1)}


def _contact_fields() -> dict:
    return {
        "contactPerson": text_field("contactPerson", 120, optional=True),
        "email": rules.Field(
            (lambda v: isinstance(v, str) and len(v) <= 160,
             "email must be shorter than or equal to 160 characters"),
            (is_email, "email must be an email"), optional=True),
        "phone": text_field("phone", 30, optional=True),
        "address": text_field("address", 1000, optional=True),
    }


def _effective_fields() -> dict:
    return {key: date_field(key, True) for key in ("effectiveFrom", "effectiveTo")}


CLAIM_TYPE = _branch_dto(**_code_fields(20, 100),
                         description=text_field("description", 1000, optional=True))

HBP_PACKAGE = _branch_dto(
    packageCode=text_field("packageCode", 60, 1),
    packageName=text_field("packageName", 200, 1),
    specialty=text_field("specialty", 100, optional=True),
    procedureCategory=text_field("procedureCategory", 100, optional=True),
    rate=number_field("rate", 0, 9999999999, 2),
    requiresPreAuth=bool_field("requiresPreAuth"),
    expectedStayDays=rules.Field(*rules.integer("expectedStayDays", 0, 365), optional=True),
    description=text_field("description", 2000, optional=True))

PROVIDER_TYPE = _branch_dto(**_code_fields(40, 100),
                            description=text_field("description", 1000, optional=True))

PROVIDER = {
    "branchId": uuid_field("branchId"), "providerTypeId": uuid_field("providerTypeId"),
    **_code_fields(20, 160), **_contact_fields(), "isActive": bool_field("isActive"),
    "integrationStatus": in_field("integrationStatus", ("MANUAL", "MOCK_INTEGRATION"), True),
}

TPA = _branch_dto(**_code_fields(20, 160), **_contact_fields(),
                  city=text_field("city", 80, optional=True))

TPA_MAPPING = _branch_dto(insurerId=uuid_field("insurerId"), tpaId=uuid_field("tpaId"),
                          **_effective_fields(), cashlessSupport=bool_field("cashlessSupport"))

HOSPITAL_MAPPING = _branch_dto(
    insurerId=uuid_field("insurerId"), tpaId=uuid_field("tpaId", True),
    networkType=in_field("networkType", NETWORK_TYPES),
    authorizationChannel=in_field("authorizationChannel", CHANNELS), **_effective_fields())

POLICY = _branch_dto(
    insurerId=uuid_field("insurerId"), policyNumber=text_field("policyNumber", 60, 1),
    planName=text_field("planName", 160, 1),
    policyType=in_field("policyType", ("INDIVIDUAL", "FAMILY", "GROUP", "CORPORATE")),
    startDate=date_field("startDate"), endDate=date_field("endDate"),
    sumInsured=number_field("sumInsured", 0),
    deductible=number_field("deductible", 0, optional=True),
    coPay=number_field("coPay", 0, 100, optional=True))

POLICY_COVERAGE = _branch_dto(
    policyId=uuid_field("policyId"),
    coverageCategory=in_field("coverageCategory", CATEGORIES),
    limitAmount=number_field("limitAmount", 0, optional=True),
    conditions=text_field("conditions", 2000, optional=True))

POLICY_EXCLUSION = _branch_dto(
    policyId=uuid_field("policyId"), exclusionCode=text_field("exclusionCode", 40, 1),
    name=text_field("name", 160, 1),
    description=text_field("description", 2000, optional=True), **_effective_fields())

SLA_RULE = _branch_dto(
    insurerId=uuid_field("insurerId", True), tpaId=uuid_field("tpaId", True),
    transactionType=in_field("transactionType", SLA_TYPES),
    turnaroundHours=number_field("turnaroundHours", 1), **_effective_fields())
