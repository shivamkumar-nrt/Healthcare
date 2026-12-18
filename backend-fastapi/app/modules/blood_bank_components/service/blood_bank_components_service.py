"""Port of blood-bank-components.service.ts and its mapper.
The QR token is deliberately not returned: only the label endpoint reveals it."""

import math

from sqlalchemy.engine import Connection, Engine

from app.core.blood_bank import core, db, http, utils
from app.core.blood_bank.lifecycle import evaluate_unit_tests, transition_unit_status
from app.common.filters.errors import ApiError, not_found
from app.modules.blood_bank_components.repository import blood_bank_components_repository as repo
from app.modules.blood_bank_components.entity.blood_bank_components_entity import COPIED, FILTER_KEYS, TIMES

def _response(component: dict, unit_number: str | None) -> dict:
    return {
        **{key: component[key] for key in COPIED},
        **{key: db.iso(component[key]) for key in TIMES},
        "unitNumber": unit_number,
    }


def _with_units(conn: Connection, tenant_id: str, rows: list[dict]) -> list[dict]:
    units = repo.find_units(conn, tenant_id, list({r["unitId"] for r in rows}))
    numbers = {u["id"]: u["unitNumber"] for u in units}
    return [_response(r, numbers.get(r["unitId"])) for r in rows]


def list_components(request, tenant_id: str, query: dict):
    where, params = [], {}
    for key in FILTER_KEYS:
        if query.get(key):
            where.append(f't."{key}" = :{key}')
            params[key] = query[key]
    with request.app.state.engine.connect() as conn:
        data, meta, links = repo.page(conn, request, tenant_id, where, params)
        return _with_units(conn, tenant_id, data), meta, links


def get(engine: Engine, tenant_id: str, component_id: str) -> dict:
    with engine.connect() as conn:
        component = repo.find_component(conn, tenant_id, component_id)
        if not component:
            raise not_found("Blood component not found")
        return _with_units(conn, tenant_id, [component])[0]


def _shelf_life(master: dict, code: str) -> float:
    hours = (master["config"] or {}).get("shelfLifeHours")
    if (not isinstance(hours, (int, float)) or isinstance(hours, bool)
            or not math.isfinite(hours) or hours <= 0):
        raise http.bad_request(f'Shelf life is not configured for component "{code}"')
    return hours


def process(engine: Engine, ctx: core.Ctx, dto: dict) -> dict:
    tenant = ctx.tenant_id
    items = dto["components"]
    if len({item["componentCode"] for item in items}) != len(items):
        raise http.bad_request("A component code can appear only once per processing request")

    with db.unique_conflict("A component number or QR token already exists; the unit may have"
                            " been processed concurrently."), engine.begin() as conn:
        unit = core.lock_unit(conn, tenant, dto["unitId"])
        if unit["status"] == "PROCESSED":
            raise ApiError(409, "This unit has already been processed")
        if unit["status"] != "RELEASED":
            raise ApiError(409, "Only a released unit can be processed; this unit is"
                                f" {unit['status']}")
        tests = repo.find_tests(conn, tenant, unit["id"])
        if evaluate_unit_tests(tests, [])["hasAdverseResult"]:
            raise ApiError(409, "A unit with a reactive or rejected test cannot be processed")
        if repo.count_for_unit(conn, tenant, unit["id"]):
            raise ApiError(409, "This unit already has components")

        location_ids = {item["storageLocationId"] for item in items
                        if item.get("storageLocationId")}
        if location_ids:
            locations = repo.find_active_locations(conn, tenant, unit["bloodBankId"],
                                                   list(location_ids))
            if len(locations) != len(location_ids):
                raise http.bad_request(
                    "Storage location must be an active location of the unit’s blood bank")

        processed_at = db.now()
        created = []
        for number, item in enumerate(items, start=1):
            code = item["componentCode"]
            master = core.require_master(conn, tenant, "COMPONENT", code)
            expires = utils.hours_from_now(processed_at, _shelf_life(master, code))
            component = repo.insert(conn, {
                "tenantId": tenant,
                "componentNumber": f"{unit['unitNumber']}-C{number:02d}",
                "qrToken": core.new_qr_token(),
                "unitId": unit["id"],
                "componentCode": code,
                "bloodBankId": unit["bloodBankId"],
                "storageLocationId": item.get("storageLocationId"),
                "bloodGroup": unit["bloodGroup"],
                "volumeMl": item.get("volumeMl"),
                "collectedAt": unit["collectedAt"],
                "processedAt": processed_at,
                "expiresAt": expires.replace(microsecond=expires.microsecond // 1000 * 1000),
                # The unit's release already authorised this stock.
                "status": "AVAILABLE",
                "createdByUserId": ctx.user_id,
                "updatedByUserId": ctx.user_id,
            })
            created.append(component)
            core.record_event(
                conn, tenant, unit_id=unit["id"], component_id=component["id"],
                event_type="COMPONENT_PROCESSED", to_status="AVAILABLE",
                data={"componentCode": code, "expiresAt": db.iso(component["expiresAt"])},
                occurred_at=processed_at, actor_user_id=ctx.user_id)
            core.audit(conn, ctx, "CREATE", "blood_bank_component", component["id"], None, {
                key: component[key]
                for key in ("componentNumber", "unitId", "componentCode", "status")})

        saved = transition_unit_status(conn, ctx, unit, "PROCESSED", "STATUS_CHANGED")
        return {
            "unitId": saved["id"],
            "unitNumber": saved["unitNumber"],
            "unitStatus": saved["status"],
            "components": [_response(c, saved["unitNumber"]) for c in created],
        }
