"""Entering and verifying results, and the report files the lab uploads."""

import hashlib
import logging

from fastapi import Request
from sqlalchemy.engine import Engine

from app.core import clock
from app.common.guards.auth import User
from app.common.filters.errors import ApiError, bad_request
from app.modules.lab.repository import lab_repository as repo
from app.modules.lab.service import lab_ai_service as ai
from app.modules.lab.service import lab_common_service as common
from app.modules.lab.service import lab_report_service as report
from app.modules.lab.entity.lab_entity import REPORT_MIME as _MIME
from app.modules.lab.service.lab_flag_service import compute_flag
from app.modules.patients.service import patients_files_service as files

logger = logging.getLogger("klinivate")

UNREAD = "Could not read the report automatically. Please enter the values manually."


def _engine(request: Request) -> Engine:
    return request.app.state.engine


def get_sheet(request: Request, user: User, order_id: str) -> dict:
    return common.get_order(_engine(request), user.tenant_id, order_id)


def outside_report(item: dict) -> bool:
    return item["source"] == "EXTERNAL" and bool(item["externalDocumentId"])


def write_results(conn, order: dict, item: dict, lines: list[dict]) -> None:
    """Replaces a test's values with these, flagged against the catalogue's ranges."""
    parameters = repo.parameters_of_test(conn, item["testId"])
    female = ((order["patient"] or {}).get("gender") or "").lower() == "female"
    repo.delete_results_of_item(conn, item["id"])
    for line in lines:
        parameter = next((p for p in parameters if p["name"] == line["paramName"]), None)
        ranges = [parameter["refRangeMale"], parameter["refRangeFemale"]] if parameter else []
        if female:
            ranges.reverse()
        ref_range = next((r for r in ranges if r), "")
        value = str(line["value"])
        repo.insert(conn, "lab_result_entries", {
            "orderItemId": item["id"], "paramName": line["paramName"], "value": value,
            "unit": (parameter["unit"] if parameter else None) or "", "refRange": ref_range,
            "flag": compute_flag(value, ref_range)})


def _filled(line: dict) -> bool:
    return str(line.get("value") or "").strip() != ""


def save(request: Request, user: User, order_id: str, dto: dict) -> dict:
    engine, tenant = _engine(request), user.tenant_id
    with engine.begin() as conn:
        order = common.find_order(conn, tenant, order_id)
        outside = {i["testId"] for i in order["items"] if i["source"] == "EXTERNAL"}
        in_house = any(t["testId"] not in outside and any(map(_filled, t["results"]))
                       for t in dto["tests"])
        if order["status"] == "Pending" and in_house:
            raise bad_request("Collect the sample before entering results — this order is still"
                              " Pending.")
        if order["status"] == "Cancelled":
            raise bad_request("This order is cancelled; results cannot be entered.")
        sample = common.latest_sample(conn, tenant, order_id) if in_house else None
        if sample and not sample["collectionDate"]:
            raise bad_request(f"Record the collection of sample {sample['id']} before entering"
                              " results.")
        if dto.get("labObservations") is not None:
            repo.set_observations(conn, order_id, dto["labObservations"].strip())
        for payload in dto["tests"]:
            item = next((i for i in order["items"] if i["testId"] == payload["testId"]), None)
            if not item:
                raise bad_request(f"Unknown test {payload['testId']}")
            # Verified results are locked; an outside report speaks for itself; a test
            # left blank is not a request to wipe it.
            lines = [line for line in payload["results"] if _filled(line)]
            if item["verifiedAt"] or outside_report(item) or not lines:
                continue
            write_results(conn, order, item, lines)
            repo.set_item_processing(conn, item["id"])
        if order["status"] == "Sample Collected":
            repo.set_order_processing(conn, order_id)
        saved = common.find_order(conn, tenant, order_id)
        response = common.response(saved)
    names = [next((i["testName"] for i in saved["items"] if i["testId"] == t["testId"]), None)
             for t in dto["tests"]]
    common.notify_step(
        engine, user, "staff_lab_results_to_verify", order_id,
        permission=common.RESULTS_PERMISSION, branch_id=saved["branchId"],
        title="Lab results to verify",
        message=f"Results were entered for {common.describe_order(saved, names)} and are waiting"
                " for verification.",
        url=common.RESULT_ENTRY_URL, label="Verify results")
    return response


def verify(request: Request, user: User, order_id: str, test_ids: list | None) -> dict:
    """Verifies the tests that are ready and sends the cumulative report."""
    engine, tenant = _engine(request), user.tenant_id
    with engine.begin() as conn:
        order = common.find_order(conn, tenant, order_id)
        items = order["items"]
        if not items:
            raise bad_request("Order has no tests to verify")
        requested = list(dict.fromkeys(test_ids)) if test_ids else None
        if requested:
            unknown = [t for t in requested if not any(i["testId"] == t for i in items)]
            if unknown:
                raise bad_request(f"Not on this order: {', '.join(map(str, unknown))}")
        candidates = [i for i in items if not i["verifiedAt"]
                      and (requested is None or i["testId"] in requested)]
        ready = [i for i in candidates if i["results"] or outside_report(i)]
        missing = [i["testName"] for i in candidates if i not in ready]
        if requested and missing:
            raise bad_request(f"Enter the results for {', '.join(missing)} before verifying.")
        if not ready:
            raise bad_request(
                "Every test on this order is already verified."
                if all(i["verifiedAt"] for i in items)
                else "Enter the results for at least one test before verifying.")
        now = clock.now_local()
        by = common.actor_name(conn, user.id)
        repo.verify_items(conn, [i["id"] for i in ready], now)
        done = sum(bool(i["verifiedAt"]) for i in items) + len(ready)
        final = done == len(items)
        names = ", ".join(i["testName"] for i in ready)
        if final:
            repo.report_ready(conn, order_id, common.today(), now, user.id)
            common.timeline(
                conn, order_id, "ResultsVerified", status="Report Ready", by=by,
                detail="Results entered and verified; report ready" if len(items) == len(ready)
                else f"{names} verified; all {len(items)} tests done, final report ready")
            common.sync_sample(conn, tenant, order_id, "Report Ready", by,
                               "Results entered and verified")
        else:
            status = "Processing" if order["status"] == "Sample Collected" else order["status"]
            repo.set_status_verifier(conn, order_id, status, user.id)
            common.timeline(
                conn, order_id, "ResultsVerified", status=status, by=by,
                detail=f"{names} verified; interim report ({done} of {len(items)} tests)")
    if final:
        message = f"The report for {common.describe_order(order)} is verified and ready."
    else:
        verb = "is" if len(ready) == 1 else "are"
        message = (f"{names} for {common.describe_order(order, [])} {verb} verified ({done} of"
                   f" {len(items)} tests); the rest are awaited.")
    common.notify_doctor(engine, user, order,
                         "Lab report ready" if final else "Interim lab report ready",
                         message, "success")
    try:
        report.send(engine, user, order_id, auto=True)
    except Exception as error:  # a failed delivery must not undo the verification
        logger.warning("Lab report auto-send failed for %s: %s", order_id, type(error).__name__)
    return common.get_order(engine, tenant, order_id)


# -- files --

async def report_file(request: Request) -> tuple[str, str, bytes]:
    """The one report file of an upload: (name, mime type, content)."""
    if not request.headers.get("content-type", "").lower().startswith("multipart"):
        raise bad_request("Request must be multipart/form-data with a file.")
    form = await request.form()
    part = next((v for _, v in form.multi_items() if not isinstance(v, str)), None)
    if part is None:
        raise bad_request("No file uploaded.")
    upload = files._upload(part)
    if upload.mimetype not in _MIME:
        raise bad_request("Unsupported file type. Upload a PDF, PNG, or JPEG.")
    content = await upload.read()
    if not content:
        raise bad_request("Uploaded file is empty.")
    return upload.filename, upload.mimetype, content


def upload(request: Request, user: User, order_id: str, file: tuple) -> dict:
    name, mimetype, content = file
    engine, tenant = _engine(request), user.tenant_id
    with engine.connect() as conn:
        order = common.find_order(conn, tenant, order_id)
    stored = f"{hashlib.sha256(content).hexdigest()[:20]}.{_MIME[mimetype]}"
    folder = files.public_dir().joinpath(tenant, "uploads", "lab-reports")
    try:
        folder.mkdir(parents=True, exist_ok=True)
        (folder / stored).write_bytes(content)
    except OSError:
        raise ApiError(500, "Could not save the lab report because upload storage is not"
                            " writable.") from None
    with engine.begin() as conn:
        repo.set_report_file(conn, order_id, f"/public/uploads/lab-reports/{stored}",
                             (name.strip() or stored)[:255], clock.now_local())
    common.notify_doctor(
        engine, user, order, "Lab report uploaded",
        f"A report file was uploaded for {common.describe_order(order)}.", "success")
    return common.get_order(engine, tenant, order_id)


def extract(request: Request, user: User, order_id: str, file: tuple) -> dict:
    _, mimetype, content = file
    engine = _engine(request)
    with engine.connect() as conn:
        order = common.find_order(conn, user.tenant_id, order_id)
        targets = [{"testId": i["testId"], "testName": i["testName"],
                    "parameters": [p["name"] for p in repo.parameter_names(
                        conn, i["testId"])]} for i in order["items"]]
    if not targets:
        raise bad_request("Order has no tests to extract into")
    found = ai.extract(engine, user, order_id, targets, mimetype, content)
    count = sum(len(t["results"]) for t in found["tests"])
    with engine.begin() as conn:
        common.timeline(
            conn, order_id, "AiExtraction",
            detail=f"AI ({found['source']}) extracted {count} value(s) from an uploaded report"
                   " for review", by=common.actor_name(conn, user.id))
    return found
