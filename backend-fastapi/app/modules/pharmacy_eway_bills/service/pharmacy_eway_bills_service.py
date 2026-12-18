"""TenantPharmacyEwayBillsService and pharmacy.eway-bill.ts. It prepares the portal's JSON for a
person to upload; it never contacts the portal."""

import re
from datetime import UTC, datetime, timedelta

from app.common.filters.errors import bad_request, not_found
from app.core.pharmacy_common import entity
from app.core.pharmacy_values import round2
from app.modules.pharmacy_eway_bills.repository import pharmacy_eway_bills_repository as repo
from app.modules.pharmacy_eway_bills.entity.pharmacy_eway_bills_entity import (  # noqa: F401  (re-exported)
    DOCUMENT_TYPES, JSON_VERSION, MODES, TABLE, THRESHOLD)


def required(value) -> bool:
    return float(value or 0) > THRESHOLD


def normalise_vehicle(value) -> str:
    return re.sub(r"[^A-Z0-9]", "", str(value or "").upper())


def _valid_vehicle(value) -> bool:
    return bool(re.fullmatch(r"[A-Z]{2}[0-9]{1,2}[A-Z]{0,3}[0-9]{4}", normalise_vehicle(value)))


def pincode_from(text) -> str | None:
    found = re.search(r"\b[1-9][0-9]{5}\b", str(text or ""))
    return found[0] if found else None


def state_of(gstin) -> str | None:
    code = str(gstin or "")[:2]
    return code if re.fullmatch(r"[0-9]{2}", code) else None


def problems(document, source, target, items, transport) -> list:
    out = []
    if document and not re.fullmatch(r"[A-Za-z0-9/-]{1,16}", document["number"]):
        out.append(f"Document number {document['number']} is longer than the 16 characters "
                   "(letters, digits, / and -) the e-way bill portal accepts.")
    if not source["gstin"]:
        out.append("The clinic's GSTIN is not set in the GST profile.")
    if not source["pincode"]:
        out.append("The clinic's PIN code is not set in the GST profile.")
    if not target["pincode"]:
        out.append(f"No PIN code was found for {target['name']}.")
    if not target["stateCode"]:
        out.append(f"No state was found for {target['name']}.")
    if not items:
        out.append("The document has no items.")
    if any(not item["hsnCode"] for item in items):
        out.append("Every item needs an HSN code.")
    distance = transport["distanceKm"]
    if not isinstance(distance, (int, float)) or int(distance) != distance \
            or distance < 1 or distance > 4000:
        out.append("The distance is a whole number of kilometres, 1 to 4000.")
    if transport["mode"] == "Road" and not transport["transporterId"] \
            and not _valid_vehicle(transport["vehicleNo"]):
        out.append("By road, give the vehicle number (e.g. KA01AB1234) or the transporter ID.")
    return out


def _int(value) -> int:
    return int(value) if str(value or "").isdigit() else 0


def _number(value):
    return int(value) if float(value).is_integer() else float(value)


def _ddmmyyyy(iso: str) -> str:
    year, month, day = iso[:10].split("-")
    return f"{day}/{month}/{year}"


def _hsn(code) -> int:
    return int(re.sub(r"\D", "", str(code or ""))[:8] or 0)


def _build(document, source, target, items, transport) -> dict:
    returned = document["type"] == "purchase_return"

    def half(rate):
        return 0 if document["isInterState"] else _number(round2(rate / 2))

    # A stable sort, largest first: the earliest of equals wins.
    main = sorted(items, key=lambda i: -i["taxableValue"])[0] if items else None
    return {"version": JSON_VERSION, "billLists": [{
        "userGstin": source["gstin"], "supplyType": "O", "subSupplyType": 8 if returned else 5,
        "subSupplyDesc": "Purchase return" if returned else "", "docType": "CHL",
        "docNo": document["number"], "docDate": _ddmmyyyy(document["date"]), "transType": 1,
        "fromGstin": source["gstin"], "fromTrdName": source["name"],
        "fromAddr1": source["address"] or "", "fromAddr2": "", "fromPlace": source["place"] or "",
        "fromPincode": _int(source["pincode"]),
        "fromStateCode": _int(source["stateCode"]),
        "actualFromStateCode": _int(source["stateCode"]),
        "toGstin": target["gstin"] or "URP", "toTrdName": target["name"],
        "toAddr1": target["address"] or "", "toAddr2": "", "toPlace": target["place"] or "",
        "toPincode": _int(target["pincode"]),
        "toStateCode": _int(target["stateCode"]),
        "actualToStateCode": _int(target["stateCode"]),
        "totalValue": _number(round2(document["taxableValue"])),
        "cgstValue": _number(round2(document["cgst"])),
        "sgstValue": _number(round2(document["sgst"])),
        "igstValue": _number(round2(document["igst"])), "cessValue": 0, "TotNonAdvolVal": 0,
        "OthValue": _number(round2(document["total"] - document["taxableValue"]
                                   - document["cgst"] - document["sgst"] - document["igst"])),
        "totInvValue": _number(round2(document["total"])),
        "transMode": MODES[transport["mode"]], "transDistance": str(int(transport["distanceKm"])),
        "transporterName": transport["transporterName"] or "",
        "transporterId": transport["transporterId"] or "", "transDocNo": "", "transDocDate": "",
        "vehicleNo": normalise_vehicle(transport["vehicleNo"]) if transport["vehicleNo"] else "",
        "vehicleType": "R" if transport["mode"] == "Road" else "",
        "mainHsnCode": _hsn(main["hsnCode"] if main else None),
        "itemList": [{
            "itemNo": index + 1, "productName": item["name"][:100],
            "productDesc": item["name"][:100], "hsnCode": _hsn(item["hsnCode"]),
            "quantity": item["qty"], "qtyUnit": "NOS",
            "taxableAmount": _number(round2(item["taxableValue"])),
            "cgstRate": half(item["gstPercent"]), "sgstRate": half(item["gstPercent"]),
            "igstRate": item["gstPercent"] if document["isInterState"] else 0, "cessRate": 0,
            "cessNonAdvol": 0} for index, item in enumerate(items)]}]}


def _money(value) -> float:
    return round2(float(value or 0))


def _clinic(conn, tenant: str) -> dict:
    profile = repo.gst_profile(conn, tenant)
    return {"gstin": profile.get("gstin"),
            "name": profile.get("tradeName") or profile.get("legalName") or "Pharmacy",
            "address": profile.get("addressLine"), "place": profile.get("city"),
            "pincode": profile.get("pincode"),
            "stateCode": profile.get("stateCode") or state_of(profile.get("gstin"))}


def _created_day(row) -> str:
    return entity({"createdAt": row["createdAt"]})["createdAt"][:10]


def _load(conn, tenant: str, kind: str, document_id: str):
    source = _clinic(conn, tenant)
    if kind == "purchase_return":
        note = repo.find_purchase_return(conn, tenant, document_id)
        if not note:
            raise not_found("Purchase return not found")
        if note["status"] == "Cancelled":
            raise bad_request("A cancelled return moves no goods.")
        supplier = repo.find_supplier(conn, note["supplierId"])
        gstin = note["supplierGstin"] or (supplier or {}).get("gstin")
        address = (supplier or {}).get("address")
        target = {"gstin": gstin, "name": supplier["name"] if supplier else "Supplier",
                  "address": address, "place": None, "pincode": pincode_from(address),
                  "stateCode": (supplier or {}).get("stateCode") or state_of(gstin)}
        items = repo.return_items(conn, note["id"])
        document = {"type": kind, "number": note["noteNumber"], "date": str(note["noteDate"])[:10],
                    "isInterState": float(note["igstAmount"] or 0) > 0,
                    "taxableValue": _money(note["taxableValue"]), "cgst": _money(note["cgstAmount"]),
                    "sgst": _money(note["sgstAmount"]), "igst": _money(note["igstAmount"]),
                    "total": _money(note["totalAmount"])}
        return document, source, target, [{
            "name": i["medicineName"], "hsnCode": i["hsnCode"], "qty": i["qty"] or 0,
            "taxableValue": _money(i["taxableValue"]), "gstPercent": float(i["gstPercent"] or 0)}
            for i in items]
    transfer = repo.find_transfer(conn, tenant, document_id)
    if not transfer:
        raise not_found("Stock transfer not found")
    if transfer["status"] == "Cancelled":
        raise bad_request("A cancelled transfer moves no goods.")
    medicine = repo.find_medicine(conn, transfer["medicineId"])
    batch = repo.find_batch(conn, transfer["batchId"])
    place = repo.find_location(conn, transfer["destinationPharmacyId"])
    branch = place and repo.find_branch(conn, place["branchId"])
    value = round2(float(transfer["quantity"] or 0) * float((batch or {}).get("purchasePrice") or 0))
    target = {"gstin": source["gstin"], "name": place["name"] if place else "Own premises",
              "address": (branch or {}).get("street") or None, "place": (branch or {}).get("city"),
              "pincode": (branch or {}).get("zip") or pincode_from((branch or {}).get("street")),
              "stateCode": source["stateCode"]}
    document = {"type": kind, "number": transfer["code"], "date": _created_day(transfer),
                "isInterState": False, "taxableValue": value, "cgst": 0, "sgst": 0, "igst": 0,
                "total": value}
    return document, source, target, [{
        "name": medicine["name"] if medicine else "Medicine",
        "hsnCode": (medicine or {}).get("hsnCode"), "qty": transfer["quantity"] or 0,
        "taxableValue": value, "gstPercent": 0}]


def candidates(conn, tenant: str, query: dict) -> list:
    to = query.get("dateTo") or datetime.now(UTC).date().isoformat()
    start = query.get("dateFrom") or (datetime.fromisoformat(f"{to[:10]}T00:00:00+00:00")
                                      - timedelta(days=30)).date().isoformat()
    rows = []
    for note in repo.return_candidates(conn, tenant, start, to):
        rows.append({"documentType": "purchase_return", "documentId": str(note["id"]),
                     "documentNo": note["noteNumber"], "documentDate": str(note["noteDate"])[:10],
                     "consignmentValue": _money(note["totalAmount"]),
                     "partyName": note["supplierName"] or "Supplier"})
    for move in repo.transfer_candidates(conn, tenant, start, to):
        rows.append({"documentType": "stock_transfer", "documentId": str(move["id"]),
                     "documentNo": move["code"], "documentDate": _created_day(move),
                     "consignmentValue": round2(float(move["quantity"] or 0)
                                                * float(move["purchasePrice"] or 0)),
                     "partyName": move["pharmacyName"] or "Own premises"})
    rows = [r for r in rows if required(r["consignmentValue"])]
    if not rows:
        return []
    bills = repo.bills_for_documents(conn, tenant, [r["documentId"] for r in rows])
    by_key = {f"{b['documentType']}:{b['documentId']}": entity(b) for b in bills}
    out = [{**r, "ewayBill": by_key.get(f"{r['documentType']}:{r['documentId']}")} for r in rows]
    return sorted(out, key=lambda r: r["documentDate"], reverse=True)


def prepare(conn, tenant: str, user_id: str, dto: dict) -> dict:
    document, source, target, items = _load(conn, tenant, dto["documentType"], dto["documentId"])
    if not required(document["total"]):
        raise bad_request("This document is worth ₹50,000 or less and needs no e-way bill.")
    transport = {"mode": dto["transportMode"], "distanceKm": dto["distanceKm"],
                 "vehicleNo": normalise_vehicle(dto["vehicleNo"]) if dto.get("vehicleNo") else None,
                 "transporterName": (dto.get("transporterName") or "").strip() or None,
                 "transporterId": dto.get("transporterId") or None}
    found = problems(document, source, target, items, transport)
    if found:
        raise bad_request(" ".join(found))
    existing = repo.find_for_document(conn, tenant, dto["documentType"], dto["documentId"])
    if existing and existing["status"] == "Generated":
        raise bad_request(f"E-way bill {existing['ewayBillNo']} is already recorded for this "
                          "document.")
    values = {"documentType": dto["documentType"], "documentId": dto["documentId"],
              "documentNo": document["number"], "documentDate": document["date"],
              "consignmentValue": document["total"], "partyName": target["name"],
              "status": "Draft", "transportMode": transport["mode"],
              "distanceKm": transport["distanceKm"], "vehicleNo": transport["vehicleNo"],
              "transporterName": transport["transporterName"],
              "transporterId": transport["transporterId"], "preparedByUserId": user_id}
    row = repo.update_bill(conn, existing, values) if existing else repo.insert_bill(
        conn, {"tenantId": tenant, **values})
    shown = entity(row)
    shown["consignmentValue"] = document["total"]
    return {"ewayBill": shown, "json": _build(document, source, target, items, transport)}


def record(conn, tenant: str, row_id: str, dto: dict) -> dict:
    bill = repo.find_bill(conn, tenant, row_id)
    if not bill:
        raise not_found("E-way bill not found")
    if dto.get("validUpto") and dto["validUpto"] < dto["ewayBillDate"]:
        raise bad_request("The validity ends before the e-way bill was issued.")
    clash = repo.number_clash(conn, tenant, dto["ewayBillNo"], row_id)
    if clash:
        raise bad_request(f"E-way bill {dto['ewayBillNo']} is already recorded against "
                          f"{clash['documentNo']}.")
    return entity(repo.update_bill(conn, bill, {
        "ewayBillNo": dto["ewayBillNo"], "ewayBillDate": dto["ewayBillDate"][:10],
        "validUpto": (dto.get("validUpto") or "")[:10] or None, "status": "Generated"}))


def register(conn, tenant: str, query: dict) -> list:
    rows = repo.register_rows(conn, tenant, query)
    return [entity(r) for r in rows]
