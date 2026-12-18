"""Posting charges from the chart and from a package (syncAdmission, syncPackageLines)."""

from datetime import datetime

from sqlalchemy.engine import Connection, Engine

from app.core import ipd_second as db
from app.modules.appointments.repository import appointments_repository as records
from app.modules.ipd_billing.repository import ipd_billing_ledger_repository as repo
from app.modules.ipd_billing.service import ipd_billing_money_service as money
from app.modules.ipd_billing.entity.ipd_billing_entity import AUTO_SOURCE


def lock_admission(conn: Connection, admission_id: str) -> None:
    repo.lock_admission(conn, admission_id)


def next_number(conn: Connection, tenant_id: str, kind: str) -> str:
    year = datetime.now().year
    last = repo.next_counter(conn, tenant_id, kind, year)
    return f"{kind}-{year}-{last:06d}"


def charges(conn: Connection, tenant_id: str, admission_id: str) -> list[dict]:
    return repo.charges(conn, tenant_id, admission_id)


def add_charge_row(conn: Connection, values: dict) -> str:
    return repo.insert_charge(conn, {
        "sourceType": None, "sourceKey": None, "status": "Posted", "billId": None,
        "reversalOf": None, "postedByUserId": None, "note": None, **values})


def reverse_row(conn: Connection, original: dict, note: str, now: datetime,
                posted_by: str | None = None) -> str:
    return add_charge_row(conn, {
        "tenantId": str(original["tenantId"]), "branchId": str(original["branchId"]),
        "admissionId": str(original["admissionId"]), "patientId": str(original["patientId"]),
        "chargeType": original["chargeType"],
        "description": f"Reversal: {original['description']}"[:255],
        "qty": -original["qty"], "rate": original["rate"], "gstPercent": original["gstPercent"],
        "amount": -original["amount"], "taxAmount": -original["taxAmount"],
        "serviceDate": original["serviceDate"], "reversalOf": str(original["id"]),
        "postedByUserId": posted_by, "postedAt": now, "createdAt": now, "note": note})


def _existing(rows: list[dict], source: str) -> list[dict]:
    reversed_ids = {r["reversalOf"] for r in rows if r["reversalOf"]}
    return [{"id": r["id"], "sourceKey": r["sourceKey"], "qty": float(r["qty"]),
             "rate": float(r["rate"]), "billed": r["status"] == "Billed",
             "reversed": r["id"] in reversed_ids}
            for r in rows if r["sourceType"] == source and r["sourceKey"]]


def _post(conn, admission: dict, rows: list, desired: list, lines: dict, source: str,
          note: str, now: datetime) -> tuple[int, int]:
    post, reverse = money.reconcile(desired, _existing(rows, source))
    by_id = {r["id"]: r for r in rows}
    for charge_id in reverse:
        reverse_row(conn, by_id[charge_id], note, now)
    for source_key, base_key in post:
        line = lines[base_key]
        add_charge_row(conn, {
            "tenantId": str(admission["tenantId"]), "branchId": str(admission["branchId"]),
            "admissionId": str(admission["id"]), "patientId": str(admission["patientId"]),
            **line, "description": line["description"][:255], "sourceType": source,
            "sourceKey": source_key, "postedAt": now, "createdAt": now})
    return len(post), len(reverse)


def admission_day(admission: dict, zone: str) -> str:
    return db.clinic_day(admission["admittedOn"], zone)


def active_package(conn: Connection, tenant_id: str, admission_id: str) -> dict | None:
    return repo.active_package(conn, tenant_id, admission_id)


def sync_package_lines(conn: Connection, admission: dict, zone: str,
                       now: datetime) -> tuple[int, int]:
    """(posted, reversed)."""
    tenant, admission_id = str(admission["tenantId"]), str(admission["id"])
    applied = active_package(conn, tenant, admission_id)
    rows = charges(conn, tenant, admission_id)
    if not applied and not any(r["sourceType"] == money.PACKAGE_SOURCE for r in rows):
        return 0, 0
    desired, lines = [], {}
    if applied:
        first = admission_day(admission, zone)
        last = money.package_last_day(first, applied["includedDays"])
        price, gst = float(applied["price"]), float(applied["gstPercent"])
        key = f"pkg:{applied['id']}"
        amount, tax, _ = money.line_amounts(1, price, gst)
        desired.append({"key": key, "qty": 1, "rate": price})
        lines[key] = {"chargeType": "Package",
                      "description": f"Package: {applied['name']} ({applied['code']})",
                      "serviceDate": first, "qty": 1, "rate": price, "gstPercent": gst,
                      "amount": amount, "taxAmount": tax}
        for row in rows:
            if not money.is_covered(row, applied["includedChargeTypes"], last):
                continue
            key = f"cover:{row['id']}"
            amount = -float(row["amount"])
            desired.append({"key": key, "qty": 1, "rate": amount})
            lines[key] = {"chargeType": "PackageCover",
                          "description": f"Covered by package: {row['description']}",
                          "serviceDate": row["serviceDate"], "qty": 1, "rate": amount,
                          "gstPercent": float(row["gstPercent"]), "amount": amount,
                          "taxAmount": -float(row["taxAmount"])}
    return _post(conn, admission, rows, desired, lines, money.PACKAGE_SOURCE,
                 "The package changed", now)


def _days(start: str, last: str) -> list[str]:
    found = []
    day = start
    while day <= last and len(found) <= 4000:
        found.append(day)
        day = money.add_days(day, 1)
    return found


def _bed_lines(conn, tenant: str, admission: dict, zone: str, now: datetime):
    stays = repo.bed_stays(conn, tenant, str(admission["id"]))
    places = {p["id"]: p for p in repo.bed_places(conn, [str(s["bedId"]) for s in stays])}
    for index, stay in enumerate(stays):
        start = db.clinic_day(stay["allocatedAt"], zone)
        if index + 1 < len(stays):
            last = money.add_days(db.clinic_day(stays[index + 1]["allocatedAt"], zone), -1)
        else:
            end = stay["releasedAt"] or admission["dischargedOn"] or now
            last = db.clinic_day(end, zone)
        place = places.get(stay["bedId"])
        label = f"{place['ward'] or ''} {place['bedNumber']}".strip() if place else ""
        for day in _days(start, last):
            yield day, float(stay["ratePerDay"]), f"Bed charge {label} · {day}".replace("  ", " ", 1)


def sync_admission(engine: Engine, admission_id: str, tenant_id: str) -> dict:
    """Posts what the chart shows and the account does not yet."""
    with engine.begin() as conn:
        lock_admission(conn, admission_id)
        admission = repo.find_admission(conn, admission_id, tenant_id)
        if not admission or final_bills(conn, admission_id):
            return {"posted": 0, "reversed": 0}
        zone, now = records.time_zone(conn, tenant_id), db.utc_now()
        desired, lines = {}, {}

        def want(key, rate, kind, description, gst, day):
            # A repeated key keeps the last entry, as the JavaScript Map does.
            desired[key] = {"key": key, "qty": 1, "rate": rate}
            amount, tax, _ = money.line_amounts(1, rate, gst)
            lines[key] = {"chargeType": kind, "description": description, "serviceDate": day,
                          "qty": 1, "rate": rate, "gstPercent": gst, "amount": amount,
                          "taxAmount": tax}

        for day, rate, description in _bed_lines(conn, tenant_id, admission, zone, now):
            want(f"bed:{day}", rate, "Bed", description, 0, day)

        tariffs = repo.active_tariffs(conn, tenant_id)

        def tariff(kind, doctor=None):
            return next((r for r in tariffs if r["chargeType"] == kind
                         and (str(r["doctorId"]) if r["doctorId"] else None) == doctor), None)

        visits = repo.doctor_visits(conn, tenant_id, admission_id)
        visit_days = sorted({(db.clinic_day(v["startedAt"], zone), str(v["doctorId"]))
                             for v in visits})
        names = db.staff_names(conn, [doctor for _, doctor in visit_days])
        for day, doctor in visit_days:
            rate = tariff("DoctorVisit", doctor) or tariff("DoctorVisit")
            if rate:
                want(f"dv:{doctor}:{day}", float(rate["ratePerDay"]), "DoctorVisit",
                     f"Doctor visit · {names.get(doctor, 'Doctor')} · {day}",
                     float(rate["gstPercent"]), day)
        nursing = tariff("Nursing")
        if nursing:
            last = db.clinic_day(admission["dischargedOn"] or now, zone)
            for day in _days(db.clinic_day(admission["admittedOn"], zone), last):
                want(f"nu:{day}", float(nursing["ratePerDay"]), "Nursing",
                     f"Nursing care · {day}", float(nursing["gstPercent"]), day)

        rows = charges(conn, tenant_id, admission_id)
        posted, reversed_count = _post(conn, admission, rows, list(desired.values()), lines,
                                       AUTO_SOURCE, "The chart changed", now)
        package = sync_package_lines(conn, admission, zone, now)
        return {"posted": posted + package[0], "reversed": reversed_count + package[1]}


def final_bills(conn: Connection, admission_id: str) -> int:
    return repo.final_bills(conn, admission_id)
