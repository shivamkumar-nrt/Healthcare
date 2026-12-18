"""The customer register, the doctor and supplier profiles and what a supplier is owed."""

import math
import re
from datetime import UTC, date, datetime, time, timedelta

from sqlalchemy.engine import Connection

from app.core.branches import branch_filter_ids
from app.common.filters.errors import not_found
from app.core.pharmacy_common import entity, num
from app.core.pharmacy_values import round2
from app.modules.pharmacy_core_profiles.repository import pharmacy_core_profiles_repository as repo
from app.modules.pharmacy_core_profiles.entity.pharmacy_core_profiles_entity import IMMEDIATE, SORTS, TERMS


def _day(value) -> str | None:
    return value.isoformat() if value else None


def _shifted(value: date | None) -> str | None:
    """A raw date column reaches node as local midnight and is then read in UTC."""
    return datetime.combine(value, time()).astimezone(UTC).date().isoformat() if value else None


def customers(conn: Connection, request, user, query: dict) -> tuple[list, dict, dict]:
    limit, page = int(query.get("limit") or 25), int(query.get("page") or 1)
    branches = branch_filter_ids(conn, user, request.headers.get("x-active-branch-id"))
    search = (query.get("search") or "").strip()
    has_dues = query.get("hasDues")
    since = None
    if query.get("visitedWithinDays"):
        since = (datetime.now(UTC) - timedelta(days=int(query["visitedWithinDays"]))
                 ).date().isoformat()
    total = repo.count_customers(conn, user.tenant_id, branches, search, has_dues, since)
    pages = 1 if total == 0 else math.ceil(total / limit)
    page = min(page, pages)
    by = query.get("sortBy") or "lastVisit"
    direction = query.get("sortOrder") or ("ASC" if query.get("sortBy") == "name" else "DESC")
    rows = repo.list_customers(conn, user.tenant_id, branches, search, has_dues, since, by,
                               direction, (page - 1) * limit, limit)
    data = [{"patientId": str(r["patientId"]), "name": r["name"] or "",
             "patientNumber": r["patientNumber"], "mobile": r["mobile"], "bills": r["bills"],
             "bought": round2(num(r["bought"])), "outstanding": round2(num(r["outstanding"])),
             "firstVisit": _shifted(r["firstVisit"]),
             "lastVisit": _shifted(r["lastVisit"])}
            for r in rows]
    meta = {"itemsPerPage": limit, "totalItems": total, "currentPage": page, "totalPages": pages,
            "sortBy": [], "searchBy": [], "search": search, "select": []}
    links = {"first": "", "previous": "" if page > 1 else None, "current": "",
             "next": "" if page < pages else None, "last": ""}
    return data, meta, links


def _prescriber(conn, tenant_id: str, doctor_id: str) -> dict | None:
    """The doctors of this clinic who hold a registration number."""
    rows = repo.prescriber_rows(conn, tenant_id, doctor_id)
    for row in rows:
        name = " ".join(x for x in (row["firstName"], row["lastName"]) if x).strip()
        if name:
            return {"id": str(row["userId"]), "name": name,
                    "registrationNumber": (row["licenseNo"] or "").strip() or None}
    return None


def doctor_profile(conn: Connection, tenant_id: str, doctor_id: str) -> dict:
    doctor = _prescriber(conn, tenant_id, doctor_id.lower())
    if not doctor or doctor_id != doctor["id"]:
        raise not_found("Doctor not found.")
    sales = repo.doctor_sales(conn, tenant_id, doctor_id)
    medicines: dict = {}
    patients: dict = {}
    value = 0
    for sale in sales:
        on, total = _day(sale["invoiceDate"]), num(sale["totalAmount"])
        value += total
        if sale["patientId"]:
            seen = patients.get(sale["patientId"])
            if seen:
                seen["bills"] += 1
                seen["value"] = round2(seen["value"] + total)
                if on and (not seen["lastSeen"] or on > seen["lastSeen"]):
                    seen["lastSeen"] = on
            else:
                name = sale["patientName"]
                patients[sale["patientId"]] = {
                    "patientId": str(sale["patientId"]),
                    "name": sale["customerName"] if name is None else name, "bills": 1,
                    "value": round2(total), "lastSeen": on}
        for item in repo.sale_items(conn, sale["id"]):
            line = num(item["totalAmount"])
            entry = medicines.get(item["medicineId"])
            if entry:
                entry["qty"] += item["qty"]
                entry["value"] = round2(entry["value"] + line)
            else:
                medicines[item["medicineId"]] = {
                    "medicineId": str(item["medicineId"]), "medicineName": item["medicineName"],
                    "qty": item["qty"], "salesUnitLabel": None, "purchaseUnitLabel": None,
                    "unitsPerPurchaseUnit": 1, "value": round2(line)}
    for medicine_id, entry in medicines.items():
        found = repo.medicine_of_tenant(conn, tenant_id, medicine_id)
        if found:
            entry["salesUnitLabel"] = found["salesUnitLabel"] or None
            entry["purchaseUnitLabel"] = found["purchaseUnitLabel"] or None
            entry["unitsPerPurchaseUnit"] = max(1, num(found["unitsPerPurchaseUnit"]) or 1)

    def by_value(rows):
        return sorted(rows, key=lambda r: -r["value"])
    return {
        "doctor": doctor,
        "figures": [
            {"key": "bills", "label": "Bills prescribed", "value": len(sales), "kind": "count"},
            {"key": "patients", "label": "Patients", "value": len(patients), "kind": "count"},
            {"key": "medicines", "label": "Distinct medicines", "value": len(medicines),
             "kind": "count"},
            {"key": "value", "label": "Value dispensed", "value": round2(value), "kind": "money"}],
        "medicines": by_value(medicines.values()), "patients": by_value(patients.values()),
        "bills": [{
            "id": str(s["id"]), "code": s["code"], "invoiceNumber": s["invoiceNumber"],
            "invoiceDate": _day(s["invoiceDate"]),
            "customerName": s["customerName"] if s["patientName"] is None else s["patientName"],
            "totalAmount": num(s["totalAmount"])} for s in sales[:50]]}


def _supplier(conn, tenant_id: str, supplier_id: str, message: str) -> dict:
    row = repo.find_supplier(conn, tenant_id, supplier_id)
    if not row:
        raise not_found(message)
    return row


def _of_supplier(conn, table: str, tenant_id: str, supplier_id: str, tail: str,
                 extra: str = "", **params) -> list:
    return repo.of_supplier(conn, table, tenant_id, supplier_id, tail, extra, **params)


def _order_lines(conn, order_id) -> list:
    return repo.order_lines(conn, order_id)


def _rate(part: int, whole: int) -> float | None:
    return math.floor(part / whole * 1000 + 0.5) / 10 if whole > 0 else None


def _figure(key: str, label: str, value, kind: str = "count") -> dict:
    return {"key": key, "label": label, "value": value, "kind": kind}


def supplier_profile(conn: Connection, tenant_id: str, supplier_id: str) -> dict:
    supplier = _supplier(conn, tenant_id, supplier_id, "Supplier not found.")
    orders = _of_supplier(conn, "pharmacy_purchase_orders", tenant_id, supplier_id,
                          'ORDER BY "createdAt" DESC LIMIT 100')
    bills = _of_supplier(conn, "pharmacy_supplier_bills", tenant_id, supplier_id,
                         'ORDER BY "billDate" DESC LIMIT 100')
    returns = _of_supplier(conn, "pharmacy_purchase_returns", tenant_id, supplier_id,
                           'ORDER BY "createdAt" DESC LIMIT 50')
    lines = {o["id"]: _order_lines(conn, o["id"]) for o in orders}
    ordered = sum(x["qty"] for o in orders for x in lines[o["id"]])
    received = sum(x["receivedQty"] for o in orders for x in lines[o["id"]])
    complete = sum(o["status"] == "Received" for o in orders)
    today = datetime.now(UTC).date().isoformat()
    outstanding, overdue = 0, 0
    for bill in bills:
        due = round2(num(bill["totalAmount"]) - num(bill["paidAmount"]))
        if due <= 0:
            continue
        outstanding += due
        overdue += bool(bill["dueDate"] and bill["dueDate"].isoformat() < today)
    fill = _rate(received, ordered)
    fields = ("id", "code", "name", "contactPerson", "phone", "email", "address", "gstin",
              "drugLicense", "drugLicenseValidUpto", "paymentTerms", "creditDays", "creditLimit",
              "status")
    rendered = entity(supplier)
    return {
        "supplier": {f: rendered[f] for f in fields},
        "performance": {"fillRate": fill, "completionRate": _rate(complete, len(orders)),
                        "billsOverdue": overdue, "rateVariances": 0},
        "figures": [
            _figure("orders", "Purchase orders", len(orders)),
            _figure("bills", "Bills", len(bills)),
            _figure("outstanding", "Outstanding", round2(outstanding), "money"),
            _figure("overdue", "Bills overdue", overdue),
            _figure("fill", "Fill rate",
                    None if fill is None else f"{int(fill) if fill == int(fill) else fill}%",
                    "text")],
        "orders": [{"id": str(o["id"]), "code": o["code"], "status": o["status"],
                    "orderDate": _day(o["orderDate"]), "totalAmount": num(o["totalAmount"]),
                    "lines": len(lines[o["id"]])} for o in orders[:50]],
        "bills": [{"id": str(b["id"]), "billNumber": b["supplierBillNo"] or b["code"],
                   "billDate": _day(b["billDate"]), "dueDate": _day(b["dueDate"]),
                   "totalAmount": num(b["totalAmount"]), "paidAmount": num(b["paidAmount"]),
                   "dueAmount": round2(num(b["totalAmount"]) - num(b["paidAmount"]))}
                  for b in bills[:50]],
        "returns": [{"id": str(r["id"]), "noteNumber": r["noteNumber"],
                     "noteDate": _day(r["noteDate"]), "totalAmount": num(r["totalAmount"]),
                     "status": r["status"]} for r in returns]}


def credit_exposure(conn: Connection, tenant_id: str, supplier_id: str, additional: float) -> dict:
    supplier = _supplier(conn, tenant_id, supplier_id, "Supplier not found")
    outstanding = round2(max(0, num(repo.outstanding_bills_total(conn, tenant_id, supplier_id))))
    limit = None if supplier["creditLimit"] is None else num(supplier["creditLimit"])
    return {"supplierId": str(supplier["id"]), "supplierName": supplier["name"],
            "creditLimit": limit, "outstanding": outstanding,
            "headroom": None if limit is None else round2(limit - outstanding),
            "wouldBreach": limit is not None and outstanding + additional > limit}


def _credit_days(terms: str | None) -> int | None:
    """parseCreditTerms: None when the text means nothing."""
    words = (terms or "").strip().lower()
    if words in IMMEDIATE:
        return 0
    for pattern in TERMS:
        found = re.fullmatch(pattern, words, re.ASCII)
        if found:
            return int(found.group(1))
    return None


def purchase_history(conn: Connection, tenant_id: str, supplier_id: str, query: dict) -> dict:
    supplier = _supplier(conn, tenant_id, supplier_id, "Supplier not found")
    extra, params = "", {}
    for key, operator in (("dateFrom", ">="), ("dateTo", "<=")):
        if query.get(key):
            extra += f' AND "orderDate" {operator} CAST(:{key} AS date)'
            params[key] = query[key]
    orders = _of_supplier(conn, "pharmacy_purchase_orders", tenant_id, supplier_id,
                          'ORDER BY "orderDate" DESC', extra, **params)
    bills = _of_supplier(conn, "pharmacy_supplier_bills", tenant_id, supplier_id,
                         'ORDER BY "billDate" DESC')
    owed = round2(sum(num(b["totalAmount"]) - num(b["paidAmount"]) for b in bills
                      if b["status"] != "Cancelled"))
    items: dict = {}
    lines = {o["id"]: _order_lines(conn, o["id"]) for o in orders}
    for order in orders:
        for line in lines[order["id"]]:
            entry = items.setdefault(line["medicineId"], {
                "medicineId": str(line["medicineId"]), "medicineName": line["medicineName"],
                "orderedQty": 0, "receivedQty": 0, "value": 0})
            entry["orderedQty"] += line["qty"]
            entry["receivedQty"] += line["receivedQty"]
            entry["value"] = round2(entry["value"] + line["qty"] * num(line["unitPrice"]))
    days = supplier["creditDays"]
    source = ("not set" if days is None else
              "read from payment terms" if _credit_days(supplier["paymentTerms"]) == days
              else "entered")
    return {
        "supplier": {
            "id": str(supplier["id"]), "code": supplier["code"], "name": supplier["name"],
            "gstin": supplier["gstin"], "paymentTerms": supplier["paymentTerms"],
            "creditDays": days,
            "creditLimit": None if supplier["creditLimit"] is None else num(
                supplier["creditLimit"]),
            "creditDaysSource": source},
        "orders": [{"id": str(o["id"]), "code": o["code"], "orderDate": _day(o["orderDate"]),
                    "status": o["status"], "totalAmount": num(o["totalAmount"]),
                    "lineCount": len(lines[o["id"]])} for o in orders],
        "bills": [{"id": str(b["id"]), "code": b["code"], "supplierBillNo": b["supplierBillNo"],
                   "billDate": _day(b["billDate"]), "dueDate": _day(b["dueDate"]),
                   "totalAmount": num(b["totalAmount"]), "paidAmount": num(b["paidAmount"]),
                   "status": b["status"]} for b in bills],
        "items": sorted(items.values(), key=lambda i: -i["value"]),
        "totals": {
            "orderCount": len(orders),
            "orderValue": round2(sum(num(o["totalAmount"]) for o in orders)),
            "billCount": len(bills),
            "billedValue": round2(sum(num(b["totalAmount"]) for b in bills)),
            "outstanding": owed}}
