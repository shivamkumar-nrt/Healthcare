"""Tests done at an outside lab, and that lab's reports."""

import math
import re
from datetime import UTC, datetime

from fastapi import Request
from sqlalchemy.engine import Engine

from app.common.guards.auth import User
from app.common.filters.errors import ApiError, bad_request, forbidden, not_found
from app.common.interceptors.response import iso_utc
from app.modules.lab.repository import lab_repository as repo
from app.modules.lab.service import lab_ai_service as ai
from app.modules.lab.service import lab_common_service as common
from app.modules.lab.service import lab_results_service as results
from app.modules.lab.entity.lab_entity import EXTERNAL_UPLOAD_MIME as _UPLOAD_MIME
from app.modules.lab.service.lab_flag_service import compute_flag, parse_float
from app.modules.patients.service import patients_documents_service as documents
from app.modules.patients.service import patients_files_service as files

_PAID = ("The lab bill is already paid — refund or adjust the outside tests on the invoice by"
         " hand.")


def _engine(request: Request) -> Engine:
    return request.app.state.engine


# -- the reports on a patient's record --

def _documents(conn, tenant: str, patient_id: str) -> list[dict]:
    return repo.external_documents(conn, tenant, patient_id)


def _summary(document: dict, tenant: str) -> dict:
    return {
        "id": document["id"], "title": document["title"],
        "fileUrl": common.tenant_url(document["storagePath"], tenant)
        if document["storagePath"] else None,
        "externalLabName": document["externalLabName"],
        "reportDate": common.day(document["reportDate"]), "labOrderId": document["labOrderId"],
        "uploadedByPatient": document["source"] == "PATIENT_PORTAL",
        "createdAt": iso_utc(document["createdAt"]), "aiExtraction": document["aiExtraction"],
    }


def _content(path: str | None, tenant: str) -> bytes | None:
    """The bytes of a file under the clinic's own uploads."""
    if not path or not path.startswith("/public/uploads/"):
        return None
    relative = path.removeprefix("/public/uploads/").split("?")[0]
    if any(part in ("..", "") for part in relative.split("/")):
        return None
    try:
        return files.public_dir().joinpath(tenant, "uploads", relative).read_bytes()
    except (OSError, ValueError):
        return None


def for_order(request: Request, user: User, order_id: str) -> list[dict]:
    with _engine(request).connect() as conn:
        order = common.order_row(conn, user.tenant_id, order_id)
        return [_summary(d, user.tenant_id)
                for d in _documents(conn, user.tenant_id, order["patientId"])]


def for_patient(request: Request, user: User, patient_id: str) -> list[dict]:
    with _engine(request).connect() as conn:
        return [_summary(d, user.tenant_id)
                for d in _documents(conn, user.tenant_id, patient_id)]


def generate(request: Request, user: User, patient_id: str, document_id: str) -> dict:
    engine, tenant = _engine(request), user.tenant_id
    with engine.connect() as conn:
        document = next((d for d in _documents(conn, tenant, patient_id)
                         if d["id"] == document_id), None)
    if not document:
        raise not_found("Outside lab report not found")
    content = _content(document["storagePath"], tenant)
    if not content:
        raise bad_request("The report file could not be read.")
    reading = ai.extract_full_report(
        engine, user, document["id"], document["mimeType"] or "application/pdf", content)
    if not reading["tests"]:
        raise bad_request("No test results could be read from this report.")
    tests = [{"testName": t["testName"], "results": [
        {**line, "flag": compute_flag(line["value"], line["refRange"])
         if line["refRange"] and _finite(line["value"]) else line["flag"]}
        for line in t["results"]]} for t in reading["tests"]]
    cached = document["aiExtraction"] or {}
    extraction = {
        "source": cached.get("source") or reading["source"], "tests": cached.get("tests") or [],
        "fullReport": {"generatedAt": datetime.now(UTC).isoformat(timespec="milliseconds")
                       .replace("+00:00", "Z"), "source": reading["source"], "tests": tests}}
    _save_extraction(engine, tenant, document["id"], extraction)
    return _summary({**document, "aiExtraction": extraction}, tenant)


def _finite(value: str) -> bool:
    number = parse_float(value)
    return number is not None and math.isfinite(number)


def _save_extraction(engine: Engine, tenant: str, document_id: str, extraction: dict) -> None:
    with engine.begin() as conn:
        repo.save_extraction(conn, tenant, document_id, extraction)


# -- marking tests as done outside --

async def report_form(request: Request) -> dict:
    """readExternalReportForm."""
    if not request.headers.get("content-type", "").lower().startswith("multipart"):
        raise bad_request("Send the outside report as multipart/form-data with a file.")
    fields, file = {}, None
    for name, value in (await request.form()).multi_items():
        if isinstance(value, str):
            fields[name] = value
        else:
            upload = files._upload(value)
            file = (upload.filename, upload.mimetype, await upload.read())
    if not file or not file[2]:
        raise bad_request("Attach the outside lab report.")
    day = fields.get("reportDate", "").strip() or None
    if day and not re.fullmatch(r"[0-9]{4}-[0-9]{2}-[0-9]{2}", day):
        raise bad_request("Report date must be YYYY-MM-DD.")
    return {
        "testIds": [t.strip() for t in fields.get("testIds", "").split(",") if t.strip()],
        "externalLabName": fields.get("externalLabName", "").strip()[:160] or None,
        "reportDate": day, "file": file,
    }


def _ids(test_ids: list[str]) -> list[str]:
    return [t for t in dict.fromkeys(i.strip() for i in test_ids) if t]


def _open_items(conn, tenant: str, order_id: str, test_ids: list[str]) -> tuple[dict, list]:
    order = common.find_order(conn, tenant, order_id)
    if order["status"] == "Cancelled":
        raise bad_request("This order is cancelled.")
    if order["status"] in common.FINALISED:
        raise bad_request(f"The report for {order['id']} has already been issued; its tests"
                          " cannot be changed.")
    items = [i for i in order["items"] if i["testId"] in test_ids]
    unknown = [t for t in test_ids if not any(i["testId"] == t for i in items)]
    if unknown:
        raise bad_request(f"Not on this order: {', '.join(unknown)}")
    return order, items


def _refuse(items: list[dict], wording: str) -> None:
    if items:
        names = ", ".join(i["testName"] for i in items)
        raise bad_request(f"{names} {'is' if len(items) == 1 else 'are'} {wording}.")


def _totals(conn, order: dict, outside: list[str]) -> None:
    """The clinic charges only for what its own lab runs."""
    subtotal = sum(float(i["price"]) for i in order["items"]
                   if i["source"] != "EXTERNAL" and i["testId"] not in outside)
    discount = min(float(order["discount"]), subtotal)
    repo.set_order_totals(conn, order["id"], subtotal, discount, max(0, subtotal - discount))


def _rebill(engine: Engine, user: User, order: dict) -> str | None:
    if order["paymentStatus"] == "Paid":
        return _PAID
    refreshed = common.get_order(engine, user.tenant_id, order["id"])
    common.sync_invoice(engine, user, refreshed)
    if all(t["source"] == "EXTERNAL" for t in refreshed["tests"]):
        return "Every test is done outside, so the lab invoice was cancelled."
    return None


def _outcome(engine: Engine, user: User, order: dict, count: int, message: str | None) -> dict:
    billing = _rebill(engine, user, order)
    return {"order": common.get_order(engine, user.tenant_id, order["id"]),
            "extractedValues": count, "aiMessage": message, "billingMessage": billing}


def _staff_only(user: User, message: str) -> None:
    if user.type == "PATIENT":
        raise forbidden(message)


def import_report(request: Request, user: User, order_id: str, form: dict) -> dict:
    engine, tenant = _engine(request), user.tenant_id
    _staff_only(user, "Only clinic staff can mark tests as done outside.")
    test_ids = _ids(form["testIds"])
    if not test_ids:
        raise bad_request("Choose the tests the outside lab did.")
    with engine.connect() as conn:
        order, items = _open_items(conn, tenant, order_id, test_ids)
    _refuse([i for i in items if i["verifiedAt"]], "already verified")

    lab_input = (form.get("externalLabName") or "").strip() or None
    size, mimetype, content = None, None, b""
    if form.get("file"):
        name, mimetype, content = form["file"]
        document_id = _store(engine, tenant, order, form, name, mimetype, content)
        size = len(content)
    elif form.get("documentId"):
        document_id = form["documentId"]
    else:
        raise bad_request("Attach the outside lab report, or choose one the patient uploaded.")
    with engine.connect() as conn:
        document = next((d for d in _documents(conn, tenant, order["patientId"])
                         if d["id"] == document_id), None)
    if not document:
        raise bad_request("That outside lab report is not on this patient's record.")
    if size is None:
        content = _content(document["storagePath"], tenant) or b""
        size = len(content)
        mimetype = document["mimeType"] or "application/pdf"
    lab = lab_input or document["externalLabName"] or None
    day = form.get("reportDate") or common.day(document["reportDate"])

    message, extraction = None, None
    cached = document["aiExtraction"]
    covers = bool(cached) and all(
        any(t["testId"] == i["testId"] and t["results"] for t in cached.get("tests", []))
        for i in items)
    if covers:
        extraction = cached
    elif not size:
        message = "The report file could not be read; enter the values by hand."
    else:
        try:
            with engine.connect() as conn:
                targets = [{"testId": i["testId"], "testName": i["testName"],
                            "parameters": [p["name"] for p in repo.parameter_names(
                                conn, i["testId"])]} for i in items]
            extraction = ai.extract(engine, user, order_id, targets, mimetype, content)
        except ApiError as error:
            message = f"AI could not read the report ({error.message}); enter the values by hand."

    with engine.begin() as conn:
        count = 0
        for item in items:
            repo.mark_item_external(conn, item["id"], lab, day, document_id)
            read = next((t["results"] for t in (extraction or {}).get("tests", [])
                         if t["testId"] == item["testId"]), [])
            lines = [line for line in read if str(line.get("value") or "").strip()]
            if lines:
                results.write_results(conn, order, item, lines)
                count += len(lines)
        _totals(conn, order, test_ids)
        if order["status"] == "Pending":
            repo.set_order_processing(conn, order_id)
        names = ", ".join(i["testName"] for i in items)
        read_note = f"AI read {count} value(s) for review" if count else "values to be entered"
        common.timeline(
            conn, order_id, "ExternalReportImported", by=common.actor_name(conn, user.id),
            detail=f"{names} done at {lab or 'an outside lab'}{f' ({day})' if day else ''};"
                   f" {read_note}")
        repo.link_document(conn, tenant, document_id, order_id, lab, day)
    if extraction and not covers:
        _save_extraction(engine, tenant, document_id, {
            "source": extraction["source"],
            "tests": [{"testId": t["testId"], "testName": next(
                (i["testName"] for i in items if i["testId"] == t["testId"]), t["testId"]),
                "results": t["results"]} for t in extraction["tests"]]})
    return _outcome(engine, user, order, count, message)


def _store(engine: Engine, tenant: str, order: dict, form: dict, name: str, mimetype: str,
           content: bytes) -> str:
    patient = documents.require_patient(engine, order["patientId"], tenant)
    files.assert_safe_upload(name, mimetype)
    if mimetype not in _UPLOAD_MIME:
        raise bad_request("Upload the outside lab report as a PDF, JPG, PNG or WebP.")
    lab = (form.get("externalLabName") or "").strip() or None
    document = documents.create_document(
        engine, patient, tenant, name, mimetype, content, kind="EXTERNAL_LAB_REPORT",
        source="PATIENT_UPLOAD",
        title=f"Outside lab report — {lab}" if lab else "Outside lab report",
        appointment_id=order["consultationId"])
    with engine.begin() as conn:
        repo.describe_document(conn, document["id"], order["id"], lab, form.get("reportDate"))
    return str(document["id"])


def link_report(request: Request, user: User, order_id: str, dto: dict) -> dict:
    return import_report(request, user, order_id, {
        "testIds": dto["testIds"], "externalLabName": dto.get("externalLabName"),
        "reportDate": dto.get("reportDate"), "documentId": dto["documentId"], "file": None})


def send_outside(request: Request, user: User, order_id: str, dto: dict) -> dict:
    engine, tenant = _engine(request), user.tenant_id
    _staff_only(user, "Only clinic staff can send tests to an outside lab.")
    test_ids = _ids(dto["testIds"])
    if not test_ids:
        raise bad_request("Choose the tests to send outside.")
    lab = (dto.get("externalLabName") or "").strip() or None
    with engine.begin() as conn:
        order, items = _open_items(conn, tenant, order_id, test_ids)
        _refuse([i for i in items if i["verifiedAt"] or i["source"] == "EXTERNAL"],
                "already verified or outside")
        ids = [i["id"] for i in items]
        repo.delete_results_of_items(conn, ids)
        repo.send_items_outside(conn, ids, lab)
        _totals(conn, order, test_ids)
        names = ", ".join(i["testName"] for i in items)
        common.timeline(
            conn, order_id, "ExternalReportImported", by=common.actor_name(conn, user.id),
            detail=f"{names} sent to {lab or 'an outside lab'}; report awaited")
    return _outcome(engine, user, order, 0, None)


def revert(request: Request, user: User, order_id: str, test_id: str) -> dict:
    engine, tenant = _engine(request), user.tenant_id
    with engine.begin() as conn:
        order = common.find_order(conn, tenant, order_id)
        item = next((i for i in order["items"] if i["testId"] == test_id), None)
        if not item or item["source"] != "EXTERNAL":
            raise bad_request("That test is not marked as done outside.")
        if item["verifiedAt"]:
            raise bad_request(f"{item['testName']} is already verified and cannot be changed.")
        repo.delete_results_of_item(conn, item["id"])
        repo.revert_item(conn, item["id"],
                         "Pending" if order["status"] == "Pending" else "Processing")
        subtotal = sum(float(i["price"]) for i in order["items"]
                       if i["source"] != "EXTERNAL" or i["id"] == item["id"])
        repo.set_order_totals_keep_discount(
            conn, order_id, subtotal, max(0, subtotal - min(float(order["discount"]), subtotal)))
        common.timeline(
            conn, order_id, "ExternalReportImported", by=common.actor_name(conn, user.id),
            detail=f"{item['testName']} moved back to the clinic's lab")
    refreshed = common.get_order(engine, tenant, order_id)
    if order["paymentStatus"] != "Paid":
        common.sync_invoice(engine, user, refreshed)
    return refreshed
