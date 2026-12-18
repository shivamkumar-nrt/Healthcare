"""Port of blood-bank-inventory.service.ts: the stock register and its status moves."""

from sqlalchemy.engine import Engine

from app.core.blood_bank import core, db, http
from app.core.blood_bank.lifecycle import evaluate_unit_tests
from app.core.blood_bank.utils import hours_from_now
from app.common.filters.errors import ApiError, not_found
from app.modules.blood_bank_inventory.repository import blood_bank_inventory_repository as repo
from app.modules.blood_bank_inventory.entity.blood_bank_inventory_entity import RELOCATABLE_STATUSES


def list_inventory(request, tenant_id: str, query: dict):
    extra, near = {}, None
    with request.app.state.engine.connect() as conn:
        if query.get("nearExpiry"):
            hours = core.get_settings(conn, tenant_id)["nearExpiryHours"]
            if hours is None or not hours > 0:
                # Without a configured window there is no honest answer; return none.
                near = {"none": True}
                extra["nearExpiry"] = {
                    "applied": False, "withinHours": None,
                    "reason": "The nearExpiryHours setting is not configured"}
            else:
                now = db.now()
                near = {"now": now, "limit": hours_from_now(now, hours)}
                extra["nearExpiry"] = {"applied": True, "withinHours": hours}

        data, meta, links = repo.list_page(conn, request, tenant_id, query, near)
        return _enrich(conn, tenant_id, data), {**meta, **extra}, links


def get(engine: Engine, tenant_id: str, component_id: str) -> dict:
    with engine.connect() as conn:
        component = repo.find_component(conn, tenant_id, component_id)
        if not component:
            raise not_found("Blood component not found")
        return _enrich(conn, tenant_id, [component])[0]


def summary(engine: Engine, tenant_id: str, query: dict) -> list[dict]:
    bank = query.get("bloodBankId")
    with engine.connect() as conn:
        return repo.summary_rows(conn, tenant_id, bank)


def quarantine(engine: Engine, ctx: core.Ctx, component_id: str, reason: str) -> dict:
    with engine.begin() as conn:
        component = core.lock_component(conn, ctx.tenant_id, component_id)
        if component["status"] != "AVAILABLE":
            raise ApiError(409, "Only an AVAILABLE component can be quarantined; this one is "
                                f"{component['status']}")
        core.move_component(conn, ctx, component, "QUARANTINE", event_type="QUARANTINED",
                            reason=reason)
    return get(engine, ctx.tenant_id, component_id)


def release_quarantine(engine: Engine, ctx: core.Ctx, component_id: str) -> dict:
    tenant = ctx.tenant_id
    with engine.begin() as conn:
        component = core.lock_component(conn, tenant, component_id)
        if component["status"] != "QUARANTINE":
            raise ApiError(409, "Only a QUARANTINE component can be released; this one is "
                                f"{component['status']}")
        unit = repo.find_unit(conn, tenant, component["unitId"])
        if not unit or unit["status"] not in ("RELEASED", "PROCESSED"):
            raise ApiError(409, "The parent unit is not released, so this component cannot"
                                " enter stock")
        if component["expiresAt"] <= db.now():
            raise ApiError(409, "An expired component cannot be released into stock")
        tests = repo.unit_tests(conn, tenant, unit["id"])
        if evaluate_unit_tests(tests, [])["hasAdverseResult"]:
            raise ApiError(409, "A component of a unit with a reactive or rejected test cannot"
                                " enter stock")
        core.move_component(conn, ctx, component, "AVAILABLE", event_type="STATUS_CHANGED",
                            reason="Released from quarantine")
    return get(engine, tenant, component_id)


def update_location(engine: Engine, ctx: core.Ctx, component_id: str,
                    location_id: str | None) -> dict:
    tenant = ctx.tenant_id
    with engine.begin() as conn:
        component = core.lock_component(conn, tenant, component_id)
        if component["status"] not in RELOCATABLE_STATUSES:
            raise ApiError(409, f"A {component['status']} component cannot be moved to a storage"
                                " location")
        if location_id and not repo.active_location(
                conn, tenant, location_id, component["bloodBankId"]):
            raise http.bad_request("Storage location must be an active location of the"
                                   " component’s blood bank")
        previous = component["storageLocationId"]
        repo.relocate(conn, component, location_id, ctx.user_id)
        core.audit(conn, ctx, "UPDATE", "blood_bank_component", component["id"],
                   {"storageLocationId": previous}, {"storageLocationId": location_id})
    return get(engine, tenant, component_id)


def _enrich(conn, tenant_id: str, components: list[dict]) -> list[dict]:
    """Joins the references the register shows, with one query per table for the page."""
    if not components:
        return []

    def unique(values):
        return list({v for v in values if v is not None})

    def by_id(table, ids, column, **options):
        return repo.names_by_id(conn, tenant_id, table, unique(ids), column, **options)

    component_ids = [c["id"] for c in components]
    units = {u["id"]: u for u in repo.units_by_ids(
        conn, tenant_id, unique(c["unitId"] for c in components))}
    bank_names = by_id("blood_banks", (c["bloodBankId"] for c in components), "name")
    location_names = by_id("blood_bank_storage_locations",
                           (c["storageLocationId"] for c in components), "name", deleted=True)
    holds = {}
    # An issue supersedes the reservation it was made from.
    for table, status, hold_type in (("blood_bank_reservations", "ACTIVE", "RESERVATION"),
                                     ("blood_bank_issues", "ISSUED", "ISSUE")):
        for row in repo.holds_of(conn, tenant_id, table, component_ids, status):
            holds[row["componentId"]] = {**row, "holdType": hold_type}
    request_numbers = by_id("blood_bank_requests", (h["requestId"] for h in holds.values()),
                            "requestNumber")
    donor_numbers = by_id("blood_bank_donors", (u["donorId"] for u in units.values()),
                          "donorNumber")

    items = []
    for c in components:
        unit = units.get(c["unitId"])
        hold = holds.get(c["id"])
        items.append({
            "id": c["id"],
            "componentNumber": c["componentNumber"],
            "unitId": c["unitId"],
            "unitNumber": unit["unitNumber"] if unit else None,
            "donorNumber": donor_numbers.get(unit["donorId"]) if unit else None,
            "componentCode": c["componentCode"],
            "bloodGroup": c["bloodGroup"],
            "volumeMl": c["volumeMl"],
            "bloodBankId": c["bloodBankId"],
            "bloodBankName": bank_names.get(c["bloodBankId"]),
            "storageLocationId": c["storageLocationId"],
            "storageLocationName": location_names.get(c["storageLocationId"]),
            "collectedAt": db.iso(c["collectedAt"]),
            "processedAt": db.iso(c["processedAt"]),
            "expiresAt": db.iso(c["expiresAt"]),
            "status": c["status"],
            "holdType": hold["holdType"] if hold else None,
            "requestNumber": request_numbers.get(hold["requestId"]) if hold else None,
            "patientId": hold["patientId"] if hold else None,
        })
    return items
