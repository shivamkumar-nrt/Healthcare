"""Port of blood-bank-wastage.service.ts. Wastage is its own record and never changes
inventory: stock leaves a bank only through disposal."""

from datetime import timedelta

from sqlalchemy.engine import Engine

from app.core.blood_bank import codes, core, db, http
from app.core.blood_bank.utils import date_range, parse_date
from app.common.filters.errors import ApiError, forbidden, not_found

TABLE, ENTITY = "blood_bank_wastage", "blood_bank_wastage"
CONFIG = http.page_config(
    sortable=("wastedAt", "status", "wastageNumber", "createdAt"),
    searchable=("wastageNumber",), default_sort=(("wastedAt", "DESC"),), default_limit=20)
# Tolerated clock skew between a client and the server for `wastedAt`.
FUTURE_SKEW = timedelta(minutes=5)


def response(row: dict) -> dict:
    return {
        **{k: row[k] for k in (
            "id", "wastageNumber", "componentId", "unitId", "bloodBankId", "componentCode",
            "bloodGroup", "volumeMl", "reasonCode", "reportedByUserId", "approvedByUserId",
            "disposalId", "status", "remarks")},
        "wastedAt": db.iso(row["wastedAt"]),
        "approvedAt": db.iso(row["approvedAt"]),
    }


def list_wastage(request, tenant_id: str, query: dict):
    where, params = [], {}
    for column in ("reasonCode", "bloodBankId", "bloodGroup", "componentCode", "status"):
        if query.get(column):
            where.append(f't."{column}" = :{column}')
            params[column] = query[column]
    date_range('t."wastedAt"', "wasted", query.get("wastedFrom"), query.get("wastedTo"),
               where, params)
    with request.app.state.engine.connect() as conn:
        return http.list_page(conn, request, CONFIG, TABLE, tenant_id, response,
                              where=tuple(where), params=params)


def _require(conn, tenant_id: str, wastage_id: str, *, lock: bool = False) -> dict:
    found = db.find_one(conn, TABLE, tenant_id, lock=lock, id=wastage_id)
    if not found:
        raise not_found("Wastage record not found")
    return found


def get(engine: Engine, tenant_id: str, wastage_id: str) -> dict:
    with engine.connect() as conn:
        return response(_require(conn, tenant_id, wastage_id))


def _subject(conn, tenant_id: str, dto: dict) -> tuple[dict, bool]:
    """Blood bank, component code and group come from the stock row when one is named.
    Returns (columns, whether they came from a component)."""
    if dto.get("componentId"):
        component = db.find_one(conn, "blood_bank_components", tenant_id,
                                id=dto["componentId"])
        if not component:
            raise not_found("Blood component not found")
        if dto.get("unitId") and dto["unitId"] != component["unitId"]:
            raise http.bad_request("unitId does not match the component")
        for key in ("bloodBankId", "componentCode", "bloodGroup"):
            # An explicit null is a value the component does not have, as in NestJS.
            if key in dto and dto[key] != component[key]:
                raise http.bad_request(f"{key} does not match the component")
        return {"componentId": component["id"],
                **{k: component[k] for k in ("unitId", "bloodBankId", "componentCode",
                                             "bloodGroup", "volumeMl")}}, True

    unit = None
    if dto.get("unitId"):
        unit = db.find_one(conn, "blood_bank_units", tenant_id, id=dto["unitId"])
        if not unit:
            raise not_found("Blood unit not found")
    bank = dto.get("bloodBankId") or (unit and unit["bloodBankId"])
    group = dto.get("bloodGroup") or (unit and unit["bloodGroup"])
    if not bank or not dto.get("componentCode") or not group:
        raise http.bad_request("bloodBankId, componentCode and bloodGroup are required when no"
                               " component is referenced")
    return {"componentId": None, "unitId": unit["id"] if unit else None, "bloodBankId": bank,
            "componentCode": dto["componentCode"], "bloodGroup": group,
            "volumeMl": unit["volumeMl"] if unit else None}, False


def create(engine: Engine, ctx: core.Ctx, dto: dict) -> dict:
    tenant, reason = ctx.tenant_id, dto["reasonCode"]
    wasted = parse_date(dto["wastedAt"])
    if wasted > db.now() + FUTURE_SKEW:
        raise http.bad_request("wastedAt cannot be in the future")

    with engine.begin() as conn:
        subject, derived = _subject(conn, tenant, dto)
        core.assert_blood_bank(conn, tenant, subject["bloodBankId"])
        core.require_master(conn, tenant, "WASTAGE_REASON", reason)
        if not derived:
            core.require_master(conn, tenant, "COMPONENT", subject["componentCode"])
        if dto.get("disposalId") and not db.find_one(conn, "blood_bank_disposals", tenant,
                                                     id=dto["disposalId"]):
            raise http.bad_request("Disposal not found")

        number = codes.next_number(conn, tenant, "WASTAGE", "WST")
        if dto.get("volumeMl") is not None:
            subject["volumeMl"] = dto["volumeMl"]
        saved = db.insert(conn, TABLE, {
            **subject, "tenantId": tenant, "wastageNumber": number, "reasonCode": reason,
            "wastedAt": wasted, "reportedByUserId": ctx.user_id,
            "disposalId": dto.get("disposalId"), "status": "RECORDED",
            "remarks": dto.get("remarks"),
        })
        if subject["unitId"]:
            core.record_event(
                conn, tenant, unit_id=subject["unitId"], component_id=subject["componentId"],
                event_type="WASTAGE_RECORDED", ref_type="wastage", ref_id=saved["id"],
                data={"wastageNumber": number, "reasonCode": reason}, occurred_at=wasted,
                actor_user_id=ctx.user_id)
        core.audit(conn, ctx, "CREATE", ENTITY, saved["id"], None, {
            "wastageNumber": number, "status": "RECORDED", "reasonCode": reason,
            "componentId": subject["componentId"], "unitId": subject["unitId"]})
        return response(saved)


def decide(engine: Engine, ctx: core.Ctx, wastage_id: str, to: str,
           reason: str | None = None) -> dict:
    with engine.begin() as conn:
        wastage = _require(conn, ctx.tenant_id, wastage_id, lock=True)
        source = wastage["status"]
        if source != "RECORDED":
            raise ApiError(409, f"Wastage is already {source} and cannot be decided again")
        if wastage["reportedByUserId"] == ctx.user_id:
            raise forbidden("Wastage cannot be decided by the person who reported it")
        changes = {"status": to, "approvedByUserId": ctx.user_id, "approvedAt": db.now()}
        if reason:
            changes["remarks"] = "\n".join(
                filter(None, (wastage["remarks"], f"Rejected: {reason}")))
        saved = db.update(conn, TABLE, wastage, changes)
        core.audit(conn, ctx, "STATUS_CHANGE", ENTITY, wastage["id"], {"status": source},
                   {"status": to, "wastageNumber": wastage["wastageNumber"]})
        return response(saved)
