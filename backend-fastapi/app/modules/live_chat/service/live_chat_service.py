"""Live chat: clinic staff, platform support and portal patients. Port of LiveChatService."""

import json
import logging
import threading
import time
from datetime import UTC, datetime
from urllib.parse import quote

from sqlalchemy.exc import IntegrityError

from app.core import staff_notice, storage
from app.common.filters.errors import bad_request, forbidden, not_found
from app.core.pharmacy_values import locale_key
from app.common.interceptors.response import iso_utc
from app.modules.live_chat.repository import live_chat_repository as repo
from app.modules.live_chat.service import live_chat_realtime_service as realtime
from app.modules.live_chat.entity.live_chat_entity import (
    ADMIN_LIST, BY_ID, ENTITY, FOR_ADMIN, FOR_PATIENT, FOR_TENANT, NOT_FOUND,
    PATIENT_CLINIC, PATIENT_LIST, PATIENT_STAFF_CHAT, PATIENT_TYPES, SINGLETON, STAFF_PAIR,
    TENANT_LIST, TYPING_TTL_SECONDS,
)
from app.modules.notifications.service import notifications_notices_service as notices

logger = logging.getLogger("klinivate")

# conversation id -> actor key -> (monotonic seconds, ISO time)
_typing: dict[str, dict[str, tuple[float, str]]] = {}
_typing_lock = threading.Lock()

class Reader:
    """Who is looking: `kind` names the viewer and the sender type it reads as."""

    def __init__(self, kind: str, user_id: str | None = None, patient_id: str | None = None):
        self.kind, self.user_id, self.patient_id = kind, user_id, patient_id


def _millis(value: datetime) -> datetime:
    """A JavaScript Date keeps milliseconds only."""
    return value.replace(microsecond=value.microsecond // 1000 * 1000)


def _local_iso(value: datetime | None) -> str | None:
    return iso_utc(value.astimezone(UTC)) if value else None


def mark_active(reader: Reader, tenant_id: str | None = None) -> None:
    realtime.mark_active(reader.user_id or reader.patient_id, reader.kind.upper(), tenant_id)


# --- mapping -----------------------------------------------------------------

def _initials(name: str) -> str:
    return "".join(part[:1] for part in name.split(" "))[:2].upper()


def scoped(url: str | None, tenant_id: str | None) -> str | None:
    """withTenantAssetScope: lets the asset route find a clinic's upload."""
    if not url or not tenant_id or not url.startswith("/public/uploads/"):
        return url
    separator = "&" if "?" in url else "?"
    return f"{url}{separator}tenantId={quote(tenant_id, safe='!*()')}"


def _full_name(row) -> str:
    return " ".join(v for v in (row["firstName"], row["lastName"]) if v).strip()


def _message(row, delivery: str = "delivered") -> dict:
    kind = row["senderType"]
    user_name = _full_name(row) or row["email"] or "Team member"
    if kind == "patient":
        name = row["patientName"] if row["patientName"] is not None else "Patient"
        avatar = scoped(row["patientAvatar"] or None, row["tenantId"])
    elif kind in ("admin", "tenant"):
        name = user_name
        avatar = scoped(row["userAvatar"] or None, row["tenantId"])
    else:
        name, avatar = "System", None
    attachment = row["attachment"]
    if attachment:
        url = attachment.get("url")
        attachment = {**attachment, "url": scoped(url, row["tenantId"]) or url}
    return {
        "id": row["id"], "conversationId": row["conversationId"], "senderType": kind,
        "senderUserId": row["senderUserId"], "senderPatientId": row["senderPatientId"],
        "senderName": name, "senderInitials": _initials(name), "senderAvatarUrl": avatar,
        "body": row["body"], "deliveryStatus": delivery, "attachment": attachment or None,
        "createdAt": iso_utc(row["createdAt"]),
    }


def _staff_target(row) -> dict:
    display = _full_name(row) or row["email"]
    return {
        "id": row["id"], "displayName": display, "initials": _initials(display),
        "avatarUrl": scoped(row["avatar"] or None, row["tenantId"]),
        "roleLabel": row["jobRole"] or row["roleName"] or "Staff",
        "departmentLabel": row["department"] or row["designation"] or "Tenant Team",
    }


def _patient_target(row, tenant_id: str) -> dict:
    if not row["id"]:  # NestJS fails on a link whose patient was deleted
        raise RuntimeError("patient link without a patient")
    display = row["fullName"] or row["email"] or "Patient"
    number = row["patientNumber"] if row["patientNumber"] is not None else row["email"]
    return {
        "id": row["id"], "displayName": display, "initials": _initials(display),
        "avatarUrl": scoped(row["avatar"] or None, tenant_id), "roleLabel": "Patient",
        "departmentLabel": number if number is not None else "Clinic Patient",
    }


def _conversation(row, viewer: str, unread: int, online: bool, members: int | None,
                  counterpart: dict | None, can_manage: bool) -> dict:
    kind, tenant_name, patient_name = row["type"], row["tenantName"], row["patientName"]
    other = counterpart or {}
    if kind == "platform_support":
        admin = viewer == "admin"
        display = (tenant_name or "Conversation") if admin else "Klinivate Support"
        role = "Tenant" if admin else "Platform Support"
        department = "Customer Success" if admin else "Support Team"
    elif kind == "tenant_internal":
        display, role, department = "Internal Team", "Tenant Internal", "Team Chat"
    elif kind == "tenant_group":
        display, role, department = row["subject"] or "Group", "Group", "Staff Group"
    elif kind == "tenant_staff":
        display = other.get("name") or row["subject"] or "Staff Chat"
        role, department = other.get("roleLabel") or "Staff", "Tenant Team"
    elif kind == "patient_staff":
        if viewer == "patient":
            display = other.get("name") or row["subject"] or "Clinic Staff"
            role = other.get("roleLabel") or "Clinic Staff"
            department = tenant_name or "Clinic"
        else:
            display = patient_name or "Patient"
            role, department = "Patient · Direct", "Direct chat"
    elif viewer == "patient":
        display, role, department = tenant_name or "Clinic Support", "Clinic Team", "Patient Care"
    else:
        display = patient_name or tenant_name or "Conversation"
        role, department = "Patient", "Patient Care"

    avatar = None
    if kind == "tenant_staff":
        avatar = other.get("avatarUrl")
    elif kind in PATIENT_TYPES:
        if viewer != "patient":
            avatar = scoped(row["patientAvatar"] or None, row["tenantId"])
        elif kind == "patient_staff":
            avatar = other.get("avatarUrl")
    preview = row["lastMessagePreview"]
    return {
        "id": row["id"], "type": kind, "status": row["status"], "tenantId": row["tenantId"],
        "tenantName": tenant_name, "patientId": row["patientId"], "patientName": patient_name,
        "displayName": display, "initials": _initials(display), "avatarUrl": avatar,
        "roleLabel": role, "departmentLabel": department,
        "lastMessage": "No messages yet" if preview is None else preview,
        "lastMessageAt": _local_iso(row["lastMessageAt"]), "unread": unread,
        "pinned": kind in ("platform_support", "tenant_internal"), "isOnline": online,
        "memberCount": members,
        "memberUserIds": list(row["memberUserIds"] or []) if kind == "tenant_group" else None,
        "canManage": can_manage,
    }


def _other_user(row, reader: Reader) -> str | None:
    if row["createdByUserId"] == reader.user_id:
        return row["assignedUserId"]
    return row["createdByUserId"]


def _online(row, reader: Reader) -> bool:
    tenant, patient, kind = row["tenantId"], row["patientId"], row["type"]
    viewer = reader.kind
    if kind == "patient_clinic":
        if viewer == "patient":
            return bool(tenant) and realtime.is_any_tenant_user_online(tenant)
        return bool(patient) and realtime.is_patient_online(patient)
    if kind == "tenant_staff":
        other = _other_user(row, reader)
        return bool(other) and realtime.is_user_online(other)
    if kind == "patient_staff":
        if viewer == "patient":
            staff = row["assignedUserId"]
            return bool(staff) and realtime.is_user_online(staff)
        return bool(patient) and realtime.is_patient_online(patient)
    if kind == "tenant_group":
        return any(u != reader.user_id and realtime.is_user_online(u)
                   for u in row["memberUserIds"] or [])
    if kind == "tenant_internal":
        return bool(tenant) and realtime.is_any_tenant_user_online(tenant, reader.user_id)
    if kind == "platform_support":
        if viewer == "admin":
            return bool(tenant) and realtime.is_any_tenant_user_online(tenant)
        return realtime.is_any_admin_online()
    return False


def _reader_match(reader: Reader) -> tuple[str, dict]:
    sql = '"readerType" = :readerType'
    params = {"readerType": reader.kind}
    for column, value in (("readerUserId", reader.user_id),
                          ("readerPatientId", reader.patient_id)):
        if value is None:
            sql += f' AND "{column}" IS NULL'
        else:
            sql += f' AND "{column}" = :{column}'
            params[column] = value
    return sql, params


def _unread(conn, row, reader: Reader) -> int:
    match, params = _reader_match(reader)
    read_at = repo.last_read_at(conn, row["id"], match, params)
    team = reader.kind == "tenant" and row["type"] in (
        "tenant_staff", "tenant_internal", "tenant_group")
    condition = ('"senderUserId" IS DISTINCT FROM :reader' if team
                 else '"senderType"::text != :reader')
    values = {"id": row["id"], "reader": reader.user_id if team else reader.kind}
    if read_at:
        # NestJS compares the local read time with the UTC createdAt as they are stored.
        condition += ' AND "createdAt" > :since'
        values["since"] = _millis(read_at)
    return repo.count_unread(conn, row["id"], condition, values)


def _map(conn, rows: list, reader: Reader) -> list[dict]:
    viewer = reader.kind
    others = {}
    for row in rows:
        other = None
        if row["type"] == "tenant_staff" and viewer == "tenant":
            other = _other_user(row, reader)
        elif row["type"] == "patient_staff" and viewer == "patient":
            other = row["assignedUserId"]
        if other:
            others[row["id"]] = other
    users = {}
    if others:
        users = {u["id"]: _staff_target(u) for u in repo.staff_by_ids(
            conn, list(set(others.values())))}
    result = []
    for row in rows:
        kind, tenant = row["type"], row["tenantId"]
        members = None
        if kind == "tenant_internal" and tenant:
            members = repo.count_active_staff(conn, tenant)
        elif kind == "tenant_group":
            members = len(row["memberUserIds"] or [])
        target = users.get(others.get(row["id"]))
        counterpart = target and {
            "name": target["displayName"], "roleLabel": target["roleLabel"],
            "avatarUrl": target["avatarUrl"]}
        can_manage = bool(viewer == "tenant" and kind == "tenant_group" and reader.user_id
                          and row["createdByUserId"] == reader.user_id)
        result.append(_conversation(row, viewer, _unread(conn, row, reader), _online(row, reader),
                                    members, counterpart, can_manage))
    return result


# --- finding and creating conversations ---------------------------------------

def _find(conn, where: str, **params):
    return repo.find_conversation(conn, where, **params)


def _by_id(conn, conversation_id: str):
    return _find(conn, BY_ID, id=conversation_id)


def _can_see(row, user_id: str) -> bool:
    if row["type"] == "tenant_staff":
        return user_id in (row["createdByUserId"], row["assignedUserId"])
    if row["type"] == "tenant_group":
        return user_id in (row["memberUserIds"] or [])
    if row["type"] == "patient_staff":
        return row["assignedUserId"] == user_id
    return True


def _for_tenant(conn, conversation_id: str, tenant_id: str, user_id: str):
    row = _find(conn, FOR_TENANT, id=conversation_id, t=tenant_id)
    if not row or not _can_see(row, user_id):
        raise not_found(NOT_FOUND)
    return row


def _for_admin(conn, conversation_id: str):
    row = _find(conn, FOR_ADMIN, id=conversation_id)
    if not row:
        raise not_found(NOT_FOUND)
    return row


def _for_patient(conn, conversation_id: str, patient_id: str):
    row = _find(conn, FOR_PATIENT, id=conversation_id, p=patient_id)
    if not row:
        raise not_found(NOT_FOUND)
    return row


def _conversation_for(conn, conversation_id: str, reader: Reader, tenant_id: str | None):
    if reader.kind == "admin":
        return _for_admin(conn, conversation_id)
    if reader.kind == "tenant":
        return _for_tenant(conn, conversation_id, tenant_id, reader.user_id)
    return _for_patient(conn, conversation_id, reader.patient_id)


def assert_socket_access(engine, user, conversation_id: str) -> None:
    with engine.connect() as conn:
        if user.type == "ADMIN":
            _for_admin(conn, conversation_id)
        elif user.type == "TENANT" and user.tenant_id:
            _for_tenant(conn, conversation_id, user.tenant_id, user.id)
        elif user.type == "PATIENT":
            _for_patient(conn, conversation_id, user.id)
        else:
            raise forbidden("Live chat access denied")


def _insert(engine, values: dict) -> str:
    row = {"patient": None, "assigned": None, "by_user": None, "by_patient": None,
           "members": [], **values}
    with engine.begin() as conn:
        return repo.insert_conversation(conn, row)


def _unhydrated(row) -> dict:
    """NestJS answers a chat it has just saved without loading its clinic or patient."""
    return {**row, "tenantName": None, "patientName": None, "patientAvatar": None}


def _save_unique(engine, values: dict, where: str, loaded: bool = True, **params):
    """Two requests may both find none; the loser gets the winner's row."""
    try:
        new_id = _insert(engine, values)
    except IntegrityError as error:
        if getattr(error.orig, "pgcode", None) != "23505":
            raise
        with engine.connect() as conn:
            found = _find(conn, where, **params)
        if not found:
            raise
        return found
    with engine.connect() as conn:
        row = _by_id(conn, new_id)
    return row if loaded else _unhydrated(row)


def _tenant_name(conn, tenant_id: str, fallback: str) -> str:
    name = repo.tenant_name(conn, tenant_id)
    return fallback if name is None else name


def _ensure_singleton(engine, user, kind: str, subject: str, preview: str) -> None:
    where = SINGLETON
    with engine.connect() as conn:
        if _find(conn, where, t=user.tenant_id, kind=kind):
            return
        name = _tenant_name(conn, user.tenant_id, "Tenant")
    _save_unique(engine, {
        "type": kind, "tenant": user.tenant_id, "subject": f"{name} {subject}",
        "preview": preview, "by_user": user.id}, where, t=user.tenant_id, kind=kind)


def _ensure_patient_clinic(engine, patient_id: str, tenant_id: str, tenant_name: str | None,
                           created_by: str | None):
    where = PATIENT_CLINIC
    with engine.connect() as conn:
        found = _find(conn, where, p=patient_id, t=tenant_id)
        if found:
            return found
        name = tenant_name
        if name is None:
            name = _tenant_name(conn, tenant_id, "Clinic")
    return _save_unique(engine, {
        "type": "patient_clinic", "tenant": tenant_id, "patient": patient_id,
        "subject": f"{name} chat", "preview": "Start a conversation with the clinic team",
        "by_user": created_by, "by_patient": None if created_by else patient_id},
        where, loaded=False, p=patient_id, t=tenant_id)


def _links(conn, patient_id: str) -> list:
    return repo.patient_links(conn, patient_id)


# --- lists and details ---------------------------------------------------------

def _listing(engine, where: str, reader: Reader, **params) -> list[dict]:
    with engine.connect() as conn:
        return _map(conn, repo.list_conversations(conn, where, **params), reader)


def list_tenant_conversations(engine, user) -> list[dict]:
    reader = Reader("tenant", user.id)
    mark_active(reader, user.tenant_id)
    _ensure_singleton(engine, user, "platform_support", "support",
                      "Start a conversation with Klinivate Support")
    _ensure_singleton(engine, user, "tenant_internal", "internal chat",
                      "Start an internal team conversation")
    return _listing(engine, TENANT_LIST, reader, t=user.tenant_id, u=user.id)


def list_admin_conversations(engine, user) -> list[dict]:
    reader = Reader("admin", user.id)
    mark_active(reader)
    return _listing(engine, ADMIN_LIST, reader)


def list_patient_conversations(engine, patient_id: str) -> list[dict]:
    reader = Reader("patient", patient_id=patient_id)
    mark_active(reader)
    with engine.connect() as conn:
        links = _links(conn, patient_id)
        existing = repo.existing_clinic_tenants(conn, patient_id)
    for link in links:
        if link["tenantId"] not in existing:
            _ensure_patient_clinic(engine, patient_id, link["tenantId"], link["name"], None)
    return _listing(engine, PATIENT_LIST, reader, p=patient_id)


def list_tenant_staff(engine, user) -> list[dict]:
    mark_active(Reader("tenant", user.id), user.tenant_id)
    with engine.connect() as conn:
        rows = repo.tenant_staff(conn, user.tenant_id)
    found = [{**_staff_target(r), "isOnline": realtime.is_user_online(r["id"])}
             for r in rows if r["id"] != user.id]
    return sorted(found, key=lambda x: locale_key(x["displayName"]))


def list_patient_contacts(engine, patient_id: str) -> list[dict]:
    mark_active(Reader("patient", patient_id=patient_id))
    with engine.connect() as conn:
        names = {link["tenantId"]: link["name"] for link in _links(conn, patient_id)}
        if not names:
            return []
        rows = repo.staff_of_tenants(conn, list(names))
    found = [{**_staff_target(r), "isOnline": realtime.is_user_online(r["id"]),
              "tenantId": r["tenantId"], "tenantName": names.get(r["tenantId"])} for r in rows]
    return sorted(found, key=lambda x: locale_key(x["displayName"]))


def _matches(target: dict, query: str) -> bool:
    joined = " ".join((target["displayName"], target["roleLabel"], target["departmentLabel"]))
    return query in joined.lower()


def search_staff(engine, user, query: str) -> list[dict]:
    query = query.strip().lower()
    if len(query) < 2:
        return []
    with engine.connect() as conn:
        rows = repo.search_staff(conn, user.tenant_id)
    found = [_staff_target(r) for r in rows if r["id"] != user.id]
    return [t for t in found if _matches(t, query)][:10]


def search_patients(engine, user, query: str) -> list[dict]:
    query = query.strip().lower()
    if len(query) < 2:
        return []
    with engine.connect() as conn:
        rows = repo.search_patients(conn, user.tenant_id)
    found = [_patient_target(r, user.tenant_id) for r in rows]
    return [t for t in found if _matches(t, query)][:10]


def _detail(engine, row, reader: Reader) -> dict:
    with engine.connect() as conn:
        mapped = _map(conn, [row], reader)[0]
        messages = repo.conversation_messages(conn, row["id"])
        states = repo.read_states(conn, row["id"])
    read_at = max((_millis(s["lastReadAt"]).astimezone(UTC) for s in states
                   if s["lastReadAt"] and _counterpart_state(row, reader, s)), default=None)

    def delivery(message) -> str:
        if reader.kind == "patient":
            own = message["senderType"] == "patient"
        else:
            own = (message["senderType"] == reader.kind
                   and message["senderUserId"] == reader.user_id)
        created = _millis(message["createdAt"]).replace(tzinfo=UTC)
        return "read" if own and read_at and read_at >= created else "delivered"

    return {"conversation": mapped, "messages": [_message(m, delivery(m)) for m in messages]}


def _counterpart_state(row, reader: Reader, state) -> bool:
    """Whose reading turns the viewer's ticks blue."""
    kind = state["readerType"]
    if reader.kind == "patient":
        return kind != "patient"
    if reader.kind == "admin":
        return kind == "tenant"
    if row["type"] in PATIENT_TYPES:
        return kind == "patient"
    if row["type"] == "platform_support":
        return kind == "admin"
    return kind == "tenant" and state["readerUserId"] != reader.user_id


def get_conversation(engine, conversation_id: str, reader: Reader,
                     tenant_id: str | None = None) -> dict:
    mark_active(reader, tenant_id)
    with engine.connect() as conn:
        row = _conversation_for(conn, conversation_id, reader, tenant_id)
    return _detail(engine, row, reader)


# --- groups and new chats --------------------------------------------------------

def _group_name(name: str | None) -> str:
    trimmed = " ".join((name or "").split())
    if not trimmed:
        raise bad_request("Group name is required")
    return trimmed[:80]


def _members(conn, requested: list, user) -> list[str]:
    # A null list is a TypeError here, as spreading it is in NestJS (500).
    ids = list(dict.fromkeys([user.id, *requested]))
    valid = repo.valid_staff_ids(conn, ids, user.tenant_id)
    if any(i not in valid for i in ids):
        raise bad_request("Some selected staff members were not found")
    return ids


def create_group(engine, user, dto: dict) -> dict:
    name = _group_name(dto["name"])
    with engine.connect() as conn:
        members = _members(conn, dto["memberUserIds"], user)
    if len(members) < 2:
        raise bad_request("Add at least one other staff member")
    new_id = _insert(engine, {
        "type": "tenant_group", "tenant": user.tenant_id, "subject": name,
        "preview": "Group created", "by_user": user.id, "members": members})
    with engine.connect() as conn:
        row = _by_id(conn, new_id)
    return _detail(engine, row, Reader("tenant", user.id))


def _group(conn, conversation_id: str, user):
    row = _for_tenant(conn, conversation_id, user.tenant_id, user.id)
    if row["type"] != "tenant_group":
        raise not_found("Group not found")
    return row


def update_group(engine, user, conversation_id: str, dto: dict) -> dict:
    with engine.begin() as conn:
        row = dict(_group(conn, conversation_id, user))
        if row["createdByUserId"] != user.id:
            raise forbidden("Only the group creator can edit it")
        if "name" in dto:
            row["subject"] = _group_name(dto["name"])
        if "memberUserIds" in dto:
            members = _members(conn, dto["memberUserIds"], user)
            if len(members) < 2:
                raise bad_request("A group needs at least one other member")
            row["memberUserIds"] = members
        repo.save_group(conn, row["id"], row["subject"], row["memberUserIds"], row["createdByUserId"])
    return _detail(engine, row, Reader("tenant", user.id))


def leave_group(engine, user, conversation_id: str) -> dict:
    with engine.begin() as conn:
        row = _group(conn, conversation_id, user)
        members = [u for u in row["memberUserIds"] or [] if u != user.id]
        created_by = row["createdByUserId"]
        if created_by == user.id:
            created_by = members[0] if members else None
        repo.save_group(conn, row["id"], row["subject"], members, created_by)
    return {"id": row["id"], "left": True}


def start_staff_conversation(engine, user, target_id: str) -> dict:
    if target_id == user.id:
        raise bad_request("Cannot start a chat with yourself")
    with engine.connect() as conn:
        staff = repo.tenant_staff_member(conn, target_id, user.tenant_id)
        if not staff:
            raise not_found("Staff member not found")
        row = _find(conn, STAFF_PAIR, t=user.tenant_id, u=user.id, o=staff["id"])
    if not row:
        name = _staff_target(staff)["displayName"]
        new_id = _insert(engine, {
            "type": "tenant_staff", "tenant": user.tenant_id, "assigned": staff["id"],
            "subject": name, "preview": f"Start a conversation with {name}", "by_user": user.id})
        with engine.connect() as conn:
            row = _unhydrated(_by_id(conn, new_id))
    return _detail(engine, row, Reader("tenant", user.id))


def start_patient_conversation(engine, user, patient_id: str) -> dict:
    with engine.connect() as conn:
        link = repo.tenant_link(conn, user.tenant_id, patient_id)
    if not link:
        raise not_found("Patient not found")
    row = _ensure_patient_clinic(engine, link["patientId"], user.tenant_id, link["name"], user.id)
    return _detail(engine, row, Reader("tenant", user.id))


def start_patient_staff_conversation(engine, patient_id: str, staff_id: str) -> dict:
    reader = Reader("patient", patient_id=patient_id)
    mark_active(reader)
    with engine.connect() as conn:
        staff = repo.active_staff_member(conn, staff_id)
        if not staff or not staff["tenantId"]:
            raise not_found("Staff member not found")
        linked = repo.patient_is_linked(conn, patient_id, staff["tenantId"])
        if not linked:
            raise not_found("Staff member not found")
        where = PATIENT_STAFF_CHAT
        keys = {"t": staff["tenantId"], "p": patient_id, "a": staff["id"]}
        row = _find(conn, where, **keys)
    if not row:
        name = _staff_target(staff)["displayName"]
        row = _save_unique(engine, {
            "type": "patient_staff", "tenant": staff["tenantId"], "patient": patient_id,
            "assigned": staff["id"], "subject": name,
            "preview": f"Start a conversation with {name}", "by_patient": patient_id},
            where, **keys)
    return _detail(engine, row, reader)


# --- messages ----------------------------------------------------------------

def _attachment(value, conversation) -> dict | None:
    # An empty list is still "an attachment" to JavaScript.
    if value is None:
        return None
    fields = value if isinstance(value, dict) else {}
    if fields.get("type") != "image":
        raise bad_request("Only image attachments are supported")
    data = fields["dataUrl"]
    if not data.startswith("data:image/"):
        raise bad_request("Image attachment is required")
    url = storage.save_base64_image(data, conversation["tenantId"] or "admin")
    return {"type": "image", "name": fields["name"].strip()[:255] or "image",
            "size": fields["size"].strip()[:40], "url": url}


def send_message(engine, conversation_id: str, dto: dict, reader: Reader,
                 tenant_id: str | None = None) -> dict:
    mark_active(reader, tenant_id)
    with engine.connect() as conn:
        conversation = _conversation_for(conn, conversation_id, reader, tenant_id)
    body = dto["body"].strip()
    attachment = _attachment(dto.get("attachment"), conversation)
    if not body and not attachment:
        raise bad_request("Message body or image is required")
    with engine.begin() as conn:
        saved = repo.insert_message(conn, {
            "c": conversation["id"], "t": conversation["tenantId"], "type": reader.kind,
            "u": reader.user_id, "p": reader.patient_id, "body": body,
            "attachment": json.dumps(attachment) if attachment else None})
        # lastMessageAt is an app-written column: local wall-clock, to the millisecond.
        at = _millis(saved["createdAt"]).replace(tzinfo=UTC).astimezone().replace(tzinfo=None)
        repo.update_last_message(
            conn, conversation["id"],
            (body or (attachment or {}).get("name") or "Image")[:240], at)
    with engine.connect() as conn:
        row = repo.message_by_id(conn, saved["id"])
    message = _message(row)
    realtime.broadcast(conversation["id"], {
        "type": "message.created", "conversationId": conversation["id"], "message": message})
    _notify(engine, conversation, row)
    return message


def _describe_sender(message) -> str:
    if not message["userFound"]:
        return "A colleague"
    return _full_name(message) or message["email"] or "A colleague"


def _notify(engine, conversation, message) -> None:
    """The other side hears on their bell unless they have the chat open; no message text."""
    tenant = conversation["tenantId"]
    if not tenant:
        return
    chat, kind = conversation["id"], conversation["type"]
    sender, sender_type = message["senderUserId"], message["senderType"]

    def away(*ids) -> list[str]:
        return [i for i in dict.fromkeys(ids)
                if i and i != sender and not realtime.is_user_in_conversation(chat, i)]

    def tell(title: str, said: str, **recipients) -> None:
        notices.notify_staff(
            engine, tenant, "staff_chat_message", title=title, message=said,
            entity_type=ENTITY, entity_id=chat, actor_id=sender, action_label="Open chat",
            **recipients)

    if kind == "tenant_staff":
        users = away(conversation["createdByUserId"], conversation["assignedUserId"])
        if users:
            tell("New chat message",
                 f"{_describe_sender(message)} sent you a message in live chat.", user_ids=users)
    elif kind == "tenant_group":
        users = away(*(conversation["memberUserIds"] or []))
        if users:
            tell(f"New message in {conversation['subject'] or 'your group'}",
                 f"{_describe_sender(message)} posted in a group chat.", user_ids=users)
    elif kind == "tenant_internal":
        tell("New team chat message", f"{_describe_sender(message)} posted in the team chat.",
             permission_slugs=["tenant:live_chat:read"])
    elif kind in PATIENT_TYPES:
        if sender_type == "tenant":
            _notify_patient(engine, conversation)
        elif sender_type != "patient":
            return
        elif kind == "patient_staff":
            users = away(conversation["assignedUserId"])
            if users:
                tell("New patient message",
                     "A patient sent you a direct message in live chat.", user_ids=users)
        elif conversation["assignedUserId"]:
            users = away(conversation["assignedUserId"])
            if users:
                tell("New patient message",
                     "A patient you are assigned to sent a message in live chat.", user_ids=users)
        else:
            tell("New patient message",
                 "A patient sent a message in live chat. Nobody is assigned to it yet.",
                 permission_slugs=["tenant:live_chat:update"])
    elif kind == "platform_support":
        if sender_type == "tenant":
            _notify_admins(engine, conversation, message)
        elif sender_type == "admin":
            creator = conversation["createdByUserId"]
            users = away(creator)
            recipients = {"user_ids": users} if users else (
                {} if creator else {"permission_slugs": ["tenant:live_chat:update"]})
            tell("Reply from Klinivate Support", "Klinivate Support replied in your support chat.",
                 **recipients)


def _notify_patient(engine, conversation) -> None:
    patient, tenant, chat = (conversation[k] for k in ("patientId", "tenantId", "id"))
    if not patient or realtime.is_patient_in_conversation(chat, patient):
        return
    try:
        with engine.begin() as conn:
            clinic = conversation["tenantName"]
            if clinic is None:
                clinic = _tenant_name(conn, tenant, "your clinic")
            values = {"patient": patient, "tenant": tenant, "entity": chat,
                      "title": f"New message from {clinic}",
                      "message": f"{clinic} sent you a message in chat.",
                      "url": f"/chat?id={chat}"}
            found = repo.find_patient_notification(conn, values)
            if found:
                repo.update_patient_notification(conn, {**values, "id": found})
            else:
                repo.insert_patient_notification(conn, values)
    except Exception as error:
        logger.warning("Patient chat notice for conversation %s was not delivered: %s",
                       chat, type(error).__name__)


def _notify_admins(engine, conversation, message) -> None:
    chat = conversation["id"]
    try:
        with engine.connect() as conn:
            admins = staff_notice.platform_admins(conn, ["admin:live_chat:read"])
            clinic = conversation["tenantName"]
            if clinic is None:
                clinic = _tenant_name(conn, conversation["tenantId"], "A clinic")
        for admin_tenant, users in admins.items():
            users = [u for u in users if u != message["senderUserId"]
                     and not realtime.is_user_in_conversation(chat, u)]
            if users:
                notices.notify_tenant_users(
                    engine, admin_tenant, users, title=f"New support chat from {clinic}",
                    message=(f"{_describe_sender(message)} at {clinic} sent a message in the"
                             " support chat."),
                    entity_type=ENTITY, entity_id=chat, action_label="Open live chat",
                    action_url="/support/live-chat")
    except Exception as error:
        logger.warning("Admin chat notice for conversation %s was not delivered: %s",
                       chat, type(error).__name__)


# --- read state and typing ---------------------------------------------------

def mark_read(engine, conversation_id: str, reader: Reader, tenant_id: str | None = None) -> dict:
    mark_active(reader, tenant_id)
    now = _millis(datetime.now())
    with engine.begin() as conn:
        _conversation_for(conn, conversation_id, reader, tenant_id)
        match, params = _reader_match(reader)
        found = repo.find_read_state(conn, conversation_id, match, params)
        if found:
            repo.update_read_state(conn, found, now)
        else:
            repo.insert_read_state(
                conn, conversation_id, reader.kind, reader.user_id, reader.patient_id, now)
    state = {"conversationId": conversation_id, "lastReadAt": _local_iso(now),
             "readerType": reader.kind, "readerUserId": reader.user_id,
             "readerPatientId": reader.patient_id}
    realtime.broadcast(conversation_id, {
        "type": "read.updated", "conversationId": conversation_id, "readState": state})
    _clear_notices(engine, conversation_id, reader)
    return state


def _clear_notices(engine, conversation_id: str, reader: Reader) -> None:
    try:
        if reader.patient_id:
            with engine.begin() as conn:
                repo.clear_patient_notices(
                    conn, datetime.now(), reader.patient_id, conversation_id)
        elif reader.user_id:
            notices.mark_entity_read(engine, reader.user_id, ENTITY, conversation_id)
    except Exception as error:
        logger.warning("Chat notices for conversation %s were not cleared: %s",
                       conversation_id, type(error).__name__)


def _actor(reader: Reader) -> str:
    return f"user:{reader.user_id}" if reader.user_id else f"patient:{reader.patient_id}"


def _typing_for(conversation_id: str, viewer: str) -> dict:
    now = time.monotonic()
    latest = None
    with _typing_lock:
        states = _typing.get(conversation_id)
        if states is not None:
            for actor, (seen, stamp) in list(states.items()):
                if now - seen > TYPING_TTL_SECONDS:
                    del states[actor]
                elif actor != viewer and (latest is None or seen > latest[0]):
                    latest = (seen, stamp)
            if not states:
                del _typing[conversation_id]
    return {"conversationId": conversation_id, "isTyping": latest is not None,
            "updatedAt": latest[1] if latest else None}


def get_typing(engine, conversation_id: str, reader: Reader,
               tenant_id: str | None = None) -> dict:
    mark_active(reader, tenant_id)
    with engine.connect() as conn:
        _conversation_for(conn, conversation_id, reader, tenant_id)
    return _typing_for(conversation_id, _actor(reader))


def set_typing(engine, conversation_id: str, is_typing: bool, reader: Reader,
               tenant_id: str | None = None) -> dict:
    mark_active(reader, tenant_id)
    with engine.connect() as conn:
        _conversation_for(conn, conversation_id, reader, tenant_id)
    actor = _actor(reader)
    with _typing_lock:
        states = _typing.setdefault(conversation_id, {})
        if is_typing:
            states[actor] = (time.monotonic(), iso_utc(datetime.now(UTC)))
        else:
            states.pop(actor, None)
    user_id = reader.user_id or reader.patient_id
    user_type = reader.kind.upper()
    realtime.broadcast(conversation_id, {
        "type": "typing.updated", "conversationId": conversation_id, "userId": user_id,
        "userType": user_type, "isTyping": is_typing}, skip=(user_id, user_type))
    return _typing_for(conversation_id, actor)
