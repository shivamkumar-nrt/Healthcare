"""Suppliers, outside doctors, prescribers and the GSTIN lookup."""

import base64
import math
import os
import re
from datetime import UTC, date, datetime
from urllib.parse import quote

import httpx

from app.core.clock import iso
from app.common.filters.errors import ApiError, bad_request, not_found
from app.core.pharmacy_common import conflict, entity, find, insert, next_code, update
from app.core.pharmacy_core2 import js
from app.modules.pharmacy_core2_suppliers.repository import pharmacy_core2_suppliers_repository as repo
from app.modules.pharmacy_core2_suppliers.entity.pharmacy_core2_suppliers_entity import (
    COLUMNS,
    DOCTOR_TEXT,
    GSTIN as _GSTIN,
    IMMEDIATE as _IMMEDIATE,
    LICENCES,
    STATES as _STATES,
    TERMS as _TERMS,
)

def response(row) -> dict:
    """`row` may hold request values that were saved but not read back."""
    seen = entity(row)
    out = {k: seen[k] for k in COLUMNS}
    for key in ("rating", "creditLimit"):
        out[key] = None if out[key] is None else float(out[key])
    return out


def list_suppliers(conn, tenant, query) -> tuple:
    rows, meta, links = repo.paginate_suppliers(conn, tenant, query)
    return [response(dict(r)) for r in rows], meta, links


def _csv(value) -> str:
    if value is None:
        text_ = ""
    elif isinstance(value, str):
        text_ = value
    else:
        text_ = js(value)
    if any(c in text_ for c in ',"\n'):
        return '"' + text_.replace('"', '""') + '"'
    return text_


def export_suppliers(conn, tenant, query) -> dict:
    rows, page = [], 1
    while len(rows) < 10000:
        found, meta, _ = list_suppliers(conn, tenant, {**query, "page": page, "limit": 100})
        rows += found
        if page >= meta["totalPages"]:
            break
        page += 1
    lines = ["Code,Name,Contact Person,Phone,Email,Address,GSTIN,Drug License,Status,Rating,"
             "Total Orders,Last Order Date,Payment Terms"]
    for r in rows[:10000]:
        lines.append(",".join(_csv(r[k]) for k in (
            "code", "name", "contactPerson", "phone", "email", "address", "gstin", "drugLicense",
            "status", "rating", "totalOrders", "lastOrderDate", "paymentTerms")))
    return {"fileName": f"suppliers-{datetime.now(UTC).date().isoformat()}.csv",
            "contentType": "text/csv",
            "base64": base64.b64encode("\n".join(lines).encode()).decode()}


def options(conn, tenant, include_inactive) -> list:
    return [{"id": str(r["id"]), "code": r["code"], "name": r["name"]}
            for r in repo.supplier_options(conn, tenant, include_inactive)]


def supplier_of(conn, tenant, supplier_id) -> dict:
    row = find(conn, "pharmacy_suppliers", tenant, supplier_id)
    if not row:
        raise not_found("Supplier not found")
    return row


def _credit_days(values, terms):
    if values.get("creditDays") is not None:
        return max(0, math.trunc(float(values["creditDays"])))
    words = (terms or "").strip().lower()
    if words in _IMMEDIATE:
        return 0
    for pattern in _TERMS:
        match = re.fullmatch(pattern, words)
        if match:
            return int(match[1])
    return None


def _trimmed(value) -> str | None:
    if isinstance(value, bool):
        value = str(value).lower()
    elif isinstance(value, (int, float)):
        value = js(value)
    elif not isinstance(value, str):
        return None
    return value.strip() or None


def _normalise(values: dict) -> dict:
    name = (values.get("name") or "").strip()
    if not name:
        raise bad_request("Supplier name is required.")

    def day(key):
        value = values.get(key)
        return (str(value).strip() if value is not None else "") or None

    def given(key, fallback):
        return fallback if values.get(key) is None else values[key]

    terms = _trimmed(values.get("paymentTerms"))
    limit = values.get("creditLimit")
    return {
        "name": name,
        **{k: _trimmed(values.get(k)) for k in ("contactPerson", "phone", "email", "address",
                                                "gstin", *LICENCES)},
        "drugLicenseValidUpto": day("drugLicenseValidUpto"),
        "status": given("status", "Active"), "rating": values.get("rating"),
        "totalOrders": int(given("totalOrders", 0)), "lastOrderDate": day("lastOrderDate"),
        "paymentTerms": terms, "creditDays": _credit_days(values, terms),
        "creditLimit": None if limit is None else float(limit),
        "isActive": given("isActive", True),
    }


def _phone_key(phone):
    digits = re.sub(r"[^0-9]", "", phone or "")
    return digits[-10:] if len(digits) >= 10 else None


def _assert_unique(conn, tenant, values, exclude=None, current=None) -> None:
    if values["gstin"]:
        found = repo.supplier_by_gstin(conn, tenant, values["gstin"])
        if found and str(found["id"]) != exclude:
            raise bad_request("Supplier GSTIN already exists.")

    def holder(condition, value):
        return repo.active_holder(conn, tenant, condition, value, exclude)

    current = current or {}
    clashes = []
    email = (values["email"] or "").strip().lower() or None
    if email and email != ((current.get("email") or "").strip().lower() or None):
        found = holder("LOWER(TRIM(email))", email)
        if found:
            clashes.append(f"Supplier email {values['email'].strip()} is already used by"
                           f" {found['name']} ({found['code']}).")
    phone = _phone_key(values["phone"])
    if phone and phone != _phone_key(current.get("phone")):
        found = holder("RIGHT(REGEXP_REPLACE(phone, '[^0-9]', '', 'g'), 10)", phone)
        if found:
            clashes.append(f"Supplier phone {values['phone'].strip()} is already used by"
                           f" {found['name']} ({found['code']}).")
    if clashes:
        raise conflict(" ".join(clashes))


def _saved(row, values) -> dict:
    """A saved entity keeps the dates and numbers it was given."""
    return response({**row, **{k: values[k] for k in (
        "drugLicenseValidUpto", "lastOrderDate", "rating", "creditLimit")}})


def create_supplier(conn, tenant, body) -> dict:
    values = _normalise(body)
    removed = values["gstin"] and repo.inactive_by_gstin(conn, tenant, values["gstin"])
    _assert_unique(conn, tenant, values, str(removed["id"]) if removed else None)
    if removed:
        restored = {**values, "totalOrders": removed["totalOrders"],
                    "lastOrderDate": entity(removed)["lastOrderDate"],
                    "rating": removed["rating"] if values["rating"] is None else values["rating"],
                    "isActive": True}
        update(conn, "pharmacy_suppliers", removed, restored)
        return _saved(removed, restored)
    row = insert(conn, "pharmacy_suppliers", {
        **values, "code": next_code(conn, tenant, "SUP"), "tenantId": tenant})
    return _saved(row, values)


def update_supplier(conn, tenant, supplier_id, body) -> dict:
    row = find(conn, "pharmacy_suppliers", tenant, supplier_id)
    if not row:
        raise not_found("Supplier not found")
    # NestJS spreads the DTO over the entity, and every undeclared field on the DTO is
    # `undefined`, so a PUT replaces the whole record: what is left out is cleared.
    values = _normalise(body)
    _assert_unique(conn, tenant, values, supplier_id.lower(), row)
    update(conn, "pharmacy_suppliers", row, values)
    return _saved(row, values)


def delete_supplier(conn, tenant, supplier_id) -> dict:
    row = supplier_of(conn, tenant, supplier_id)
    update(conn, "pharmacy_suppliers", row, {"isActive": False, "status": "Inactive"})
    return response(row)


# ------------------------------------------------------------------ outside doctors

def _doctor_row(row, bills=0, last=None) -> dict:
    seen = entity(row)
    return {**{k: seen[k] for k in ("id", "name", "registrationNo", "qualification", "phone",
                                    "clinicName", "isActive", "notes", "updatedAt")},
            "bills": bills, "lastBillOn": last}


def _previous_day(value: date | None):
    """A `date` from a raw query is local midnight; its ISO text is in UTC."""
    return iso(datetime(value.year, value.month, value.day))[:10] if value else None


def outside_doctors(conn, tenant, include_inactive, search) -> list:
    doctors = repo.list_doctors(conn, tenant, include_inactive, search)
    if not doctors:
        return []
    usage = {str(r["id"]): r for r in repo.doctor_usage(conn, tenant,
                                                         [str(d["id"]) for d in doctors])}
    out = []
    for doctor in doctors:
        used = usage.get(str(doctor["id"]))
        out.append(_doctor_row(doctor, int(used["bills"]) if used else 0,
                               _previous_day(used["last"]) if used else None))
    return out


def _assert_doctor_unique(conn, tenant, number, self_id=None) -> None:
    value = (number or "").strip()
    if not value:
        return
    clash = repo.doctor_by_registration(conn, tenant, value, self_id)
    if clash:
        raise conflict(f"{clash['name']} already has registration number {value}.")


def create_doctor(conn, tenant, body) -> dict:
    _assert_doctor_unique(conn, tenant, body.get("registrationNo"))
    row = insert(conn, "pharmacy_outside_doctors", {
        "tenantId": tenant, "name": body["name"].strip(),
        **{k: (body.get(k) or "").strip() or None for k, _ in DOCTOR_TEXT}, "isActive": True})
    return _doctor_row(row)


def update_doctor(conn, tenant, doctor_id, body) -> dict:
    row = find(conn, "pharmacy_outside_doctors", tenant, doctor_id)
    if not row:
        raise not_found("Outside doctor not found.")
    if "registrationNo" in body:
        _assert_doctor_unique(conn, tenant, body["registrationNo"], str(row["id"]))
    values = {k: (body[k] or "").strip() or None for k, _ in DOCTOR_TEXT if k in body}
    if "name" in body:
        # A null name passes validation and then fails, as NestJS does.
        values["name"] = body["name"].strip()
    if "isActive" in body:
        values["isActive"] = body["isActive"]
    update(conn, "pharmacy_outside_doctors", row, values)
    return _doctor_row(row)


def prescriber_options(conn, tenant) -> list:
    rows = repo.prescribers(conn, tenant)
    out = []
    for r in rows:
        name = " ".join(x for x in (r["firstName"], r["lastName"]) if x).strip()
        if name:
            out.append({"id": str(r["userId"]), "name": name,
                        "registrationNo": (r["licenseNo"] or "").strip() or None})
    return out


# ------------------------------------------------------------------ GSTIN lookup

def _registration(gstin: str, data: dict) -> dict:
    def text_(value):
        return (value.strip() or None) if isinstance(value, str) else None

    state = text_(data.get("state_code")) or gstin[:2]
    name = _STATES.get(state)
    pincode = (text_(data.get("pincode"))
               or text_((data.get("address_details") or {}).get("pincode")))
    street = text_(data.get("address"))
    parts = [street]
    if name and name.lower() not in (street or "").lower():
        parts.append(name)
    if pincode and pincode not in (street or ""):
        parts.append(pincode)
    found = text_(data.get("gstin"))
    return {
        "gstin": found.upper() if found else gstin, "legalName": text_(data.get("legal_name")),
        "tradeName": text_(data.get("trade_name")), "status": text_(data.get("status")),
        "registrationDate": text_(data.get("registration_date")),
        "cancellationDate": text_(data.get("cancellation_date")), "stateCode": state,
        "stateName": name, "pincode": pincode,
        "address": ", ".join(p for p in parts if p) or None}


def lookup_gstin(raw: str) -> dict:
    gstin = (raw or "").strip().upper()
    if not _GSTIN.fullmatch(gstin):
        raise bad_request("A GSTIN is 15 characters, like 22AAAAA0000A1Z5.")
    key = (os.environ.get("GSTIN_API_KEY") or "").strip()
    if not key:
        raise ApiError(503, "GSTIN lookup is not set up on this server (GSTIN_API_KEY).")
    try:
        answer = httpx.get(f"https://www.gstinapi.in/v1/gstin/{quote(gstin, safe='')}",
                           headers={"x-api-key": key, "accept": "application/json"}, timeout=10)
    except httpx.HTTPError:
        raise ApiError(503, "The GST lookup could not be reached. Fill the details by hand or"
                            " try again.") from None
    try:
        body = answer.json()
    except ValueError:
        body = None
    body = body if isinstance(body, dict) else {}
    if answer.is_success and body.get("success") and isinstance(body.get("data"), dict):
        return _registration(gstin, body["data"])
    if answer.status_code == 400:
        raise bad_request(body.get("error") or "The GST network does not accept this GSTIN.")
    if answer.status_code == 404:
        raise not_found("No GST registration found for this GSTIN.")
    if answer.status_code == 429:
        raise ApiError(429, "Too many GSTIN lookups just now. Wait a minute and try again.")
    raise ApiError(503, "The GST lookup is unavailable right now. Fill the details by hand or"
                        " try again.")
