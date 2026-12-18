"""Discount approval PINs, the accounting export log, patient message wording and DPDP."""

import hashlib
import re
from datetime import UTC, datetime

from app.core import clock, passwords
from app.common.filters.errors import bad_request
from app.core.pharmacy_common import entity, journal, num
from app.core.pharmacy_core2 import entities
from app.core.pharmacy_values import locale_key, round2
from app.common.interceptors.response import iso_utc
from app.modules.pharmacy_core2_office.repository import pharmacy_core2_office_repository as repo
from app.modules.pharmacy_core2_office.entity.pharmacy_core2_office_entity import (  # noqa: F401  (re-exported)
    COMMON_PINS, DEFAULTS, EXPORT_FORMATS, EXPORT_KINDS, LANGUAGES, PLACEHOLDER, RETENTION,
    TEMPLATES)


# ------------------------------------------------------------------ approval PIN

def _check_pin(value: str) -> None:
    if not 4 <= len(value) <= 6:
        raise bad_request("An approval PIN is 4 to 6 digits.")
    if not re.fullmatch(r"[0-9]+", value):
        raise bad_request("An approval PIN is digits only.")
    if value in COMMON_PINS:
        raise bad_request("That PIN is one of the first anybody tries. Pick one nobody at the"
                          " counter would guess.")
    if len(set(value)) == 1:
        raise bad_request("A PIN of one repeated digit is not a control.")
    steps = {int(b) - int(a) for a, b in zip(value, value[1:])}
    if steps in ({1}, {-1}):
        raise bad_request("A run of consecutive digits is not a control.")


def set_pin(conn, request, user, pin: str) -> dict:
    value = re.sub(r"\s+", "", pin)
    _check_pin(value)
    now = clock.now_local()
    values = {"pinHash": passwords.hash_password(value), "setAt": now, "failedAttempts": 0,
              "lockedUntil": None}
    existing = repo.pin_row(conn, user)
    row = repo.save_pin(conn, existing, user, values)
    stamp = clock.iso(now)
    journal(conn, request, user, "UPDATE", "pharmacy_approval_pin", row["id"], None,
            {"userId": user.id, "setAt": stamp})
    return {"setAt": stamp}


def pin_status(conn, user) -> dict:
    row = repo.pin_row(conn, user)
    return {"isSet": bool(row), "setAt": clock.iso(row["setAt"]) if row else None,
            "lockedUntil": clock.iso(row["lockedUntil"]) if row else None}


def _allowed(policies: list, role: str, requested: float) -> bool:
    name = (role or "").strip().lower()
    mine = [p for p in policies if role and p["roleName"].strip().lower() == name]
    if not mine:
        return True
    if requested > min(num(p["maxDiscountPercent"]) for p in mine):
        return False
    limits = [num(p["requiresApprovalAbovePercent"]) for p in mine
              if p["requiresApprovalAbovePercent"] is not None]
    return not (limits and requested > min(limits))


def approvers(conn, tenant: str, percent: float, exclude: str) -> list:
    requested = max(0, percent)
    if not requested > 0:
        return []
    policies = repo.discount_policies(conn, tenant)
    users = repo.approver_users(conn, tenant)
    found = []
    for u in users:
        if not u["isActive"] or str(u["id"]) == exclude \
                or not _allowed(policies, u["roleName"], requested):
            continue
        name = " ".join(p for p in (u["firstName"], u["lastName"]) if p).strip()
        found.append({"userId": str(u["id"]), "name": name or "Unnamed user",
                      "roleName": u["roleName"] or "Unknown role"})
    return sorted(found, key=lambda a: locale_key(a["name"]))


# ------------------------------------------------------------------ export log

def record_export(conn, user, body: dict) -> dict:
    content_hash = hashlib.sha256(body["content"].encode("utf-8", "replace")).hexdigest()
    previous = repo.previous_export(conn, user.tenant_id, body["kind"], body["dateFrom"],
                                    body["dateTo"])
    profile = repo.user_profile_name(conn, user.id)
    name = " ".join(p for p in (profile["firstName"], profile["lastName"]) if p).strip() \
        if profile else ""
    total_value = body.get("totalValue")
    values = {"tenantId": user.tenant_id, "kind": body["kind"], "format": body["format"],
              "dateFrom": body["dateFrom"], "dateTo": body["dateTo"],
              "branchId": body.get("branchId"), "mode": body.get("mode"),
              "voucherCount": body["voucherCount"],
              "totalValue": round2(0 if total_value is None else total_value),
              "contentHash": content_hash, "exportedBy": user.id, "exportedByName": name or None}
    row = repo.insert_export(conn, values)
    log = {**entity(row), "dateFrom": body["dateFrom"], "dateTo": body["dateTo"]}
    return {"log": log, "previouslyExported": bool(previous),
            "contentChangedSinceLastExport": bool(previous and
                                                  previous["contentHash"] != content_hash)}


def exports(conn, tenant: str, kind, limit) -> list:
    where, params = "", {"t": tenant, "n": int(min(max(100 if limit is None else limit, 1), 500))}
    if kind:
        where, params["k"] = " AND kind = :k", kind
    return entities(repo.export_rows(conn, where, params))


# ------------------------------------------------------------------ message templates

def templates(conn, tenant: str) -> list:
    saved = {(r["eventId"], r["language"]): r for r in repo.whatsapp_templates(conn, tenant)}
    rows = []
    for key, (label, event, placeholders) in TEMPLATES.items():
        for language in LANGUAGES:
            row = saved.get((event, language))
            active = bool(row and row["isActive"])
            title, body = (row["subject"], row["body"]) if active \
                else DEFAULTS[f"{key}:{language}"]
            rows.append({"templateKey": key, "language": language, "label": label,
                         "title": title, "body": body, "isCustom": active, "isActive": active,
                         "placeholders": list(placeholders)})
    return rows


def _validate(key: str, value: str) -> None:
    label, _, allowed = TEMPLATES[key]
    unknown = [n for n in dict.fromkeys(PLACEHOLDER.findall(value)) if n not in allowed]
    if unknown:
        named = ", ".join(f"{{{{{n}}}}}" for n in unknown)
        verb = "is not something" if len(unknown) == 1 else "are not things"
        options = ", ".join(f"{{{{{n}}}}}" for n in allowed)
        raise bad_request(f"{named} {verb} a {label.lower()} knows about. Available: {options}.")
    if not value.strip():
        raise bad_request("A message cannot be empty.")


def save_template(conn, request, user, body: dict) -> dict:
    key = body["templateKey"]
    for value in (body["title"], body["body"]):
        _validate(key, value)
    event = TEMPLATES[key][1]
    existing = repo.find_template(conn, user.tenant_id, event, body["language"])
    before = entity(existing) if existing else None
    active = body.get("isActive")
    values = {"subject": body["title"].strip(), "body": body["body"].strip(),
              "isActive": True if active is None else active, "updatedBy": user.id}
    if existing:
        row = repo.update_template(conn, existing, values)
    else:
        row = repo.insert_template(conn, {
            "tenantId": user.tenant_id, "eventId": event, "channel": "whatsapp",
            "language": body["language"], **values})
    saved = entity(row)
    journal(conn, request, user, "UPDATE" if existing else "CREATE", "pharmacy_message_template",
            row["id"], before, saved)
    return saved


# ------------------------------------------------------------------ DPDP

def disclosure(conn, tenant: str, patient: str) -> dict:
    where = 'WHERE "tenantId" = :t AND "patientId" = :p AND "deletedAt" IS NULL'
    ids = {"t": tenant, "p": patient}
    sales = repo.patient_sales(conn, where, ids)
    messages = repo.patient_messages(conn, where, ids)
    links = repo.refill_link_count(conn, where, ids)
    wallet = repo.wallet_entries(conn, where, ids)
    packages = repo.package_entitlements(conn, ids)
    return {
        "patientId": patient, "generatedAt": iso_utc(datetime.now(UTC)),
        "bills": [{"invoiceNumber": s["invoiceNumber"] if s["invoiceNumber"] is not None
                   else s["code"],
                   "invoiceDate": s["invoiceDate"].isoformat() if s["invoiceDate"] else None,
                   "totalAmount": round2(s["totalAmount"]),
                   "paymentStatus": str(s["paymentStatus"])} for s in sales],
        "messages": [{"sentAt": clock.iso(m["occurredAt"]), "channel": str(m["channel"]),
                      "subject": m["title"], "preview": (m["body"] or "")[:240]}
                     for m in messages],
        "refillLinks": links,
        "walletEntries": [{"at": iso_utc(w["createdAt"]), "amount": round2(w["amount"]),
                           "source": w["source"], "note": w["note"]} for w in wallet],
        "packageEntitlements": [{
            "packageName": p["packageName"] if p["packageName"] is not None else "Package",
            "medicineName": p["medicineName"] if p["medicineName"] is not None else "Item",
            "includedQty": num(p["includedQty"]), "claimedQty": num(p["claimedQty"])}
            for p in packages],
        "retentionRules": RETENTION}


def _mask(value):
    text_ = str(value or "").strip()
    if not text_:
        return None
    if len(text_) <= 4:
        return "•" * len(text_)
    return f"{text_[:2]}{'•' * (len(text_) - 4)}{text_[-2:]}"


def erase(conn, request, user, patient: str, reason: str) -> dict:
    if not reason.strip():
        raise bad_request("Record why this erasure was carried out — a request without a reason"
                          " cannot be evidenced later.")
    ids = {"t": user.tenant_id, "p": patient}
    where = 'WHERE "tenantId" = :t AND "patientId" = :p'
    live = f'{where} AND "deletedAt" IS NULL'
    messages = repo.erase_messages(conn, live, ids)
    links = repo.erase_refill_links(conn, where, ids)
    sales = repo.locked_sales(conn, live, ids)
    masked = 0
    for sale in sales:
        if not sale["customerMobile"] and not sale["customerName"]:
            continue
        repo.mask_sale(conn, sale, {
            "customerMobile": _mask(sale["customerMobile"]),
            "customerName": "Erased on request" if sale["customerName"]
            else sale["customerName"]})
        masked += 1
    h1 = repo.h1_count(conn, live, ids)
    erased = [("Refill and recall message history", messages),
              ("Refill confirmation links", links), ("Contact details held on bills", masked)]
    retained = [("Schedule H1 register entries", h1, RETENTION[0]["basis"]),
                ("GST tax invoices", sum(1 for s in sales if s["invoiceNumber"]),
                 RETENTION[1]["basis"])]
    report = {
        "lines": [{"record": r, "action": "erased", "count": n, "basis": None}
                  for r, n in erased]
        + [{"record": r, "action": "retained", "count": n, "basis": b} for r, n, b in retained],
        "erasedCount": sum(n for _, n in erased),
        "retainedCount": sum(n for _, n, _b in retained)}
    journal(conn, request, user, "DELETE", "pharmacy_patient_erasure", patient, None,
            {"patientId": patient, "reason": reason.strip(),
             "erasedCount": report["erasedCount"], "retainedCount": report["retainedCount"]})
    return {**report, "patientId": patient}
