"""Breakdown and complaint tickets (BR-21.3). Port of biomedical-tickets.service.ts."""

from datetime import timedelta

from fastapi import Request
from sqlalchemy.engine import Connection

from app.core import biomedical as bme
from app.common.guards.auth import User
from app.core.biomedical_rules import TICKET_NEXT, downtime_minutes, half_up
from app.common.filters.errors import ApiError, bad_request, forbidden, not_found
from app.core.ipd_second import locale_key, staff_names, utc_now
from app.modules.biomedical_tickets.repository import biomedical_tickets_repository as repo
from app.modules.biomedical_tickets.service import biomedical_tickets_alerts_service as alerts
from app.modules.biomedical_tickets.entity.biomedical_tickets_entity import PATCHABLE

def _page(query: dict) -> tuple[int, int]:
    page, limit = query.get("page"), query.get("limit")
    return (1 if page is None else page), (25 if limit is None else limit)


def list_tickets(request: Request, user: User, query: dict) -> dict:
    page, limit = _page(query)
    with request.app.state.engine.connect() as conn:
        branches = bme.branch_ids(conn, request, user, query.get("branchId"))
        if not branches:
            return {"items": [], "total": 0, "page": page, "limit": limit}
        total, rows = repo.list_page(conn, user, branches, query, page, limit)
        items = _decorate(conn, rows)
    return {"items": items, "total": total, "page": page, "limit": limit}


def _find(conn: Connection, request: Request, user: User, ticket_id: str) -> dict:
    row = repo.find_ticket(conn, ticket_id, user.tenant_id)
    if not row or row["branchId"] not in bme.branch_ids(conn, request, user):
        raise not_found("Ticket not found")
    return row


def _get(conn: Connection, request: Request, user: User, ticket_id: str) -> dict:
    row = _find(conn, request, user, ticket_id)
    dto = _decorate(conn, [row])[0]
    events = repo.events_of(conn, ticket_id)
    names = staff_names(conn, [e["byUserId"] for e in events])
    dto["history"] = [{"fromStatus": e["fromStatus"], "toStatus": e["toStatus"],
                       "by": names.get(e["byUserId"], "Staff"), "at": bme.iso(e["at"]),
                       "note": e["note"]} for e in events]
    return dto


def get_ticket(request: Request, user: User, ticket_id: str) -> dict:
    with request.app.state.engine.connect() as conn:
        return _get(conn, request, user, ticket_id)


def _assignees(conn: Connection, tenant_id: str) -> list[dict]:
    rows = repo.manager_ids(conn, tenant_id, bme.TICKET_MANAGE)
    names = staff_names(conn, [r["id"] for r in rows])
    people = [{"id": r["id"], "name": names.get(r["id"], "Staff")} for r in rows]
    return sorted(people, key=lambda p: locale_key(p["name"]))


def assignees(request: Request, user: User) -> list[dict]:
    with request.app.state.engine.connect() as conn:
        return _assignees(conn, user.tenant_id)


def _event(conn: Connection, ticket: dict, from_status, to_status: str, user_id: str, at,
           note) -> None:
    repo.insert_event(
        conn, {"t": ticket["tenantId"], "ticket": ticket["id"], "from": from_status,
               "to": to_status, "by": user_id, "at": at, "note": note})


def create_ticket(request: Request, user: User, dto: dict) -> dict:
    engine, tenant = request.app.state.engine, user.tenant_id
    with engine.begin() as conn:
        equipment = bme.find_equipment(conn, request, user, dto["equipmentId"])
        if equipment["status"] == "Condemned":
            raise bad_request("This item is condemned")
        now = utc_now()
        number = bme.next_number(conn, tenant, "ticket")
        created = repo.insert_ticket(
            conn, {"t": tenant, "b": equipment["branchId"], "number": number,
                   "e": equipment["id"], "ward": equipment["wardId"], "problem": dto["problem"],
                   "priority": dto["priority"], "down": dto["equipmentDown"], "user": user.id,
                   "now": now})
        ticket = {"id": str(created), "tenantId": tenant, "branchId": equipment["branchId"],
                  "ticketNumber": number, "equipmentId": equipment["id"],
                  "priority": dto["priority"], "equipmentDown": dto["equipmentDown"],
                  "reportedByUserId": user.id}
        _event(conn, ticket, None, "Open", user.id, now, None)
        if dto["equipmentDown"] and equipment["status"] != "Breakdown":
            repo.set_breakdown(conn, equipment["id"])
        bme.audit(conn, request, user, "CREATE", "bme_ticket", ticket["id"], None,
                  {"ticketNumber": number, "equipmentId": equipment["id"],
                   "priority": dto["priority"], "equipmentDown": dto["equipmentDown"]})
    alerts.ticket_raised(engine, ticket, equipment)
    with engine.connect() as conn:
        return _get(conn, request, user, ticket["id"])


def assign(request: Request, user: User, ticket_id: str, dto: dict) -> dict:
    if not dto.get("assignedToUserId") and not dto.get("vendorId"):
        raise bad_request("Pick an engineer or a vendor")
    with request.app.state.engine.connect() as conn:
        if dto.get("assignedToUserId"):
            if not any(a["id"] == dto["assignedToUserId"] for a in _assignees(conn, user.tenant_id)):
                raise bad_request("This person cannot handle equipment complaints")
        if dto.get("vendorId"):
            if not repo.vendor_exists(conn, dto["vendorId"], user.tenant_id):
                raise bad_request("Vendor not found")
    return _move(request, user, ticket_id, "Assigned", dto.get("note"), lambda t, now: {
        "assignedToUserId": dto.get("assignedToUserId"), "vendorId": dto.get("vendorId")})


def start(request: Request, user: User, ticket_id: str, note) -> dict:
    return _move(request, user, ticket_id, "In Progress", note, lambda t, now: {
        "startedAt": t["startedAt"] or now, "resolvedAt": None, "downtimeMinutes": None})


def resolve(request: Request, user: User, ticket_id: str, dto: dict) -> dict:
    result = _move(request, user, ticket_id, "Resolved", dto["actionTaken"], lambda t, now: {
        "resolvedAt": now, "actionTaken": dto["actionTaken"], "rootCause": dto.get("rootCause"),
        "downtimeMinutes": downtime_minutes(t["reportedAt"], now) if t["equipmentDown"] else None})
    engine = request.app.state.engine
    with engine.connect() as conn:
        ticket = _find(conn, request, user, ticket_id)
        equipment = bme.find_equipment(conn, request, user, ticket["equipmentId"])
    alerts.ticket_resolved(engine, ticket, equipment)
    return result


def close(request: Request, user: User, ticket_id: str, note) -> dict:
    return _move(request, user, ticket_id, "Closed", note, lambda t, now: {"closedAt": now})


def cancel(request: Request, user: User, ticket_id: str, reason: str) -> dict:
    with request.app.state.engine.connect() as conn:
        ticket = _find(conn, request, user, ticket_id)
        can_manage = repo.can_manage(conn, user.id, user.tenant_id, bme.TICKET_MANAGE)
    # Whoever raised it may withdraw it before anyone has picked it up.
    if not can_manage and not (ticket["reportedByUserId"] == user.id
                               and ticket["status"] == "Open"):
        raise forbidden("Only the biomedical team can cancel this ticket now")
    return _move(request, user, ticket_id, "Cancelled", reason,
                 lambda t, now: {"cancelReason": reason})


def _move(request: Request, user: User, ticket_id: str, to: str, note, changes) -> dict:
    """Moves a ticket along the workflow from the status we read, records the event, and keeps
    the item's Breakdown status in step with its open "equipment down" tickets."""
    engine = request.app.state.engine
    with engine.begin() as conn:
        ticket = _find(conn, request, user, ticket_id)
        if to not in TICKET_NEXT[ticket["status"]]:
            raise bad_request(f"A {ticket['status']} ticket cannot move to {to}")
        now = utc_now()
        patch = changes(ticket, now)
        assert set(patch) <= set(PATCHABLE)
        assignments = "".join(f', "{key}" = :{key}' for key in patch)
        done = repo.update_status(conn, assignments, {
            **patch, "to": to, "id": ticket_id, "was": ticket["status"]})
        if not done:
            raise ApiError(409, "This ticket changed meanwhile; reload and try again")
        _event(conn, ticket, ticket["status"], to, user.id, now, note)
        if ticket["equipmentDown"]:
            _sync_breakdown(conn, ticket["equipmentId"])
        bme.audit(conn, request, user, "STATUS_CHANGE", "bme_ticket", ticket_id,
                  {"status": ticket["status"]}, {"status": to, "note": note})
    with engine.connect() as conn:
        return _get(conn, request, user, ticket_id)


def _sync_breakdown(conn: Connection, equipment_id: str) -> None:
    """Breakdown while any "down" ticket is open; back in service when none is."""
    if repo.count_open_down(conn, equipment_id) > 0:
        repo.mark_breakdown(conn, equipment_id)
    else:
        repo.restore_in_service(conn, equipment_id)


def _decorate(conn: Connection, rows: list[dict]) -> list[dict]:
    if not rows:
        return []
    ids = list(dict.fromkeys(r["equipmentId"] for r in rows))
    equipment = {e["id"]: e for e in repo.equipment_summaries(conn, ids)}
    names = staff_names(conn, [i for r in rows for i in (r["reportedByUserId"],
                                                          r["assignedToUserId"])])
    wards = bme.lookup(conn, "hospital_wards", [r["wardId"] for r in rows])
    branches = bme.lookup(conn, "branches", [r["branchId"] for r in rows])
    vendors = bme.lookup(conn, "bme_vendors", [r["vendorId"] for r in rows])
    now = utc_now()
    items = []
    for t in rows:
        e = equipment.get(t["equipmentId"])
        end = t["resolvedAt"] or (t["updatedAt"] if t["status"] == "Cancelled" else now)
        items.append({
            "id": t["id"], "ticketNumber": t["ticketNumber"], "equipmentId": t["equipmentId"],
            "assetCode": e["assetCode"] if e else "", "equipmentName": e["name"] if e else "",
            "equipmentCriticality": e["criticality"] if e else "Normal",
            "wardName": wards.get(t["wardId"]) if t["wardId"] else None,
            "branchName": branches.get(t["branchId"], ""), "problem": t["problem"],
            "priority": t["priority"], "status": t["status"], "equipmentDown": t["equipmentDown"],
            "reportedBy": names.get(t["reportedByUserId"], "Staff"),
            "reportedByUserId": t["reportedByUserId"], "reportedAt": bme.iso(t["reportedAt"]),
            "assignedToUserId": t["assignedToUserId"],
            "assignedTo": names.get(t["assignedToUserId"], "Staff") if t["assignedToUserId"] else None,
            "vendorId": t["vendorId"],
            "vendorName": vendors.get(t["vendorId"]) if t["vendorId"] else None,
            "startedAt": bme.iso(t["startedAt"]), "resolvedAt": bme.iso(t["resolvedAt"]),
            "closedAt": bme.iso(t["closedAt"]), "rootCause": t["rootCause"],
            "actionTaken": t["actionTaken"], "downtimeMinutes": t["downtimeMinutes"],
            "cancelReason": t["cancelReason"],
            "ageMinutes": max(0, half_up((end - t["reportedAt"]) / timedelta(milliseconds=1) / 60000)),
        })
    return items
