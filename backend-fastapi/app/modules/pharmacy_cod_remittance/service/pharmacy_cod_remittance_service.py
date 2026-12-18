"""PharmacyCodRemittanceService, pharmacy.cod-remittance.ts and its mapper.

The Receipt voucher (syncCodRemittance) is posted by app.core.pharmacy_auto_post; a clinic
without a chart of accounts keeps `voucherNo` null, as NestJS does.
"""

import math
from datetime import UTC, datetime, timedelta

from fastapi import Request

from app.core import pharmacy_auto_post
from app.common.guards.auth import User
from app.core.branches import assert_branch_allowed
from app.common.filters.errors import bad_request, not_found
from app.core.pharmacy_common import conflict, entity, journal
from app.core.pharmacy_values import round2
from app.modules.pharmacy_cod_remittance.repository import pharmacy_cod_remittance_repository as repo
from app.modules.pharmacy_cod_remittance.entity.pharmacy_cod_remittance_entity import CAP, DAY


def _today() -> str:
    return (datetime.now(UTC) + timedelta(minutes=330)).date().isoformat()


def _money(value) -> float:
    return round2(float(value or 0))


def outstanding_summary(conn, tenant: str, query: dict) -> list:
    rows = repo.outstanding_rows(conn, tenant, query.get("branchId"))
    return [{"courierId": str(r["courierId"]), "courierName": r["courierName"],
             "parcels": int(r["parcels"]), "codTotal": _money(r["codTotal"]),
             "oldestDeliveredAt": entity({"createdAt": r["oldestDeliveredAt"]})["createdAt"]
             if r["oldestDeliveredAt"] else None} for r in rows]


def courier_outstanding(conn, tenant: str, courier_id: str, query: dict) -> dict:
    courier = repo.find_courier(conn, tenant, courier_id)
    if not courier:
        raise not_found("Courier not found")
    fetched = repo.courier_deliveries(conn, tenant, courier_id, query.get("branchId"), CAP + 1)
    # A plain `timestamp` is read as the server's local time by the NestJS driver.
    now = datetime.now()
    rows = []
    for d in fetched[:CAP]:
        cod, due = _money(d["codAmount"]), _money(d["saleDue"])
        delivered = d["deliveredAt"]
        rows.append({
            "deliveryId": str(d["id"]), "code": d["code"], "awbNumber": d["awbNumber"],
            "branchId": str(d["branchId"]) if d["branchId"] else None,
            "saleId": str(d["saleId"]), "invoiceNumber": d["saleInvoice"] or d["saleCode"],
            "recipientName": d["recipientName"],
            "deliveredAt": entity({"createdAt": delivered})["createdAt"] if delivered else None,
            "codAmount": cod, "saleDue": due, "remittable": remittable(cod, due),
            "ageDays": max(0, math.floor((now - delivered).total_seconds() / DAY))
            if delivered else 0})
    return {"courierId": str(courier["id"]), "courierName": courier["name"], "rows": rows,
            "parcels": len(rows), "codTotal": round2(sum(r["codAmount"] for r in rows)),
            "remittableTotal": round2(sum(r["remittable"] for r in rows)),
            "truncated": len(fetched) > CAP}


def remittable(cod: float, due: float) -> float:
    return round2(max(0, min(float(cod or 0), float(due or 0))))


def _vouchers(conn, tenant: str, ids: list) -> dict:
    if not ids:
        return {}
    rows = repo.voucher_rows(conn, tenant, [str(i) for i in ids])
    return {str(r["sourceId"]): r["voucherNo"] for r in rows if r["sourceId"] and r["voucherNo"]}


def _line(row) -> dict:
    return {"id": str(row["id"]), "deliveryId": str(row["deliveryId"]),
            "saleId": str(row["saleId"]), "deliveryCode": row["deliveryCode"],
            "awbNumber": row["awbNumber"], "invoiceNumber": row["invoiceNumber"],
            "codAmount": _money(row["codAmount"]), "amountRemitted": _money(row["amountRemitted"]),
            "shortfall": _money(row["shortfall"])}


def _present(row, parcels: int, voucher, lines=None) -> dict:
    stamps = entity({"createdAt": row["createdAt"], "updatedAt": row["updatedAt"]})
    out = {"id": str(row["id"]), "courierId": str(row["courierId"]),
           "courierName": row["courierName"], "remittanceRef": row["remittanceRef"],
           "remittedOn": str(row["remittedOn"])[:10], "mode": row["mode"],
           "bankLedgerId": str(row["bankLedgerId"]) if row["bankLedgerId"] else None,
           "amount": _money(row["amount"]), "codDueTotal": _money(row["codDueTotal"]),
           "shortfallTotal": _money(row["shortfallTotal"]), "status": row["status"],
           "notes": row["notes"], "parcels": parcels, "voucherNo": voucher,
           "createdAt": stamps["createdAt"], "updatedAt": stamps["updatedAt"]}
    if lines is not None:
        out["lines"] = [_line(r) for r in lines]
    return out


def summaries(conn, tenant: str, rows: list) -> list:
    ids = [str(r["id"]) for r in rows]
    counts = {str(r["remittanceId"]): int(r["n"]) for r in repo.line_counts(conn, tenant, ids)} \
        if ids else {}
    vouchers = _vouchers(conn, tenant, ids)
    return [_present(r, counts.get(str(r["id"]), 0), vouchers.get(str(r["id"]))) for r in rows]


def detail(conn, tenant: str, row_id: str) -> dict:
    row = repo.find_remittance(conn, tenant, row_id)
    if not row:
        raise not_found("COD remittance not found")
    lines = repo.remittance_lines(conn, tenant, row_id)
    return _present(row, len(lines), _vouchers(conn, tenant, [row_id]).get(row_id), lines)


def _plan(courier: dict, requested: list, deliveries: dict, sales: dict, remitted: dict):
    """planCodRemittance."""
    errors, seen, due_left, lines = [], set(), {}, []
    for request in requested:
        key = request["deliveryId"]
        if key in seen:
            errors.append("The same parcel is listed twice.")
            continue
        seen.add(key)
        delivery = deliveries.get(key)
        if not delivery:
            errors.append("A listed parcel was not found.")
            continue
        label = (f"{delivery['code']} (AWB {delivery['awbNumber']})" if delivery["awbNumber"]
                 else delivery["code"])
        if delivery["mode"] != "courier" or str(delivery["courierId"]) != str(courier["id"]):
            errors.append(f"{label} was not shipped with {courier['name']}.")
            continue
        if delivery["shipmentStatus"] != "delivered":
            errors.append(f"{label} is not marked delivered, so the courier has collected "
                          "nothing for it yet.")
            continue
        cod = _money(delivery["codAmount"])
        if cod <= 0:
            errors.append(f"{label} had no cash to collect on delivery.")
            continue
        if key in remitted:
            errors.append(f"{label} was already remitted ({remitted[key]}).")
            continue
        sale = sales.get(str(delivery["saleId"]))
        if not sale or sale["kind"] != "Sale":
            errors.append(f"{label} has no bill to settle.")
            continue
        amount = _money(request["amountRemitted"])
        if amount < 0:
            errors.append(f"{label}: a remittance cannot be negative.")
            continue
        if amount > cod:
            errors.append(f"{label}: ₹{amount:.2f} is more than its COD of ₹{cod:.2f}.")
            continue
        due = due_left.get(sale["id"], _money(sale["dueAmount"]))
        if amount > due:
            errors.append(f"{label}: only ₹{due:.2f} is still due on "
                          f"{sale['invoiceNumber'] or 'its bill'}, so ₹{amount:.2f} cannot "
                          "be credited to it.")
            continue
        due_left[sale["id"]] = round2(due - amount)
        lines.append({"deliveryId": str(delivery["id"]), "deliveryCode": delivery["code"],
                      "awbNumber": delivery["awbNumber"], "saleId": str(sale["id"]),
                      "invoiceNumber": sale["invoiceNumber"], "codAmount": cod,
                      "amountRemitted": amount, "shortfall": round2(cod - amount)})
    total = round2(sum(r["amountRemitted"] for r in lines))
    if not errors and total <= 0:
        errors.append("Nothing was remitted. Enter what the courier paid for at least one parcel.")
    if errors:
        raise bad_request(" ".join(errors))
    collected: dict = {}
    for row in lines:
        if row["amountRemitted"] > 0:
            collected[row["saleId"]] = round2(collected.get(row["saleId"], 0)
                                              + row["amountRemitted"])
    short = round2(sum(r["shortfall"] for r in lines))
    return {"lines": lines, "amount": total,
            "codDueTotal": round2(sum(r["codAmount"] for r in lines)), "shortfallTotal": short,
            "status": "Short" if short > 0 else "Settled", "collected": collected}


def _status_after(paid: float, due: float) -> str:
    if round2(due) <= 0:
        return "Paid"
    return "Partial" if round2(paid) > 0 else "Pending"


def record(conn, request: Request, user: User, dto: dict) -> dict:
    tenant = user.tenant_id
    remitted_on = dto["remittedOn"][:10]
    if remitted_on > _today():
        raise bad_request("The remittance date is in the future. Enter the day the money "
                          "reached the bank.")
    ref = dto["remittanceRef"].strip()
    ids = [line["deliveryId"] for line in dto["lines"]]
    courier = repo.find_courier(conn, tenant, dto["courierId"])
    if not courier:
        raise not_found("Courier not found")
    if repo.ref_exists(conn, tenant, courier["id"], ref.upper()):
        raise conflict(f"{ref} is already recorded for {courier['name']}. Open it from the "
                       "history instead of entering it again.")
    if dto.get("bankLedgerId"):
        bank = repo.find_ledger(conn, tenant, dto["bankLedgerId"])
        if not bank or bank["group"] != "Bank Accounts" or not bank["isActive"]:
            raise bad_request("Choose an active ledger under Bank Accounts for where the money "
                              "landed.")
    deliveries = {str(r["id"]): r for r in repo.lock_deliveries(conn, tenant, ids)}
    for branch in {str(r["branchId"]) for r in deliveries.values() if r["branchId"]}:
        assert_branch_allowed(conn, user, branch)
    remitted = {str(r["deliveryId"]): r["remittanceRef"] or "an earlier remittance"
                for r in repo.remitted_lines(conn, tenant, ids)}
    sale_ids = list({str(r["saleId"]) for r in deliveries.values()})
    sales = {str(r["id"]): {**r, "id": str(r["id"])}
             for r in repo.lock_sales(conn, tenant, sale_ids)} if sale_ids else {}
    for sale in sales.values():
        sale["invoiceNumber"] = sale["invoiceNumber"] or sale["code"]
    plan = _plan(courier, dto["lines"], deliveries, sales, remitted)
    row = repo.insert_remittance(conn, {
        "tenantId": tenant, "courierId": courier["id"], "courierName": courier["name"][:120],
        "remittanceRef": ref, "remittedOn": remitted_on, "mode": dto.get("mode") or "NEFT",
        "bankLedgerId": dto.get("bankLedgerId"), "amount": plan["amount"],
        "codDueTotal": plan["codDueTotal"], "shortfallTotal": plan["shortfallTotal"],
        "status": plan["status"], "notes": (dto.get("notes") or "").strip() or None,
        "createdBy": user.id, "updatedBy": user.id})
    before = {sid: {"paidAmount": float(s["paidAmount"] or 0),
                    "dueAmount": float(s["dueAmount"] or 0), "paymentStatus": s["paymentStatus"]}
              for sid, s in sales.items()}
    for line in plan["lines"]:
        tender = None
        if line["amountRemitted"] > 0:
            tender = repo.insert_payment(conn, {
                "tenantId": tenant, "saleId": line["saleId"], "method": "Online",
                "amount": line["amountRemitted"], "referenceNo": f"COD {ref}"[:120],
                "entryType": "Collection", "collectedOn": remitted_on,
                "createdByUserId": user.id, "codRemittanceId": row["id"]})["id"]
        repo.insert_line(conn, {
            "tenantId": tenant, "remittanceId": row["id"], "deliveryId": line["deliveryId"],
            "saleId": line["saleId"], "deliveryCode": line["deliveryCode"],
            "awbNumber": line["awbNumber"], "invoiceNumber": (line["invoiceNumber"] or "")[:60]
            or None, "codAmount": line["codAmount"], "amountRemitted": line["amountRemitted"],
            "shortfall": line["shortfall"], "tenderId": tender})
        repo.update_delivery(conn, deliveries[line["deliveryId"]], {"codCollected": True})
    for sale_id, collected in plan["collected"].items():
        sale = sales[sale_id]
        paid = round2(float(sale["paidAmount"] or 0) + collected)
        due = round2(float(sale["dueAmount"] or 0) - collected)
        status = _status_after(paid, due)
        repo.update_sale(conn, sale, {"paidAmount": paid, "dueAmount": due,
                                      "paymentStatus": status})
        journal(conn, request, user, "UPDATE", "pharmacy_pos_sale", sale_id, before[sale_id],
                {"paidAmount": paid, "dueAmount": due, "paymentStatus": status,
                 "collection": {"method": "Online", "amount": collected,
                                "codRemittanceId": str(row["id"])}})
    journal(conn, request, user, "CREATE", "pharmacy_cod_remittance", row["id"], None, {
        "courierId": str(row["courierId"]), "remittanceRef": ref, "remittedOn": remitted_on,
        "mode": row["mode"], "amount": plan["amount"], "codDueTotal": plan["codDueTotal"],
        "shortfallTotal": f"{plan['shortfallTotal']:.2f}",  # re-read from the DB by TypeORM
        "status": plan["status"], "deliveryIds": [line["deliveryId"] for line in plan["lines"]]})
    # One Receipt: bank debited, each bill's party credited, in this transaction.
    pharmacy_auto_post.cod_remittance(conn, tenant, row["id"], user.id)
    return detail(conn, tenant, str(row["id"]))


def list_remittances(conn, tenant: str, query: dict, parsed: dict):
    """The filtered, paginated history, with parcel counts and voucher numbers."""
    rows, meta, links = repo.paginate_remittances(conn, tenant, query, parsed)
    return summaries(conn, tenant, rows), meta, links
