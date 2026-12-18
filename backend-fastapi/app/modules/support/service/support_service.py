"""Support tickets, their messages and attachments."""

import base64
import hashlib
import logging
import time
import uuid
from datetime import UTC, datetime

from fastapi import Request
from sqlalchemy.engine import Connection, Engine

from app.core import staff_notice, storage
from app.core.activity import mask
from app.core.cross_tenant_audit import write_log
from app.common.guards.auth import User
from app.common.filters.errors import bad_request, forbidden, not_found
from app.core.jsnum import local_iso, number
from app.common.guards.permissions import assert_permission
from app.common.interceptors.response import iso_utc
from app.common.guards.tenancy import resolve_subdomain
from app.modules.notifications.service import notifications_notices_service as notices
from app.modules.support.repository import support_repository as repo
from app.modules.support.service import support_realtime_service as realtime
from app.modules.support.entity.support_entity import (
    ADMIN_VIEW, EXTENSIONS, MIME_TYPES, PATIENT_STATUS_WORDS, PATIENT_VIEW, STAFF_VIEW)

logger = logging.getLogger(__name__)



def _id(value):
    return None if value is None else str(value)


def _response(row, messages: int) -> dict:
    return {
        "id": str(row["id"]), "ticketNumber": row["ticketNumber"], "subject": row["subject"],
        "description": row["description"], "status": row["status"], "priority": row["priority"],
        "category": row["category"], "tenantId": str(row["tenantId"]),
        "requesterUserId": _id(row["requesterUserId"]), "requesterName": row["requesterName"],
        "requesterEmail": row["requesterEmail"],
        "requesterType": "patient" if row["requesterType"] == "patient" else "staff",
        "requesterPatientId": _id(row["requesterPatientId"]), "tenantName": row["clinicName"],
        "assignedToUserId": _id(row["assignedToUserId"]),
        "assignedToName": row["assigneeEmail"], "assignedToEmail": row["assigneeEmail"],
        "messagesCount": messages, "lastMessageAt": local_iso(row["lastMessageAt"]),
        "createdAt": iso_utc(row["createdAt"]), "updatedAt": iso_utc(row["updatedAt"]),
    }


def _journal(data: dict) -> dict:
    # A Date is journalled as {}.
    masked = mask(data)
    if masked.get("lastMessageAt") is not None:
        masked["lastMessageAt"] = {}
    return masked


def _namespaced(user: User, action: str) -> str:
    return f"{'admin' if user.type == 'ADMIN' else 'tenant'}:support_ticket:{action}"


def _assert_tenant(conn: Connection, user: User, action: str) -> None:
    assert_permission(conn, user.id, user.type, _namespaced(user, action), user.tenant_id)
    if not user.tenant_id:
        raise forbidden("Authenticated user does not have tenant scope.")


def _assert_admin(conn: Connection, user: User, action: str) -> None:
    if user.type != "ADMIN":
        raise forbidden("Platform admin access required")
    assert_permission(conn, user.id, user.type, f"admin:support_ticket:{action}",
                      user.tenant_id)


def _find(conn: Connection, ticket_id: str, view=ADMIN_VIEW, *, where: str = "",
          params: dict | None = None, missing: str = "Support ticket not found"):
    row = repo.find(conn, ticket_id, view, where, params)
    if not row:
        raise not_found(missing)
    return row


def _find_staff(conn: Connection, user: User, ticket_id: str):
    return _find(conn, ticket_id, STAFF_VIEW,
                 where=' AND t."tenantId" = :tenant AND t."requesterType" = \'staff\'',
                 params={"tenant": user.tenant_id})


def _count(conn: Connection, ticket_id, tenant_id) -> int:
    return repo.count_messages(conn, ticket_id, tenant_id)


def _page(conn: Connection, view, query: dict, where: list[str], params: dict):
    rows, meta, links = repo.paginate_tickets(conn, view, query, where, params)
    return [_response(r, _count(conn, r["id"], r["tenantId"])) for r in rows], meta, links


def list_tickets(engine: Engine, user: User, query: dict):
    with engine.connect() as conn:
        _assert_tenant(conn, user, "read")
        return _page(conn, STAFF_VIEW, query,
                     ['t."tenantId" = :tenant', 't."requesterType" = \'staff\''],
                     {"tenant": user.tenant_id})


def admin_list(engine: Engine, user: User, query: dict):
    with engine.connect() as conn:
        _assert_admin(conn, user, "read")
        return _page(conn, ADMIN_VIEW, query, [], {})


def _csv(value) -> str:
    said = "" if value is None else str(value)
    if any(c in said for c in '",\n\r'):
        return '"' + said.replace('"', '""') + '"'
    return said


def export_tickets(engine: Engine, user: User) -> dict:
    with engine.connect() as conn:
        _assert_tenant(conn, user, "read")
        rows = repo.export_rows(conn, user.tenant_id)
    table = [["Ticket Number", "Subject", "Category", "Priority", "Status", "Requester Name",
              "Requester Email", "Assigned To", "Last Message At", "Created At", "Updated At"]]
    table += [[r["ticketNumber"], r["subject"], r["category"], r["priority"], r["status"],
               r["requesterName"], r["requesterEmail"], r["assigneeEmail"],
               local_iso(r["lastMessageAt"]), iso_utc(r["createdAt"]), iso_utc(r["updatedAt"])]
              for r in rows]
    content = "\n".join(",".join(_csv(v) for v in line) for line in table)
    return {"fileName": f"support-tickets-{datetime.now(UTC):%Y-%m-%d}.csv",
            "contentType": "text/csv",
            "base64": base64.b64encode(content.encode()).decode()}


def _detail(conn: Connection, ticket, internal: bool) -> dict:
    scope = {"i": ticket["id"], "t": ticket["tenantId"]}
    messages = repo.messages_of(conn, scope)
    events = repo.events_of(conn, scope)
    visible = [m for m in messages if internal or not m["isInternal"]]
    attachments: dict[str, list[dict]] = {}
    for row in repo.attachments_of(conn, [str(m["id"]) for m in visible], ticket["tenantId"]):
        attachments.setdefault(str(row["messageId"]), []).append({
            "id": str(row["id"]), "fileName": row["fileName"], "fileUrl": row["fileUrl"],
            "mimeType": row["mimeType"], "size": number(row["size"]),
            "createdAt": iso_utc(row["createdAt"]),
        })
    return {
        **_response(ticket, _count(conn, ticket["id"], ticket["tenantId"])),
        "messages": [{
            "id": str(m["id"]), "message": m["message"], "isInternal": m["isInternal"],
            "authorUserId": _id(m["authorUserId"]),
            "authorPatientId": _id(m["authorPatientId"]), "authorName": m["authorName"],
            "authorEmail": m["authorEmail"], "attachments": attachments.get(str(m["id"]), []),
            "createdAt": iso_utc(m["createdAt"]),
        } for m in visible],
        "events": [{
            "id": str(e["id"]), "eventType": e["eventType"],
            "actorUserId": _id(e["actorUserId"]), "actorName": e["actorName"],
            "metadata": e["metadata"], "createdAt": iso_utc(e["createdAt"]),
        } for e in events],
    }


def get_ticket(engine: Engine, user: User, ticket_id: str) -> dict:
    with engine.connect() as conn:
        _assert_tenant(conn, user, "read")
        return _detail(conn, _find_staff(conn, user, ticket_id), False)


def admin_get(engine: Engine, user: User, ticket_id: str) -> dict:
    with engine.connect() as conn:
        _assert_admin(conn, user, "read")
        return _detail(conn, _find(conn, ticket_id), True)


# The checks NestJS makes before it reads the multipart body.
def assert_tenant_access(engine: Engine, user: User, action: str) -> None:
    with engine.connect() as conn:
        _assert_tenant(conn, user, action)


def assert_tenant_ticket(engine: Engine, user: User, ticket_id: str) -> None:
    with engine.connect() as conn:
        _assert_tenant(conn, user, "update")
        _find_staff(conn, user, ticket_id)


def assert_admin_access(engine: Engine, user: User, action: str) -> None:
    with engine.connect() as conn:
        _assert_admin(conn, user, action)


def assert_admin_ticket(engine: Engine, user: User, ticket_id: str) -> None:
    with engine.connect() as conn:
        _assert_admin(conn, user, "update")
        _find(conn, ticket_id)


def assert_socket_access(engine: Engine, user: User, ticket_id: str) -> None:
    with engine.connect() as conn:
        if user.type == "ADMIN":
            _assert_admin(conn, user, "read")
            _find(conn, ticket_id)
            return
        if not user.tenant_id:
            raise forbidden("Authenticated user does not have tenant scope.")
        _assert_tenant(conn, user, "read")
        _find_staff(conn, user, ticket_id)


def _insert(conn: Connection, table: str, values: dict):
    return repo.insert(conn, table, values)


def _event(conn: Connection, ticket, actor_id, actor_name, kind: str, metadata: dict) -> None:
    _insert(conn, "support_ticket_events", {
        "ticketId": ticket["id"], "tenantId": ticket["tenantId"], "actorUserId": actor_id,
        "actorName": actor_name, "eventType": kind, "metadata": metadata})


def _attach(conn: Connection, ticket, message_id, files: list) -> None:
    for file in files:
        name, mime, content = file["fileName"], file["mimeType"], file["content"]
        extension = name.rsplit(".", 1)[1].lower() if "." in name else ""
        if extension not in EXTENSIONS or mime not in MIME_TYPES:
            raise bad_request(f"{name} cannot be attached. Attach a PDF, Word, Excel, CSV,"
                              " text or image file.")
        stored = f"{hashlib.sha256(content).hexdigest()[:20]}.{extension}"
        folder = (storage.public_dir() / str(ticket["tenantId"]) / "uploads" / "support"
                  / "tickets" / str(ticket["id"]))
        folder.mkdir(parents=True, exist_ok=True)
        (folder / stored).write_bytes(content)
        _insert(conn, "support_ticket_attachments", {
            "ticketId": ticket["id"], "messageId": message_id, "tenantId": ticket["tenantId"],
            "fileName": name, "fileUrl": f"/public/uploads/support/tickets/{ticket['id']}/{stored}",
            "mimeType": mime, "size": len(content)})


def _ticket_number() -> str:
    return f"TICK-{str(int(time.time() * 1000))[-8:]}-{str(uuid.uuid4())[:6].upper()}"


def _clip(value: str | None) -> str | None:
    return (value or "").strip() or None


def create_ticket(request: Request, user: User, tenant_id: str, dto: dict, files: list) -> dict:
    engine = request.app.state.engine
    name, email = _clip(dto.get("requesterName")), _clip(dto.get("requesterEmail"))
    priority, category = dto.get("priority"), dto.get("category")
    with engine.begin() as conn:
        inserted = _insert(conn, "support_tickets", {
            "ticketNumber": _ticket_number(), "subject": dto["subject"].strip(),
            "description": dto["description"].strip(), "priority": priority or "medium",
            "category": category or "general", "status": "open", "requesterUserId": user.id,
            "requesterName": name, "requesterEmail": email, "lastMessageAt": datetime.now(),
            "tenantId": tenant_id})
        # Neither relation is loaded on a freshly saved ticket.
        row = _find(conn, str(inserted["id"]), STAFF_VIEW)
        message = _insert(conn, "support_ticket_messages", {
            "ticketId": row["id"], "tenantId": row["tenantId"], "authorUserId": user.id,
            "authorName": name, "authorEmail": email, "message": dto["description"].strip(),
            "isInternal": False})
        _attach(conn, row, message["id"], files)
        _event(conn, row, user.id, name, "created", {
            "subject": row["subject"], "priority": row["priority"], "category": row["category"]})
        created = _response(row, 1)
        write_log(conn, request, user, str(row["tenantId"]), "CREATE", "support_ticket",
                  created["id"], None, _journal(created))
    _notify(engine, "created", created, user.id)
    return created


def admin_create(request: Request, user: User, dto: dict, files: list) -> dict:
    with request.app.state.engine.connect() as conn:
        status = repo.tenant_status(conn, dto["tenantId"])
    if status != "active":
        raise bad_request("Selected tenant is invalid or inactive")
    return create_ticket(request, user, dto["tenantId"], dto, files)


def _save(conn: Connection, ticket_id, values: dict) -> None:
    """save() writes changed columns only and leaves updatedAt alone."""
    repo.save(conn, ticket_id, values)


def add_message(request: Request, user: User, ticket_id: str, dto: dict, files: list,
                admin_route: bool) -> dict:
    engine = request.app.state.engine
    internal = bool(dto.get("isInternal"))
    with engine.begin() as conn:
        ticket = dict(_find(conn, ticket_id))
        message = _insert(conn, "support_ticket_messages", {
            "ticketId": ticket["id"], "tenantId": ticket["tenantId"], "authorUserId": user.id,
            "authorName": user.type, "message": dto["message"].strip(), "isInternal": internal})
        _attach(conn, ticket, message["id"], files)
        previous = ticket["status"]
        if not internal and previous in ("resolved", "closed"):
            ticket["status"] = "open"
        reopened = previous != ticket["status"]
        now = datetime.now()
        _save(conn, ticket["id"], {"lastMessageAt": now, **(
            {"status": ticket["status"]} if reopened else {})})
        ticket["lastMessageAt"] = now
        _event(conn, ticket, user.id, user.type,
               "internal_note_added" if internal else "message_added",
               {"messageId": str(message["id"]), "reopened": reopened})
        if reopened:
            _event(conn, ticket, user.id, user.type, "reopened",
                   {"previousStatus": previous, "currentStatus": ticket["status"]})
        write_log(conn, request, user, str(ticket["tenantId"]), "UPDATE", "support_ticket",
                  str(ticket["id"]), {"previousStatus": previous},
                  {"messageId": str(message["id"]), "status": ticket["status"],
                   "internal": internal})
        changed = _response(ticket, _count(conn, ticket["id"], ticket["tenantId"]))
    _notify(engine, "message_added", changed, user.id, internal=internal)
    realtime.broadcast(changed["id"], {
        "type": "ticket.updated", "ticketId": changed["id"], "ticket": changed})
    with engine.connect() as conn:
        detail = _detail(conn, _find(conn, ticket_id), admin_route)
    created = next((m for m in detail["messages"] if m["id"] == str(message["id"])), None)
    if created:
        realtime.broadcast(changed["id"], {
            "type": "ticket.message.created", "ticketId": changed["id"], "message": created})
    return detail


def update_ticket(request: Request, user: User, ticket_id: str, dto: dict) -> dict:
    engine = request.app.state.engine
    with engine.begin() as conn:
        _assert_admin(conn, user, "update")
        ticket = dict(_find(conn, ticket_id))
        old = _response(ticket, 0)
        status, priority = dto.get("status"), dto.get("priority")
        status_changed = status is not None and status != old["status"]
        changes = {}
        if status and status != ticket["status"]:
            changes["status"] = status
        if priority and priority != ticket["priority"]:
            changes["priority"] = priority
        # save() with the assignee relation loaded: a ticket that has one keeps it in the
        # database while the reply shows the id sent; one without stores the id and
        # replies with none. Copied from NestJS.
        shown = ticket["assignedToUserId"]
        if "assignedToUserId" in dto:
            sent = dto["assignedToUserId"] or None
            if ticket["assigneeEmail"] is not None:
                shown = sent
            elif sent != old["assignedToUserId"]:
                changes["assignedToUserId"] = sent
                shown = None
        _save(conn, ticket_id, changes)
        ticket.update(changes)
        ticket["assignedToUserId"] = shown
        saved = _response(ticket, _count(conn, ticket["id"], ticket["tenantId"]))
        keys = ("status", "priority", "assignedToUserId")
        _event(conn, ticket, user.id, user.type, "updated", {
            "previous": {k: old[k] for k in keys}, "current": {k: saved[k] for k in keys}})
        write_log(conn, request, user, str(ticket["tenantId"]), "UPDATE", "support_ticket",
                  saved["id"], _journal({**old, "messagesCount": 0}), _journal(saved))
    assignee = saved["assignedToUserId"]
    if assignee in (old["assignedToUserId"], user.id):
        assignee = None
    _notify(engine, "status_changed" if status_changed else "updated", saved, user.id,
            new_assignee=assignee)
    realtime.broadcast(saved["id"], {
        "type": "ticket.updated", "ticketId": saved["id"], "ticket": saved})
    return saved


def _clinic_recipients(conn: Connection, tenant_id: str, requester: str | None) -> list[str]:
    return repo.clinic_recipients(conn, tenant_id, requester)


def _notify_patient(engine: Engine, event: str, ticket: dict, actor_id: str,
                    internal: bool) -> None:
    patient = ticket["requesterPatientId"]
    if (not patient or actor_id == patient or internal
            or event not in ("message_added", "status_changed")):
        return
    said = PATIENT_STATUS_WORDS.get(ticket["status"], "updated")
    replied = event == "message_added"
    number_ = ticket["ticketNumber"]
    note = {
        "title": "Klinivate support replied" if replied else f"Support request {said}",
        "message": f"There is a new reply on your request {number_}." if replied
        else f"Your request {number_} is {said}.",
        "type": "success" if ticket["status"] == "resolved" else "info",
        "actionLabel": "View request", "actionUrl": f"/support?ticket={ticket['id']}",
    }
    scope = {"patientId": patient, "tenantId": ticket["tenantId"],
             "entityType": "support_ticket", "entityId": ticket["id"]}
    with engine.begin() as conn:
        found = repo.patient_notification_id(conn, scope)
        if found:
            repo.update_patient_notification(conn, note, found)
        else:
            _insert(conn, "patient_notifications", {**note, **scope})


def _notify(engine: Engine, event: str, ticket: dict, actor_id: str, *, internal: bool = False,
            new_assignee: str | None = None) -> None:
    """A failed notice never fails the request."""
    try:
        is_patient = ticket["requesterType"] == "patient"
        args = (ticket["id"], ticket["ticketNumber"], ticket["subject"])
        if is_patient:
            _notify_patient(engine, event, ticket, actor_id, internal)
        with engine.connect() as conn:
            clinic = [] if internal or is_patient else [
                u for u in _clinic_recipients(
                    conn, ticket["tenantId"], ticket["requesterUserId"]) if u != actor_id]
            admins = staff_notice.platform_admins(conn)
        if clinic:
            notices.support_ticket(
                engine, event, ticket["tenantId"], *args, clinic, ticket["status"])
        assignee_tenant = None
        for tenant_id, users in admins.items():
            if new_assignee in users:
                assignee_tenant = tenant_id
            others = [u for u in users if u not in (actor_id, new_assignee)]
            if others:
                notices.support_ticket(
                    engine, event, tenant_id, *args, others, ticket["status"])
        if assignee_tenant:
            notices.notify_tenant_users(
                engine, assignee_tenant, [new_assignee], title="Ticket assigned to you",
                message=f"{ticket['ticketNumber']}: {ticket['subject']} was assigned to you.",
                entity_type="support_ticket_assigned", entity_id=ticket["id"],
                action_label="Open ticket", action_url=f"/support/tickets/{ticket['id']}")
    except Exception as error:
        logger.warning("Support ticket %s %s notice was not delivered: %s",
                       ticket["ticketNumber"], event, type(error).__name__)


def _patient_response(row, count: int, from_support: bool) -> dict:
    return {
        "id": str(row["id"]), "ticketNumber": row["ticketNumber"], "subject": row["subject"],
        "description": row["description"], "status": row["status"],
        "category": row["category"], "clinicName": row["clinicName"], "messagesCount": count,
        "awaitingPatient": from_support, "lastMessageAt": local_iso(row["lastMessageAt"]),
        "createdAt": iso_utc(row["createdAt"]), "updatedAt": iso_utc(row["updatedAt"]),
    }


def _visible(conn: Connection, ticket_id) -> list[dict]:
    return [{
        "id": str(m["id"]), "message": m["message"], "fromSupport": not m["authorPatientId"],
        "authorLabel": "You" if m["authorPatientId"] else "Klinivate support",
        "createdAt": iso_utc(m["createdAt"]),
    } for m in repo.visible_messages(conn, ticket_id)]


def _patient_detail(conn: Connection, row) -> dict:
    messages = _visible(conn, row["id"])
    last = messages[-1]["fromSupport"] if messages else False
    return {**_patient_response(row, len(messages), last), "messages": messages}


def _find_own(conn: Connection, patient_id: str, ticket_id: str):
    return _find(conn, ticket_id, PATIENT_VIEW, where=(
        ' AND t."requesterType" = \'patient\' AND t."requesterPatientId" = :patient'),
        params={"patient": patient_id}, missing="Support request not found")


def patient_list(engine: Engine, patient_id: str, query: dict):
    with engine.connect() as conn:
        rows, meta, links = repo.paginate_patient(conn, query, patient_id)
        data = []
        for row in rows:
            messages = _visible(conn, row["id"])
            last = messages[-1]["fromSupport"] if messages else False
            data.append(_patient_response(row, len(messages), last))
    return data, meta, links


def patient_get(engine: Engine, patient_id: str, ticket_id: str) -> dict:
    with engine.connect() as conn:
        return _patient_detail(conn, _find_own(conn, patient_id, ticket_id))


def _patient_clinic(conn: Connection, request: Request, patient_id: str) -> str:
    """The clinic whose address the patient is on, else their latest active one."""
    clinics = repo.patient_clinics(conn, patient_id)
    if not clinics:
        raise bad_request("Your account is not linked to an active clinic yet.")
    slug = (resolve_subdomain(request, request.app.state.settings.root_domains) or "")
    slug = slug.strip().lower()
    chosen = next((c for c in clinics if slug and c.slug.lower() == slug), clinics[0])
    return str(chosen.id)


def patient_create(request: Request, user: User, dto: dict) -> dict:
    engine = request.app.state.engine
    message = dto["message"]
    category = dto.get("category")
    with engine.begin() as conn:
        patient = repo.patient_profile(conn, user.id)
        if not patient:
            raise not_found("Patient not found")
        tenant_id = _patient_clinic(conn, request, user.id)
        name = _clip(patient["fullName"])
        inserted = _insert(conn, "support_tickets", {
            "ticketNumber": _ticket_number(), "subject": dto["subject"], "description": message,
            "priority": "medium", "category": category or "general", "status": "open",
            "requesterType": "patient", "requesterPatientId": user.id, "requesterName": name,
            "requesterEmail": _clip(patient["email"]), "lastMessageAt": datetime.now(),
            "tenantId": tenant_id})
        row = _find(conn, str(inserted["id"]), PATIENT_VIEW)
        _insert(conn, "support_ticket_messages", {
            "ticketId": row["id"], "tenantId": row["tenantId"], "authorPatientId": user.id,
            "authorName": name or "Patient", "message": message, "isInternal": False})
        _event(conn, row, None, "Patient", "created", {
            "subject": row["subject"], "category": row["category"], "source": "patient_portal"})
        write_log(conn, request, user, tenant_id, "CREATE", "support_ticket", str(row["id"]),
                  None, mask({
                      "ticketNumber": row["ticketNumber"], "status": row["status"],
                      "category": row["category"], "requesterType": "patient",
                      "requesterPatientId": user.id}))
    _notify(engine, "created", _response(row, 1), user.id)
    with engine.connect() as conn:
        return _patient_detail(conn, row)


def patient_message(request: Request, user: User, ticket_id: str, dto: dict) -> dict:
    engine = request.app.state.engine
    with engine.begin() as conn:
        ticket = dict(_find_own(conn, user.id, ticket_id))
        previous = ticket["status"]
        if previous == "closed":
            raise bad_request("This request is closed. Please raise a new request.")
        message = _insert(conn, "support_ticket_messages", {
            "ticketId": ticket["id"], "tenantId": ticket["tenantId"],
            "authorPatientId": user.id, "authorName": ticket["requesterName"] or "Patient",
            "message": dto["message"], "isInternal": False})
        if previous == "resolved":
            ticket["status"] = "open"
        reopened = previous != ticket["status"]
        now = datetime.now()
        _save(conn, ticket["id"], {"lastMessageAt": now, **(
            {"status": ticket["status"]} if reopened else {})})
        ticket["lastMessageAt"] = now
        _event(conn, ticket, None, "Patient", "message_added",
               {"messageId": str(message["id"]), "reopened": reopened})
        write_log(conn, request, user, str(ticket["tenantId"]), "UPDATE", "support_ticket",
                  str(ticket["id"]), {"status": previous},
                  {"messageId": str(message["id"]), "status": ticket["status"]})
        changed = _response(ticket, _count(conn, ticket["id"], ticket["tenantId"]))
    _notify(engine, "message_added", changed, user.id)
    realtime.broadcast(changed["id"], {
        "type": "ticket.updated", "ticketId": changed["id"], "ticket": changed})
    realtime.broadcast(changed["id"], {
        "type": "ticket.message.created", "ticketId": changed["id"], "message": {
            "id": str(message["id"]), "message": dto["message"], "isInternal": False,
            "authorUserId": None, "authorPatientId": user.id,
            "authorName": ticket["requesterName"] or "Patient", "authorEmail": None,
            "attachments": [], "createdAt": iso_utc(message["createdAt"])}})
    with engine.connect() as conn:
        return _patient_detail(conn, ticket)
