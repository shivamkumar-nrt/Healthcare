"""Payer-facing documents. The files are PHI: kept outside public/, served only through here."""

import base64
import hashlib
import os
from datetime import UTC, datetime
from pathlib import Path
from uuid import uuid4

from fastapi import Request
from sqlalchemy.engine import Connection, Engine

from app.core import insurance_gateway as gateway
from app.common.guards.auth import User
from app.core.branches import resolve_branch_for_write
from app.common.filters.errors import bad_request, not_found
from app.core.insurance import iso, journal
from app.core.storage import assert_safe_upload
from app.modules.insurance_documents.repository import insurance_documents_repository as repo
from app.modules.insurance_documents.entity.insurance_documents_entity import ENTITY, LINKED


def _root() -> Path:
    return Path.cwd() / "private-storage" / "insurance-documents"


def _linked(conn: Connection, entity_type: str, entity_id: str, tenant_id: str,
            branch_id: str) -> dict | None:
    found = LINKED.get(entity_type)
    record = None if found is None else repo.load_row(conn, found[0], entity_id, tenant_id)
    if record is None or record["branchId"] != branch_id:
        return None
    return {"reference": record[found[1]]}


def _response(conn: Connection, entity: dict) -> dict:
    linked = _linked(conn, entity["entityType"], entity["entityId"], entity["tenantId"],
                     entity["branchId"])
    branch = entity.get("branch")
    status = entity["vingsSyncStatus"]
    return {
        **{k: entity[k] for k in
           ("id", "branchId", "entityType", "entityId", "documentType", "fileName", "mimeType",
            "fileSize", "verificationStatus", "verifiedAt", "rejectionReason", "vingsDocumentId",
            "vingsSyncedAt", "createdAt", "updatedAt")},
        "branchName": None if branch is None else branch["name"],
        "entityReference": None if linked is None else linked["reference"],
        "vingsSyncStatus": "NOT_APPLICABLE" if status is None else status,
    }


def _out(response: dict) -> dict:
    return {**response, **{k: iso(response[k]) for k in
                           ("verifiedAt", "vingsSyncedAt", "createdAt", "updatedAt")}}


def _find(conn: Connection, user: User, row_id: str) -> dict:
    return repo.find_document(conn, user, row_id)


def list_rows(engine: Engine, user: User, request: Request, query: dict):
    with engine.connect() as conn:
        rows, meta, links = repo.paginate_documents(conn, request, user, query)
        data = [_out(_response(conn, repo.hydrate(conn, row["id"]))) for row in rows]
    return data, meta, links


def get(engine: Engine, user: User, row_id: str) -> dict:
    with engine.connect() as conn:
        return _out(_response(conn, _find(conn, user, row_id)))


def upload(engine: Engine, user: User, request: Request, fields: dict, filename: str,
           mimetype: str, data: bytes) -> dict:
    entity_type, entity_id = fields["entityType"], fields["entityId"]
    with engine.begin() as conn:
        branch_id = resolve_branch_for_write(conn, user, fields["branchId"])
        if not _linked(conn, entity_type, entity_id, user.tenant_id, branch_id):
            raise bad_request("Selected record does not belong to this branch.")
        assert_safe_upload(filename, mimetype)
        extension = filename.split(".")[-1].lower() or "bin"
        name = f"{hashlib.sha256(data).hexdigest()[:16]}-{uuid4()}.{extension}"
        key = os.path.join(user.tenant_id, branch_id, entity_type, entity_id, name)
        target = _root() / key
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_bytes(data)

        row_id = repo.insert(conn, {
            "tenantId": user.tenant_id, "branchId": branch_id, "entityType": entity_type,
            "entityId": entity_id, "documentType": fields["documentType"], "fileName": filename,
            "mimeType": mimetype or "application/octet-stream", "fileSize": len(data),
            "storageKey": key, "verificationStatus": "PENDING"})
        hydrated = _find(conn, user, row_id)
        journal(conn, request, user, "CREATE", ENTITY, row_id, None, hydrated)
        return _out(_response(conn, hydrated))


def verify(engine: Engine, user: User, request: Request, row_id: str, dto_: dict) -> dict:
    with engine.begin() as conn:
        entity = _find(conn, user, row_id)
        if entity["verificationStatus"] != "PENDING":
            raise bad_request("Only a pending document can be verified.")
        rejected = dto_["status"] == "REJECTED"
        reason = (dto_.get("rejectionReason") or "").strip()
        if rejected and not reason:
            raise bad_request("A rejection reason is required when rejecting a document.")
        old = _response(conn, entity)
        repo.save(conn, user, entity["id"], {
            "verificationStatus": dto_["status"],
            "rejectionReason": reason if rejected else None, "verifiedAt": datetime.now(UTC)})
        hydrated = _find(conn, user, entity["id"])
        journal(conn, request, user, "UPDATE", ENTITY, entity["id"], old, hydrated)
        return _out(_response(conn, hydrated))


def remove(engine: Engine, user: User, request: Request, row_id: str) -> dict:
    with engine.begin() as conn:
        entity = _find(conn, user, row_id)
        old = _response(conn, entity)
        repo.soft_delete(conn, user.tenant_id, entity["id"])
        try:
            (_root() / entity["storageKey"]).unlink(missing_ok=True)
        except OSError:
            pass  # the row is gone either way; a stray file is not worth failing for
        journal(conn, request, user, "DELETE", ENTITY, entity["id"], old, None)
        return _out(old)


def download(engine: Engine, user: User, row_id: str) -> tuple[bytes, str, str]:
    with engine.connect() as conn:
        entity = _find(conn, user, row_id)
    path = _root() / entity["storageKey"]
    if not path.is_file():
        raise not_found("Document file is missing from storage")
    return path.read_bytes(), entity["fileName"], entity["mimeType"]


def _vings_reference(conn: Connection, user: User, document: dict) -> str:
    found = LINKED.get(document["entityType"])
    record = None
    if found and found[2]:
        record = repo.load_row(conn, found[0], document["entityId"], user.tenant_id)
    if record is None:
        return f"VINGS-DOC-REF-{document['entityId'][:8]}"
    named = next((record[c] for c in found[2] if record[c]), None)
    return named or f"VINGS-{found[3]}-{record['id'][:8]}"


def sync_vings(engine: Engine, user: User, request: Request, row_id: str) -> dict:
    with engine.begin() as conn:
        document = _find(conn, user, row_id)
        path = _root() / document["storageKey"]
        result = gateway.vings(conn, user.tenant_id, document["branchId"], "document", {
            "vingsReferenceId": _vings_reference(conn, user, document),
            "documentType": document["documentType"], "fileName": document["fileName"],
            "mimeType": document["mimeType"],
            "fileContentBase64": base64.b64encode(path.read_bytes()).decode()
            if path.is_file() else None,
            "fileSize": document["fileSize"],
            "remarks": f"Document synced from EMR: {document['fileName']}"
                       f" ({document['documentType']})"})
        old = dict(document)
        repo.save(conn, user, document["id"], {
            "vingsDocumentId": result["vingsDocumentId"],
            "vingsSyncStatus": "SYNCED" if result["status"] == "UPLOADED" else "FAILED",
            "vingsSyncedAt": datetime.now(UTC)})
        saved = _find(conn, user, document["id"])
        journal(conn, request, user, "UPDATE", ENTITY, document["id"], old, saved)
        return _out(_response(conn, saved))
