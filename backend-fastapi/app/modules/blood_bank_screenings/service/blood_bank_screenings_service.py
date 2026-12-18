"""Port of blood-bank-screenings.service.ts."""

import hashlib
from datetime import timedelta

from fastapi import Request
from sqlalchemy.engine import Engine

from app.core import storage
from app.core.blood_bank import codes, core, db, http
from app.core.blood_bank.utils import parse_date
from app.common.filters.errors import ApiError, not_found
from app.modules.blood_bank_screenings.repository import blood_bank_screenings_repository as repo
from app.modules.blood_bank_screenings.entity.blood_bank_screenings_entity import (
    CONFIG, ENTITY, REPORT_EXTENSIONS, REPORT_MAX_BYTES, TABLE)

def response(screening: dict) -> dict:
    return {
        **{k: screening[k] for k in ("id", "screeningNumber", "donorId", "bloodBankId",
                                     "sampleId", "testType", "result", "resultStatus",
                                     "performedByUserId", "verifiedByUserId", "remarks",
                                     "reportFileUrl", "reportFileName")},
        "donorNumber": screening["donorNumberRef"],
        "verified": screening["verifiedAt"] is not None,
        **{k: db.iso(screening[k]) for k in ("screenedAt", "verifiedAt", "reportUploadedAt",
                                             "createdAt", "updatedAt")},
    }


def list_screenings(request, tenant_id: str):
    with request.app.state.engine.connect() as conn:
        return http.list_page(conn, request, CONFIG, TABLE, tenant_id, response)


def _find(conn, tenant_id: str, screening_id: str, lock: bool = False) -> dict:
    screening = repo.find_screening(conn, tenant_id, screening_id, lock)
    if not screening:
        raise not_found("Screening not found")
    return screening


def _lock_mutable(conn, tenant_id: str, screening_id: str) -> dict:
    """A verified or cancelled screening is part of the donor's record and frozen."""
    screening = _find(conn, tenant_id, screening_id, lock=True)
    if screening["resultStatus"] == "CANCELLED":
        raise ApiError(409, "Screening is cancelled and cannot be changed")
    if screening["verifiedAt"] is not None:
        raise ApiError(409, "Screening is verified and cannot be changed")
    return screening


def get(engine: Engine, tenant_id: str, screening_id: str) -> dict:
    with engine.connect() as conn:
        return response(_find(conn, tenant_id, screening_id))


def create(engine: Engine, ctx: core.Ctx, dto: dict) -> dict:
    now = db.now()
    screened_at = parse_date(dto["screenedAt"]) if dto.get("screenedAt") else now
    if screened_at and screened_at > now + timedelta(minutes=5):
        raise http.bad_request("screenedAt cannot be in the future")
    with engine.begin() as conn:
        tenant = ctx.tenant_id
        donor = repo.find_donor(conn, tenant, dto["donorId"])
        if not donor:
            raise not_found("Donor not found")
        if donor["status"] != "ACTIVE":
            raise ApiError(409, "Donor is inactive")
        core.assert_blood_bank(conn, tenant, dto["bloodBankId"], require_active=True)
        core.require_master(conn, tenant, "TEST_TYPE", dto["testType"])
        number = codes.next_number(conn, tenant, "SCREENING", "SCR")
        with db.unique_conflict("Screening number already exists; retry the request"):
            saved = repo.insert_screening(conn, {
                "tenantId": tenant, "screeningNumber": number,
                "donorNumberRef": donor["donorNumber"], "donorId": donor["id"],
                "bloodBankId": dto["bloodBankId"], "screenedAt": screened_at,
                "sampleId": dto.get("sampleId"), "testType": dto["testType"], "result": None,
                "resultStatus": "PENDING", "remarks": dto.get("remarks"),
            })
        core.audit(conn, ctx, "CREATE", ENTITY, saved["id"], None, {
            "screeningNumber": number, "donorId": donor["id"], "testType": saved["testType"],
            "resultStatus": saved["resultStatus"]})
        return response(saved)


def record_result(engine: Engine, ctx: core.Ctx, screening_id: str, dto: dict) -> dict:
    with engine.begin() as conn:
        screening = _lock_mutable(conn, ctx.tenant_id, screening_id)
        saved = repo.update_screening(conn, screening, {
            "resultStatus": dto["resultStatus"],
            **{k: dto[k] for k in ("result", "sampleId", "remarks") if k in dto},
            "performedByUserId": ctx.user_id})
        core.audit(conn, ctx, "UPDATE", ENTITY, screening_id,
                   {"resultStatus": screening["resultStatus"]},
                   {"resultStatus": saved["resultStatus"]})
        return response(saved)


async def read_report(request: Request) -> tuple[str, str, bytes]:
    """The first file of the multipart body: (filename, mime type, content), already
    checked, before anything is written to disk."""
    if not request.headers.get("content-type", "").startswith("multipart/"):
        raise http.bad_request("Request must be multipart/form-data with a file.")
    form = await request.form()
    part = next((p for _, p in form.multi_items() if not isinstance(p, str)), None)
    if part is None:
        raise http.bad_request("No file uploaded.")
    # NestJS keeps the first 10 MB of a larger file and reports success.
    content = await part.read(REPORT_MAX_BYTES)
    mime_type = (part.content_type or "").split(";")[0].strip().lower()
    if mime_type not in REPORT_EXTENSIONS:
        raise http.bad_request("Unsupported file type. Upload a PDF, PNG, or JPEG.")
    if not content:
        raise http.bad_request("Uploaded file is empty.")
    return part.filename or "", mime_type, content


def upload_report(engine: Engine, ctx: core.Ctx, screening_id: str, filename: str,
                  mime_type: str, content: bytes) -> dict:
    with engine.begin() as conn:
        screening = _lock_mutable(conn, ctx.tenant_id, screening_id)
        stored = f"{hashlib.sha256(content).hexdigest()[:20]}.{REPORT_EXTENSIONS[mime_type]}"
        folder = storage.public_dir() / ctx.tenant_id / "uploads" / "blood-bank-reports"
        try:
            folder.mkdir(parents=True, exist_ok=True)
            (folder / stored).write_bytes(content)
        except OSError:
            raise ApiError(500, "Could not save the report because upload storage is not"
                                " writable.") from None
        saved = repo.update_screening(conn, screening, {
            "reportFileUrl": f"/public/uploads/blood-bank-reports/{stored}",
            "reportFileName": (filename.strip() or stored)[:255],
            "reportUploadedAt": db.now()})
        core.audit(conn, ctx, "UPDATE", ENTITY, screening_id,
                   {"reportFileName": screening["reportFileName"]},
                   {"reportFileName": saved["reportFileName"]})
        return response(saved)


def verify(engine: Engine, ctx: core.Ctx, screening_id: str) -> dict:
    with engine.begin() as conn:
        screening = _lock_mutable(conn, ctx.tenant_id, screening_id)
        if screening["resultStatus"] == "PENDING":
            raise ApiError(409, "A result must be recorded before the screening can be verified")
        saved = repo.update_screening(conn, screening,
                                       {"verifiedByUserId": ctx.user_id, "verifiedAt": db.now()})
        core.audit(conn, ctx, "STATUS_CHANGE", ENTITY, screening_id, {"verified": False},
                   {"verified": True, "resultStatus": saved["resultStatus"]})
        return response(saved)


def cancel(engine: Engine, ctx: core.Ctx, screening_id: str, reason: str) -> dict:
    with engine.begin() as conn:
        screening = _lock_mutable(conn, ctx.tenant_id, screening_id)
        remarks = "\n".join(x for x in (screening["remarks"], f"Cancelled: {reason}") if x)
        saved = repo.update_screening(conn, screening,
                                       {"resultStatus": "CANCELLED", "remarks": remarks})
        core.audit(conn, ctx, "STATUS_CHANGE", ENTITY, screening_id,
                   {"resultStatus": screening["resultStatus"]}, {"resultStatus": "CANCELLED"})
        return response(saved)
