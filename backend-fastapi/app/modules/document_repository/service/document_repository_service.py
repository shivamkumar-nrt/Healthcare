"""document-repository.service.ts."""

import re
from datetime import UTC, datetime

from sqlalchemy.engine import Connection, Engine

from app.core import iso_dates, mailer
from app.common.guards.auth import User
from app.common.filters.errors import bad_request, not_found
from app.core.jsnum import local_iso
from app.common.pipes.pagination import Config
from app.core.pagination_dates import date_filter
from app.common.interceptors.response import iso_utc
from app.core.staff_notice import channel_allowed
from app.modules.communication.service import communication_sending_service as sending
from app.modules.document_repository.repository import document_repository_repository as repo
from app.modules.document_repository.entity.document_repository_entity import (  # noqa: F401  (re-exported for callers)
    AI_POLICY, COPIES, COPY_PAGE, DISCLAIMER, EVENT, FOLDERS, LOG_PAGE, LOGS, TEMPLATE_PAGE,
    TEMPLATES)

def _str(value):
    return None if value is None else str(value)


def _template(row) -> dict:
    return {
        "id": str(row["id"]),
        **{key: row[key] for key in (
            "title", "folderKey", "subfolderKey", "language", "version", "approvalStatus", "tags",
            "placeholders", "content", "isLocked")},
        "authorId": _str(row["authorId"]),
        "approvedById": _str(row["approvedById"]),
        "approvedAt": local_iso(row["approvedAt"]),
        "createdAt": iso_utc(row["createdAt"]),
        "updatedAt": iso_utc(row["updatedAt"]),
    }


def _copy(row) -> dict:
    return {
        "id": str(row["id"]),
        "templateId": str(row["templateId"]),
        "patientId": str(row["patientId"]),
        "appointmentId": _str(row["appointmentId"]),
        **{key: row[key] for key in (
            "title", "templateVersion", "fieldValues", "renderedContent", "status",
            "attachmentContext")},
        "preparedById": str(row["preparedById"]),
        "approvedById": _str(row["approvedById"]),
        "approvedAt": local_iso(row["approvedAt"]),
        "createdAt": iso_utc(row["createdAt"]),
    }


def _log(row) -> dict:
    return {
        "id": str(row["id"]),
        "templateId": str(row["templateId"]),
        "patientCopyId": str(row["patientCopyId"]),
        "patientId": str(row["patientId"]),
        "appointmentId": _str(row["appointmentId"]),
        "channel": row["channel"],
        "recipient": row["recipient"],
        "transmittedById": str(row["transmittedById"]),
        "approvedById": _str(row["approvedById"]),
        "approvedAt": local_iso(row["approvedAt"]),
        "transmittedAt": local_iso(row["transmittedAt"]),
        "dispatchStatus": row["dispatchStatus"],
        "dispatchReason": row["dispatchReason"],
        "dispatchedAt": local_iso(row["dispatchedAt"]),
        "originalTemplateSnapshot": row["originalTemplateSnapshot"],
        "finalCopySnapshot": row["finalCopySnapshot"],
        "signatureLogs": row["signatureLogs"],
    }


def _now() -> datetime:
    """`new Date()` as node-postgres stores it, to the millisecond."""
    now = datetime.now(UTC)
    return iso_dates.local_naive(now.replace(microsecond=now.microsecond // 1000 * 1000))


def _page(conn: Connection, table: str, config: Config, mapper, query: dict, tenant_id,
          extra=(), params: dict | None = None) -> tuple:
    rows, meta, links = repo.page(conn, table, config, query, tenant_id, extra, params)
    return [mapper(row) for row in rows], meta, links


def list_templates(engine: Engine, user: User, query: dict) -> tuple:
    with engine.connect() as conn:
        return _page(conn, TEMPLATES, TEMPLATE_PAGE, _template, query, user.tenant_id)


def search_templates(engine: Engine, user: User, query: dict, term, language, folder) -> tuple:
    where, params = ['"approvalStatus" = \'APPROVED\''], {}
    if term and term.strip():
        params["term"] = f"%{term.strip()}%"
        where.append("(" + " OR ".join(f"{column} ILIKE :term" for column in (
            "title", "content", '"folderKey"', '"subfolderKey"', "CAST(tags AS text)")) + ")")
    if language:
        params["language"] = language
        where.append("language = :language")
    if folder:
        params["folder"] = folder
        where.append('"folderKey" = :folder')
    with engine.connect() as conn:
        return _page(
            conn, TEMPLATES, TEMPLATE_PAGE,
            lambda row: {**_template(row), "retrievalOnly": True, "aiPolicy": AI_POLICY},
            query, user.tenant_id, where, params)


def _assert_folder(folder, subfolder) -> None:
    if not any(f["key"] == folder and any(s["key"] == subfolder for s in f["subfolders"])
               for f in FOLDERS):
        raise bad_request("Invalid document repository folder")


def _string_list(values) -> list[str]:
    return list(dict.fromkeys(v.strip() for v in values or [] if v.strip()))


def _insert(conn: Connection, table: str, values: dict) -> dict:
    return repo.insert(conn, table, values)


def _write(conn: Connection, table: str, row_id, changes: dict) -> dict:
    """TypeORM save: updatedAt keeps the loaded value."""
    return repo.write(conn, table, row_id, changes)


def _save(conn: Connection, table: str, row: dict, changes: dict) -> dict:
    """Writes only what differs, as TypeORM's save does."""
    changed = {k: v for k, v in changes.items()
               if (_str(row[k]) if k.endswith("ById") else row[k]) != v}
    return _write(conn, table, row["id"], changed) if changed else row


def create_template(engine: Engine, user: User, dto: dict) -> dict:
    _assert_folder(dto["folderKey"], dto["subfolderKey"])
    values = {
        "tenantId": user.tenant_id,
        "title": dto["title"].strip(),
        "folderKey": dto["folderKey"],
        "subfolderKey": dto["subfolderKey"],
        "version": (dto.get("version") or "").strip() or "v1.0",
        "approvalStatus": "DRAFT",
        "tags": _string_list(dto.get("tags")),
        "placeholders": _string_list(dto.get("placeholders")),
        "content": dto["content"],
        "isLocked": True,
        "authorId": user.id,
    }
    if "language" in dto:  # an explicit null reaches the column and fails there
        values["language"] = dto["language"]
    with engine.begin() as conn:
        row = _insert(conn, TEMPLATES, values)
    return _template(row)


def _find(conn: Connection, table: str, row_id, tenant_id, missing: str) -> dict:
    # A malformed id fails in the database (500), as NestJS has no UUID pipe here.
    row = repo.find_row(conn, table, row_id, tenant_id)
    if not row:
        raise not_found(missing)
    return dict(row)


def _find_template(conn: Connection, template_id, tenant_id) -> dict:
    return _find(conn, TEMPLATES, template_id, tenant_id, "Document repository template not found")


def update_template(engine: Engine, user: User, template_id: str, dto: dict) -> dict:
    with engine.begin() as conn:
        row = _find_template(conn, template_id, user.tenant_id)
        folder, subfolder = dto.get("folderKey"), dto.get("subfolderKey")
        _assert_folder(row["folderKey"] if folder is None else folder,
                       row["subfolderKey"] if subfolder is None else subfolder)
        changes = {key: dto[key] for key in ("folderKey", "subfolderKey", "language")
                   if key in dto}
        # A null title, version or content is a TypeError or a NOT NULL fault: 500, as NestJS.
        if "title" in dto:
            changes["title"] = dto["title"].strip()
        if "version" in dto:
            changes["version"] = dto["version"].strip() or row["version"]
        for key in ("tags", "placeholders"):
            if key in dto:
                changes[key] = _string_list(dto[key])
        if "content" in dto:
            changes |= {"content": dto["content"], "approvalStatus": "DRAFT",
                        "approvedById": None, "approvedAt": None}
        elif "approvalStatus" in dto:
            if dto["approvalStatus"] == "APPROVED":
                raise bad_request(
                    "Use the approval endpoint to approve document repository templates")
            changes["approvalStatus"] = dto["approvalStatus"]
        row = _save(conn, TEMPLATES, row, changes)
    return _template(row)


def approve_template(engine: Engine, user: User, template_id: str) -> dict:
    with engine.begin() as conn:
        row = _find_template(conn, template_id, user.tenant_id)
        row = _save(conn, TEMPLATES, row, {
            "approvalStatus": "APPROVED", "approvedById": user.id, "approvedAt": _now(),
            "isLocked": True})
    return _template(row)


def delete_template(engine: Engine, user: User, template_id: str) -> dict:
    with engine.begin() as conn:
        row = _find_template(conn, template_id, user.tenant_id)
        row = _save(conn, TEMPLATES, row, {"approvalStatus": "ARCHIVED"})
        repo.soft_delete(conn, TEMPLATES, row["id"])
    return _template(row)


def _find_patient(conn: Connection, patient_id, tenant_id) -> dict:
    row = repo.find_patient(conn, patient_id, tenant_id)
    if not row:
        raise not_found("Patient not found")
    return dict(row)


def _field_text(value) -> str:
    if isinstance(value, str):
        return value
    if isinstance(value, bool):
        return "true" if value else "false"
    if isinstance(value, (int, float)):
        return str(int(value)) if float(value).is_integer() else repr(value)
    return ""


def _rendered(conn: Connection, tenant_id, template: dict, fields: dict, patient: dict) -> str:
    branding = repo.branding(conn, tenant_id) or {}

    def pick(key, fallback):
        return fallback if fields.get(key) is None else fields[key]

    values = {**fields, "patientName": pick("patientName", patient["fullName"]),
              "patientId": pick("patientId", patient["patientNumber"]),
              "date": pick("date", f"{datetime.now(UTC):%Y-%m-%d}")}
    content = re.sub(r"\{\{\s*([a-zA-Z0-9_.-]+)\s*\}\}",
                     lambda m: _field_text(values.get(m[1])), template["content"])
    lines = [
        "Clinic" if branding.get("appName") is None else branding["appName"],
        f"Phone: {branding['phoneNumber']}" if branding.get("phoneNumber") else None,
        f"Email: {branding['supportEmail']}" if branding.get("supportEmail") else None,
        f"Website: {branding['website']}" if branding.get("website") else None,
        "", content, "", DISCLAIMER,
    ]
    return "\n".join(line for line in lines if line is not None)


def personalize_template(engine: Engine, user: User, template_id: str, dto: dict) -> dict:
    with engine.begin() as conn:
        template = _find_template(conn, template_id, user.tenant_id)
        if template["approvalStatus"] != "APPROVED":
            raise bad_request(
                "Only approved document repository templates can be personalized or shared")
        patient = _find_patient(conn, dto["patientId"], user.tenant_id)
        fields = dto.get("fieldValues") or {}
        row = _insert(conn, COPIES, {
            "tenantId": user.tenant_id,
            "templateId": str(template["id"]),
            "patientId": str(patient["id"]),
            "appointmentId": dto.get("appointmentId"),
            "title": (dto.get("title") or "").strip() or template["title"],
            "templateVersion": template["version"],
            "fieldValues": fields,
            "renderedContent": _rendered(conn, user.tenant_id, template, fields, patient),
            "status": "DRAFT",
            "attachmentContext": dto.get("attachmentContext") or "PATIENT_RECORD",
            "preparedById": user.id,
        })
    return _copy(row)


def share_template(engine: Engine, user: User, template_id: str, dto: dict) -> dict:
    copy = personalize_template(engine, user, template_id, dto)
    return share_copy(engine, user, copy["id"], dto)


def _template_snapshot(row: dict) -> dict:
    full = _template(row)
    return {key: full[key] for key in (
        "id", "title", "folderKey", "subfolderKey", "language", "version", "approvalStatus",
        "tags", "placeholders", "content", "approvedById", "approvedAt")}


def _copy_snapshot(row: dict) -> dict:
    full = _copy(row)
    return {key: full[key] for key in (
        "id", "templateId", "patientId", "appointmentId", "title", "templateVersion",
        "fieldValues", "renderedContent", "attachmentContext", "preparedById", "approvedById",
        "approvedAt")}


def share_copy(engine: Engine, user: User, copy_id: str, dto: dict) -> dict:
    with engine.begin() as conn:
        copy = _find(conn, COPIES, copy_id, user.tenant_id,
                     "Patient-specific document copy not found")
        _find_patient(conn, copy["patientId"], user.tenant_id)
        template = _find_template(conn, copy["templateId"], user.tenant_id)
        now = _now()
        copy = _save(conn, COPIES, copy, {
            "status": "SHARED",
            "approvedById": _str(copy["approvedById"]) or user.id,
            "approvedAt": copy["approvedAt"] or now,
        })
    channel, recipient = dto["channel"], dto["recipient"].strip()
    with engine.begin() as conn:
        log = _insert(conn, LOGS, {
            "tenantId": user.tenant_id,
            "templateId": str(template["id"]),
            "patientCopyId": str(copy["id"]),
            "patientId": str(copy["patientId"]),
            "appointmentId": _str(copy["appointmentId"]),
            "channel": channel,
            "recipient": recipient,
            "transmittedById": user.id,
            "approvedById": _str(copy["approvedById"]),
            "approvedAt": copy["approvedAt"],
            "transmittedAt": now,
            "dispatchStatus": "LOGGED",
            "originalTemplateSnapshot": _template_snapshot(template),
            "finalCopySnapshot": _copy_snapshot(copy),
            "signatureLogs": dto.get("signatureLogs") or [],
        })
    status, reason = _send(engine, user.tenant_id, template, copy, channel, recipient)
    with engine.begin() as conn:
        log = _write(conn, LOGS, log["id"], {
            "dispatchStatus": status, "dispatchReason": reason,
            "dispatchedAt": _now() if status == "SENT" else None})
    return _log(log)


def _send(engine: Engine, tenant_id, template: dict, copy: dict, channel: str, recipient: str):
    """sendSingleChannel for the document_repository_shared event."""
    channel = "email" if channel == "EMAIL" else "whatsapp"
    with engine.connect() as conn:
        settings = mailer.settings_row(conn, tenant_id)
    if not settings:
        return "SKIPPED", "notification_settings_missing"
    if not channel_allowed(settings, EVENT, channel):
        return "SKIPPED", "channel_disabled"
    return sending.deliver_and_log(
        engine, settings, tenant_id, EVENT, channel, recipient,
        title=f"{template['title']} shared", message=copy["renderedContent"],
        entity_type="document_repository_patient_copy", entity_id=str(copy["id"]),
        source="document_repository")


def _check_patient_filter(conn: Connection, user: User, query: dict) -> None:
    patient = (query["filter"] or {}).get("patientId")
    if patient:
        _find_patient(conn, patient, user.tenant_id)


def list_copies(engine: Engine, user: User, query: dict) -> tuple:
    with engine.connect() as conn:
        _check_patient_filter(conn, user, query)
        return _page(conn, COPIES, COPY_PAGE, _copy, query, user.tenant_id)


def list_share_logs(engine: Engine, user: User, query: dict) -> tuple:
    params: dict = {}
    where = date_filter(query, "transmittedAt", '"transmittedAt"', ("$gte", "$lte"), params)
    with engine.connect() as conn:
        _check_patient_filter(conn, user, query)
        return _page(conn, LOGS, LOG_PAGE, _log, query, user.tenant_id, where, params)


def shortcuts(engine: Engine, user: User) -> dict:
    with engine.connect() as conn:
        used = repo.most_used_template_ids(conn, user.tenant_id)
        found = repo.templates_by_ids(conn, used) if used else {}
        recent = repo.recent_logs(conn, user.tenant_id)
    return {"mostUsed": [_template(found[i]) for i in used if i in found],
            "recentlyShared": [_log(row) for row in recent]}
