"""Lab orders and their samples."""

from dataclasses import replace

from fastapi import Request
from sqlalchemy.engine import Engine

from app.core import clock
from app.common.guards.auth import User
from app.common.filters.errors import ApiError, bad_request, not_found
from app.common.pipes.pagination import parse_query
from app.modules.lab.repository import lab_repository as repo
from app.modules.lab.service import lab_common_service as common
from app.modules.lab.service import lab_csv_service as csv
from app.modules.lab.entity.lab_entity import ORDER_TRANSITIONS as _TRANSITIONS
from app.modules.lab.entity.lab_entity import ORDERS_CONFIG, SAMPLES_CONFIG
from app.modules.lab.service.lab_catalogue_service import generate_id


def _engine(request: Request) -> Engine:
    return request.app.state.engine


def page_orders(request: Request, user: User, results_only: bool = False, export: bool = False):
    query = parse_query(request)
    config = replace(ORDERS_CONFIG, max_limit=10000) if export else ORDERS_CONFIG
    if export:
        query = csv.export_query(query)
    where = ['o."tenantId" = :tenant']
    if results_only:
        where.append("o.status != 'Cancelled'")
    with _engine(request).connect() as conn:
        found, meta, links = repo.paginate_orders(conn, query, config, where, user.tenant_id)
        ids = [r["id"] for r in found]
        by_id = {o["id"]: o for o in repo.orders_by_ids(conn, ids)}
        data = [common.response(o)
                for o in common.full_orders(conn, [by_id[i] for i in ids], False)]
    return data, meta, links


def export_orders(request: Request, user: User) -> dict:
    data, _, _ = page_orders(request, user, export=True)
    return csv.export(
        "lab-orders",
        ["Order ID", "Order Date", "Patient", "Doctor", "Consultation ID", "Priority", "Status",
         "Tests", "Payment Status", "Total Amount"],
        [[o["id"], o["orderDate"], o["patientName"], o["doctorName"], o["consultationId"] or "",
          o["priority"], o["status"], "; ".join(t["shortName"] for t in o["tests"]),
          o["paymentStatus"], o["totalAmount"]] for o in data])


def export_results(request: Request, user: User) -> dict:
    data, _, _ = page_orders(request, user, results_only=True, export=True)
    lines = []
    for o in data:
        for t in o["tests"]:
            head = [o["id"], o["orderDate"], o["patientName"], o["doctorName"], o["status"],
                    t["testName"]]
            lines += [[*head, r["paramName"], r["value"], r["unit"], r["refRange"], r["flag"]]
                      for r in t["results"]] or [[*head, "", "", "", "", ""]]
    return csv.export(
        "lab-results",
        ["Order ID", "Order Date", "Patient", "Doctor", "Status", "Test", "Parameter", "Value",
         "Unit", "Reference Range", "Flag"], lines)


def get_order(request: Request, user: User, order_id: str) -> dict:
    return common.get_order(_engine(request), user.tenant_id, order_id)


# -- placing and editing --

def _assert_patient(conn, tenant: str, patient_id: str) -> None:
    if not repo.patient_linked(conn, tenant, patient_id):
        raise bad_request("Patient is not available for this tenant")


def _tests(conn, tenant: str, test_ids: list[str]) -> list[dict]:
    if not test_ids:
        raise bad_request("At least one test is required")
    if len(set(test_ids)) != len(test_ids):
        raise bad_request("Each test can be added to an order only once")
    found = repo.tests_of_order(conn, tenant, test_ids)
    if len(found) != len(test_ids):
        raise bad_request("One or more lab tests are invalid")
    return found


def _discount(value, subtotal: float) -> float:
    value = float(value or 0)
    if value < 0:
        raise bad_request("Discount must be 0 or more")
    if value > max(0.0, subtotal) + 0.005:
        raise bad_request("Discount cannot exceed subtotal amount")
    return int(value * 100 + 0.5) / 100


def _add_items(conn, order_id: str, tests: list[dict], status: str) -> None:
    for test in tests:
        repo.insert(conn, "lab_order_items", {
            "orderId": order_id, "testId": test["id"], "testName": test["name"],
            "shortName": test["shortName"], "price": test["price"], "status": status})


def _create_sample(conn, order: dict, tests: list[dict], patient: dict, by: str) -> None:
    compact = common.today().strftime("%Y%m%d")
    latest = repo.latest_sample_of_day(conn, f"SMP-{compact}-%")
    last = int(latest["id"].split("-")[-1]) if latest else 0
    sample_id = f"SMP-{compact}-{last + 1:03d}"
    sample_type = " + ".join(dict.fromkeys(t["sampleType"] for t in tests))
    container = " + ".join(dict.fromkeys(t["containerType"] for t in tests))
    repo.insert(conn, "lab_samples", {
        "id": sample_id, "tenantId": order["tenantId"], "labOrderId": order["id"],
        "patientName": patient["fullName"], "patientId": patient["id"],
        "patientAge": common.age(patient["dateOfBirth"]), "patientGender": patient["gender"],
        "sampleType": sample_type or "N/A", "containerType": container or "N/A",
        "barcode": f"BC-{compact}-{sample_id.split('-')[-1]}", "collectionDate": None,
        "collectedBy": None, "collectionSite": "In-Clinic", "status": "Pending Collection",
        "priority": order["priority"], "testNames": tuple(t["name"] for t in tests),
        "temperature": "Room Temp" if sample_type == "Blood" else "N/A",
        "volume": f"{max(len(tests) * 2, 2)} mL", "rejectionReason": None})
    repo.insert(conn, "lab_sample_timeline", {
        "sampleId": sample_id, "status": "Pending Collection", "timestamp": clock.now_local(),
        "performedBy": by, "notes": f"Lab order {order['id']} created"})
    repo.set_order_sample(conn, order["id"], sample_id)


def create(engine: Engine, user: User, dto: dict) -> dict:
    """createOrder; the IPD's lab orders come through here too."""
    tenant = user.tenant_id
    with engine.begin() as conn:
        _assert_patient(conn, tenant, dto["patientId"])
        if not repo.tenant_doctor(conn, tenant, dto["doctorId"]):
            raise bad_request("Doctor is not available for this tenant")
        tests = _tests(conn, tenant, [t["testId"] for t in dto["tests"]])
        subtotal = sum(float(t["price"]) for t in tests)
        discount = _discount(dto.get("discount"), subtotal)
        order_id = generate_id(conn, tenant, "lab_orders", "LAB")
        consultation = dto.get("consultationId")
        order = repo.insert(conn, "lab_orders", {
            "id": order_id, "tenantId": tenant, "patientId": dto["patientId"],
            "doctorId": dto["doctorId"],
            "consultationId": None if consultation is None else consultation.strip(),
            "admissionId": dto.get("admissionId"), "branchId": dto.get("branchId"),
            "orderDate": common.today() if dto.get("orderDate") is None else dto["orderDate"],
            "status": "Pending", "priority": dto.get("priority") or "Routine",
            "subtotal": subtotal, "discount": discount,
            "totalAmount": max(0, subtotal - discount),
            "paymentStatus": dto.get("paymentStatus") or "Pending",
            "notes": (dto.get("notes") or "").strip(),
            "clinicalNotes": (dto.get("clinicalNotes") or "").strip()})
        _add_items(conn, order_id, tests, "Pending")
        patient = repo.find_patient(conn, dto["patientId"])
        if not patient:
            raise ApiError(500, "Internal server error")
        doctor = repo.profile_name_row(conn, dto["doctorId"])
        _create_sample(conn, order, tests, patient,
                       common.profile_name(doctor) if doctor else "System")
        saved = common.response(common.find_order(conn, tenant, order_id))
    common.sync_invoice(engine, user, saved)
    created = common.get_order(engine, tenant, saved["id"])
    routine = created["priority"] == "Routine"
    ordered_by = f", ordered by {created['doctorName']}" if created["doctorName"] else ""
    common.notify_step(
        engine, user, "staff_lab_order_created", created["id"],
        permission=common.ORDERS_PERMISSION, branch_id=dto.get("branchId"),
        title="New lab order" if routine else f"New {created['priority']} lab order",
        message=common.describe(created["id"], created["patientName"],
                                [t["testName"] for t in created["tests"]]) + f"{ordered_by}.",
        kind="info" if routine else "warning")
    return created


def create_order(request: Request, user: User, dto: dict) -> dict:
    return create(_engine(request), user, dto)


def _subtotal(items: list[dict], tests: list[dict]) -> float:
    """labOrderSubtotal: a kept test keeps its price; an outside one is not billed."""
    total = 0.0
    for test in tests:
        item = next((i for i in items if i["testId"] == test["id"]), None)
        if item is None:
            total += float(test["price"])
        elif item["source"] != "EXTERNAL":
            total += float(item["price"])
    return total


def update_order(request: Request, user: User, order_id: str, dto: dict) -> dict:
    """The patient and doctor of an order do not change: in NestJS the loaded
    relations win over the new ids."""
    engine, tenant = _engine(request), user.tenant_id
    with engine.begin() as conn:
        order = common.find_order(conn, tenant, order_id)
        _assert_patient(conn, tenant, dto["patientId"])
        tests = _tests(conn, tenant, [t["testId"] for t in dto["tests"]])
        subtotal = _subtotal(order["items"], tests)
        discount = _discount(dto.get("discount"), subtotal)
        consultation = dto.get("consultationId")
        stored = common.order_row(conn, tenant, order_id)
        values = {
            "consultationId": None if consultation is None else consultation.strip(),
            "priority": dto.get("priority") or stored["priority"],
            "subtotal": subtotal, "discount": discount,
            "totalAmount": max(0, subtotal - discount),
            "paymentStatus": dto.get("paymentStatus") or stored["paymentStatus"],
            "notes": (dto.get("notes") or "").strip(),
            "clinicalNotes": (dto.get("clinicalNotes") or "").strip()}
        common.save(conn, "lab_orders", stored, values)
        if dto.get("orderDate") is not None:
            repo.set_order_date(conn, order_id, dto["orderDate"])
        _reconcile(conn, order, tests)
        saved = common.response(common.find_order(conn, tenant, order_id))
    common.sync_invoice(engine, user, saved)
    return common.get_order(engine, tenant, order_id)


def _reconcile(conn, order: dict, tests: list[dict]) -> None:
    wanted = {t["id"] for t in tests}
    kept = {i["testId"] for i in order["items"]}
    removed = [i for i in order["items"] if i["testId"] not in wanted]
    added = [t for t in tests if t["id"] not in kept]
    if not removed and not added:
        return
    if order["status"] in common.FINALISED:
        raise bad_request(
            f"The report for {order['id']} has already been issued, so its tests cannot be"
            " changed. Order the extra tests separately.")
    with_results = [i for i in removed if i["results"]]
    if with_results:
        names = ", ".join(i["testName"] for i in with_results)
        verb = "has" if len(with_results) == 1 else "have"
        raise bad_request(f"{names} already {verb} results and cannot be removed from the order.")
    if removed:
        repo.delete_items(conn, [i["id"] for i in removed])
    _add_items(conn, order["id"], added, order["status"])


def acknowledge(request: Request, user: User, order_id: str, note: str | None) -> dict:
    engine, tenant = _engine(request), user.tenant_id
    note = (note or "").strip()
    with engine.begin() as conn:
        order = common.find_order(conn, tenant, order_id)
        if order["status"] not in common.FINALISED:
            raise bad_request("The report can be marked received once the lab has it ready — this"
                              f" order is {order['status']}.")
        first = not order["reportAcknowledgedAt"]
        if first:
            by = common.actor_name(conn, user.id)
            repo.acknowledge_order(conn, order_id, clock.now_local(), user.id, by[:160] or None)
            common.timeline(conn, order_id, "ReportAcknowledged", status=order["status"],
                            recipient="doctor", detail=note or "Report received by the doctor",
                            by=by)
        result = common.response(common.find_order(conn, tenant, order_id))
    if first:
        verifier = order["verifiedBy"]
        quoted = f': "{note}"' if note else ""
        common.notify_step(
            engine, user, "staff_lab_report_acknowledged", order_id, user_ids=[verifier],
            permission=None if verifier else common.RESULTS_PERMISSION,
            branch_id=order["branchId"], title="Lab report received by doctor",
            message=f"{result['reportAcknowledgedByName'] or 'The doctor'} marked the report for "
                    f"{common.describe_order(order)} as received{quoted}.",
            kind="success")
    return result


def set_status(engine: Engine, user: User, order_id: str, status: str,
               observations: str | None = None) -> dict:
    tenant = user.tenant_id
    with engine.begin() as conn:
        order = common.find_order(conn, tenant, order_id)
        current = order["status"]
        cancelled = status == "Cancelled" and current != "Cancelled"
        if current != status and status not in _TRANSITIONS.get(current, ()):
            raise bad_request(f"Cannot change order from {current} to {status}")
        values = {"status": status}
        if observations is not None:
            values["labObservations"] = observations.strip()
        if status == "Sample Collected":
            values["sampleCollectedDate"] = common.today()
            values["collectedBy"] = common.actor_name(conn, user.id)
        if status == "Completed":
            values["completedDate"] = common.today()
        if status == "Delivered":
            values["deliveredDate"] = common.today()
        common.save(conn, "lab_orders", common.order_row(conn, tenant, order_id), values)
        repo.set_items_status(conn, order_id, status)
        sample = common.latest_sample(conn, tenant, order_id)
        mapped = common.sample_status_for(status)
        if sample and mapped:
            common.apply_sample_status(conn, sample, mapped, common.actor_name(conn, user.id))
        result = common.response(common.find_order(conn, tenant, order_id))
    if cancelled:
        common.notify_doctor(
            engine, user, order, "Lab order cancelled",
            f"The lab cancelled {common.describe_order(order)}. No report will follow.",
            "warning")
    return result


def update_status(request: Request, user: User, order_id: str, dto: dict) -> dict:
    return set_status(_engine(request), user, order_id, dto["status"], dto.get("labObservations"))


# -- samples --

def _samples(conn, samples: list[dict]) -> list[dict]:
    timeline: dict = {}
    for e in repo.sample_timeline(conn, [s["id"] for s in samples]):
        entry = {"status": e["status"], "timestamp": clock.iso(e["timestamp"]),
                 "performedBy": e["performedBy"]}
        if e["notes"] is not None:
            entry["notes"] = e["notes"]
        timeline.setdefault(e["sampleId"], []).append(entry)
    return [{
        **{k: s[k] for k in ("id", "labOrderId", "patientName", "patientId", "patientAge",
                             "patientGender", "sampleType", "containerType", "barcode")},
        "collectionDate": clock.iso(s["collectionDate"]),
        **{k: s[k] for k in ("collectedBy", "collectionSite", "status", "priority")},
        "testNames": s["testNames"] or [], "temperature": s["temperature"],
        "volume": s["volume"], "rejectionReason": s["rejectionReason"],
        "timeline": timeline.get(s["id"], []),
    } for s in samples]


def _sample(conn, tenant: str, sample_id: str) -> dict:
    row = repo.find_sample(conn, tenant, sample_id)
    if not row:
        raise not_found("Lab sample not found")
    return row


def page_samples(request: Request, user: User, export: bool = False):
    query = parse_query(request)
    config = replace(SAMPLES_CONFIG, max_limit=10000) if export else SAMPLES_CONFIG
    if export:
        query = csv.export_query(query)
    with _engine(request).connect() as conn:
        found, meta, links = repo.paginate_samples(conn, query, config, user.tenant_id)
        ids = [r["id"] for r in found]
        by_id = {s["id"]: s for s in repo.samples_by_ids(conn, ids)}
        data = _samples(conn, [by_id[i] for i in ids])
    return data, meta, links


def export_samples(request: Request, user: User) -> dict:
    data, _, _ = page_samples(request, user, export=True)
    return csv.export(
        "lab-samples",
        ["Sample ID", "Lab Order ID", "Patient", "Sample Type", "Barcode", "Collection Date",
         "Collection Site", "Priority", "Status", "Tests"],
        [[s["id"], s["labOrderId"], s["patientName"], s["sampleType"], s["barcode"],
          s["collectionDate"] or "", s["collectionSite"], s["priority"], s["status"],
          "; ".join(s["testNames"])] for s in data])


def get_sample(request: Request, user: User, sample_id: str) -> dict:
    with _engine(request).connect() as conn:
        return _samples(conn, [_sample(conn, user.tenant_id, sample_id)])[0]


def update_sample(request: Request, user: User, sample_id: str, dto: dict) -> dict:
    engine, tenant, status = _engine(request), user.tenant_id, dto["status"]
    with engine.begin() as conn:
        sample = _sample(conn, tenant, sample_id)
        rejected = status == "Rejected" and sample["status"] != "Rejected"
        changes = {"collectionSite": dto.get("collectionSite") or sample["collectionSite"]
                   or "In-Clinic"}
        for key in ("collectedBy", "temperature", "volume"):
            if dto.get(key):
                changes[key] = dto[key]
        if "rejectionReason" in dto:
            changes["rejectionReason"] = dto["rejectionReason"]
        by = dto.get("collectedBy")
        common.apply_sample_status(
            conn, sample, status, common.actor_name(conn, user.id) if by is None else by,
            dto.get("notes"), changes)
        order = repo.find_order_row(conn, tenant, sample["labOrderId"])
        collected = status in ("Collected", "Received at Lab")
        if order and collected and order["status"] == "Pending":
            collector = order["collectedBy"]
            if collector is None:
                collector = sample["collectedBy"] or common.actor_name(conn, user.id)
            _advance(conn, order, "Sample Collected", {"collectedBy": collector}, collector,
                     f"Sample collected ({sample_id})")
        elif order and status == "Processing" and order["status"] in (
                "Pending", "Sample Collected"):
            _advance(conn, order, "Processing", {}, common.actor_name(conn, user.id),
                     f"Processing started for sample {sample_id}")
        result = _samples(conn, [_sample(conn, tenant, sample_id)])[0]
    if rejected:
        with engine.connect() as conn:
            linked = repo.find_order_row(conn, tenant, result["labOrderId"])
            linked = common.full_orders(conn, [linked])[0] if linked else None
        if linked:
            reason = (dto.get("rejectionReason") or "").strip()
            common.notify_doctor(
                engine, user, linked, "Lab sample rejected",
                f"The lab rejected sample {result['id']} for {common.describe_order(linked)}"
                f"{f' ({reason})' if reason else ''}. A new sample is needed before it can be"
                " reported.", "warning")
    return result


def _advance(conn, order: dict, status: str, extra: dict, by: str, detail: str) -> None:
    """The order follows its sample."""
    common.save(conn, "lab_orders", order, {
        "status": status, "sampleCollectedDate": order["sampleCollectedDate"] or common.today(),
        **extra})
    repo.set_items_status(conn, order["id"], status)
    common.timeline(conn, order["id"], "StatusChange", status=status, by=by, detail=detail)
