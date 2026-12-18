"""Settings shared by consultation services and procedures.
Port of common/service-catalogue and tax-rates/apply-master-tax.ts."""

import re

from sqlalchemy import text
from sqlalchemy.engine import Connection

from app.core.dto import (
    Field,
    boolean,
    number,
    object_list,
    one_of,
    string,
    uuid_list,
    uuid_value,
)
from app.common.filters.errors import bad_request, not_found

BENEFICIARIES = ("Referring Doctor", "Performing Doctor", "Therapist", "Reception")
BASES = ("% of case net income", "% of NCAC", "Work points / sitting", "Fixed amount / sitting")
BOOKING_PATHS = ("direct", "consultation_first")
TAX_TREATMENTS = ("exempt", "taxable")
_HEX = re.compile(r"#?[0-9a-fA-F]{6}")

KEYS = ("calendarColor", "isInjectable", "branchIds", "branchPrices", "eligibleStaffIds",
        "defaultPerformerId", "supervisionRequired", "incentives", "consumablesCost",
        "isOnlineBookable", "bookingPath", "showBodyAreaSelector", "taxTreatment", "sacCode",
        "priceIncludesGst")
DEFAULTS = {
    "calendarColor": None, "isInjectable": False, "branchIds": [], "branchPrices": [],
    "eligibleStaffIds": [], "defaultPerformerId": None, "supervisionRequired": False,
    "incentives": [], "consumablesCost": "0.00", "isOnlineBookable": False,
    "bookingPath": "direct", "showBodyAreaSelector": False, "taxTreatment": "taxable",
    "sacCode": None, "priceIncludesGst": False,
}


def _optional(*rules, **kwargs) -> Field:
    return Field(*rules, optional=True, **kwargs)


FIELDS = {
    "calendarColor": _optional(
        (lambda v: isinstance(v, str) and bool(_HEX.fullmatch(v)),
         "calendarColor must be a six-digit hex colour."),
        (lambda v: isinstance(v, str), "calendarColor must be a string"),
    ),
    "isInjectable": _optional(*boolean("isInjectable")),
    "branchIds": _optional(*uuid_list("branchIds", 100)),
    "branchPrices": _optional(*object_list("branchPrices", 100), items={
        "branchId": Field(*uuid_value("branchId")),
        "price": Field(*number("price", 0, 99999999)),
    }),
    "eligibleStaffIds": _optional(*uuid_list("eligibleStaffIds", 200)),
    "defaultPerformerId": _optional(*uuid_value("defaultPerformerId")),
    "supervisionRequired": _optional(*boolean("supervisionRequired")),
    "incentives": _optional(*object_list("incentives", 20), items={
        "beneficiary": Field(*one_of("beneficiary", BENEFICIARIES)),
        "basis": Field(*one_of("basis", BASES)),
        "value": Field(*number("value", 0, 99999999)),
    }),
    "consumablesCost": _optional(*number("consumablesCost", 0, 99999999)),
    "isOnlineBookable": _optional(*boolean("isOnlineBookable")),
    "bookingPath": _optional(*one_of("bookingPath", BOOKING_PATHS)),
    "showBodyAreaSelector": _optional(*boolean("showBodyAreaSelector")),
    "taxTreatment": _optional(*one_of("taxTreatment", TAX_TREATMENTS)),
    "sacCode": _optional(*string("sacCode", 20)),
    "priceIncludesGst": _optional(*boolean("priceIncludesGst")),
}


def money(value) -> str:
    return f"{float(value or 0):.2f}"


def plain_number(value):
    """A JSON number as JavaScript writes it: 1500, not 1500.0."""
    value = float(value or 0)
    return int(value) if value.is_integer() else value


def _ids(values) -> list[str]:
    if not isinstance(values, list):
        return []
    return list(dict.fromkeys(v.strip() for v in values if isinstance(v, str) and v.strip()))


def read(row) -> dict:
    """Stored columns in the shape every response shows them."""
    result = {key: row[key] for key in KEYS}
    result["branchPrices"] = [{**p, "price": plain_number(p.get("price"))}
                              for p in row["branchPrices"] or []]
    result["incentives"] = [{**i, "value": plain_number(i.get("value"))}
                            for i in row["incentives"] or []]
    result["consumablesCost"] = money(row["consumablesCost"])
    result["defaultPerformerId"] = (
        str(row["defaultPerformerId"]) if row["defaultPerformerId"] else None
    )
    return result


def normalize(dto: dict, current: dict | None = None) -> dict:
    """What to store: what was sent, merged over what is there."""
    old = current or DEFAULTS

    def pick(key):
        return old[key] if dto.get(key) is None else dto[key]

    branches = _ids(dto["branchIds"]) if "branchIds" in dto else old["branchIds"]
    staff = _ids(dto["eligibleStaffIds"]) if "eligibleStaffIds" in dto else old["eligibleStaffIds"]
    # An explicit null list fails here with a 500, as it does in NestJS.
    prices = [
        {"branchId": (p.get("branchId") or "").strip(), "price": plain_number(p.get("price"))}
        for p in (dto["branchPrices"] if "branchPrices" in dto else old["branchPrices"])
    ]
    incentives = [
        {"beneficiary": i.get("beneficiary"), "basis": i.get("basis"),
         "value": plain_number(i.get("value"))}
        for i in (dto["incentives"] if "incentives" in dto else old["incentives"])
    ]
    online = pick("isOnlineBookable")
    performer = (
        (dto["defaultPerformerId"] or "").strip() or None
        if "defaultPerformerId" in dto else old["defaultPerformerId"]
    )
    color = old["calendarColor"]
    if "calendarColor" in dto:
        trimmed = (dto["calendarColor"] or "").strip()
        color = f"#{trimmed.replace('#', '', 1).upper()}" if _HEX.fullmatch(trimmed) else None
    return {
        "calendarColor": color,
        "isInjectable": pick("isInjectable"),
        "branchIds": branches,
        "branchPrices": [p for p in prices if p["branchId"] and p["branchId"] in branches],
        "eligibleStaffIds": staff,
        "defaultPerformerId": performer if performer in staff else None,
        "supervisionRequired": pick("supervisionRequired"),
        "incentives": [i for i in incentives if i["value"] > 0],
        "consumablesCost": (money(dto["consumablesCost"]) if "consumablesCost" in dto
                            else old["consumablesCost"]),
        "isOnlineBookable": online,
        "bookingPath": pick("bookingPath") if online else "direct",
        "showBodyAreaSelector": pick("showBodyAreaSelector") if online else False,
        "taxTreatment": pick("taxTreatment"),
        "sacCode": ((dto["sacCode"] or "").strip() or None) if "sacCode" in dto else old["sacCode"],
        "priceIncludesGst": pick("priceIncludesGst"),
    }


def assert_scope(conn: Connection, tenant_id: str, dto: dict) -> None:
    """Branch and staff ids come from the client, so they must be this clinic's."""
    def found(table, ids):
        return conn.execute(
            text(f'SELECT count(*) FROM {table} WHERE id = ANY(CAST(:ids AS uuid[]))'
                 ' AND "tenantId" = :tenant AND "deletedAt" IS NULL'),
            {"ids": ids, "tenant": tenant_id},
        ).scalar_one()

    branches = dto.get("branchIds")
    if branches and found("branches", branches) != len(set(branches)):
        raise bad_request("One or more selected branches do not belong to this tenant.")
    staff = list(dict.fromkeys(
        i for i in [*(dto.get("eligibleStaffIds") or []), dto.get("defaultPerformerId")] if i
    ))
    if staff and found("users", staff) != len(staff):
        raise bad_request("One or more selected staff members do not belong to this tenant.")


def apply_master_tax(conn: Connection, tenant_id: str, values: dict, dto: dict) -> None:
    """The tax picked from GST & Taxes decides the rate and whether it is exempt."""
    tax_id = dto.get("taxRateId")
    if tax_id:
        rate = conn.execute(
            text('SELECT id, "ratePercent", "isExempt", "isActive" FROM tax_rates'
                 ' WHERE id = :id AND "tenantId" = :tenant AND "deletedAt" IS NULL'),
            {"id": tax_id, "tenant": tenant_id},
        ).mappings().first()
        if not rate:
            raise not_found("Tax not found")
        if not rate["isActive"]:
            raise bad_request("That tax is inactive. Choose another in GST & Taxes.")
        values["taxRateId"] = str(rate["id"])
        values["gstPercent"] = money(0 if rate["isExempt"] else rate["ratePercent"])
        if "taxTreatment" in values:  # packages keep no treatment of their own
            values["taxTreatment"] = "exempt" if rate["isExempt"] else "taxable"
        return
    if "taxRateId" not in dto and "gstPercent" not in dto:
        return
    exempt = values.get("taxTreatment") == "exempt"
    match = conn.execute(
        text(
            'SELECT id FROM tax_rates WHERE "tenantId" = :tenant AND "isActive" = true'
            ' AND "isExempt" = :exempt AND "deletedAt" IS NULL'
            + ("" if exempt else ' AND "ratePercent" = :rate')
            + ' ORDER BY "createdAt" ASC LIMIT 1'
        ),
        {"tenant": tenant_id, "exempt": exempt, "rate": float(values["gstPercent"])},
    ).scalar()
    values["taxRateId"] = str(match) if match else None
