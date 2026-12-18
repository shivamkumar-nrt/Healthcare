"""Counter rules of TenantPharmacyService shared by checkout, bill edit and reservations."""

from datetime import datetime, timedelta

from sqlalchemy.engine import Connection

from app.core import pharmacy_gst as gst
from app.common.guards.auth import User
from app.common.filters.errors import bad_request, forbidden, not_found
from app.core.pharmacy_common import fetch_all, fetch_one, find, insert, update
from app.core.pharmacy_stock import pos_settings
from app.core.pharmacy_values import next_code as series, num, round2
from app.core.branches import resolve_scope

PRESCRIPTION_ONLY = ("H", "H1", "X", "G")
REGISTER = ("H1", "X")
CLINICIANS = ("doctors", "aesthetic consultant", "therapist", "dermatologist",
              "aesthetic consultant / counsellor")


def schedule_of(value) -> str:
    text = str(value or "").strip().upper()
    return text[len("SCHEDULE "):].lstrip() if text.startswith("SCHEDULE") and \
        text[8:9].isspace() else text


def prescription_only(medicine: dict) -> bool:
    return bool(medicine.get("prescriptionRequired")) \
        or schedule_of(medicine.get("schedule")) in PRESCRIPTION_ONLY


def assert_schedule(conn: Connection, tenant: str, medicines: dict, has_prescription: bool) -> None:
    if not pos_settings(conn, tenant)["enforceScheduleRx"] or has_prescription:
        return
    blocked = []
    for medicine in medicines.values():
        if prescription_only(medicine):
            schedule = schedule_of(medicine.get("schedule"))
            reason = (f"Schedule {schedule} — cannot be sold without a linked prescription"
                      if schedule else
                      "Prescription-only item — cannot be sold without a linked prescription")
            blocked.append(f"{medicine['name']}: {reason}")
    if blocked:
        raise bad_request("; ".join(blocked))


def prescriber_missing(medicines: dict, has_prescriber: bool) -> str | None:
    if has_prescriber:
        return None
    names = [m["name"] for m in medicines.values() if prescription_only(m)]
    if not names:
        return None
    return (f"{', '.join(names)} {'are' if len(names) > 1 else 'is'} sold only on a"
            " prescription. Pick the prescribing doctor.")


def loose_problem(medicine: dict, qty: float) -> str | None:
    if medicine.get("looseSaleAllowed") is not False:
        return None
    per_pack = max(1, int(num(medicine.get("unitsPerPurchaseUnit")) or 1))
    if per_pack <= 1 or qty % per_pack == 0:
        return None
    unit = (medicine.get("salesUnitLabel") or "").strip() or "unit"
    pack = (medicine.get("purchaseUnitLabel") or "").strip() or "pack"
    return (f"{medicine['name']} is sold in whole {pack.lower()}s only (1 {pack} = {per_pack}"
            f" {unit}) — {qty} is not a whole number of {pack.lower()}s.")


def largest_discount(body: dict) -> float:
    values = [num(body.get("discountPercent"))] + [num(i.get("discountPercent"))
                                                   for i in body.get("items") or []]
    return max(0, *values)


def clinician_role(name) -> bool:
    lowered = (name or "").strip().lower()
    return "doctor" in lowered or lowered in CLINICIANS


# ------------------------------------------------------------------ discount approval

def _verdict(policies: list, roles: list, requested: float, approved) -> dict:
    requested = max(0, requested or 0)
    if requested == 0:
        return {"allowed": True, "approval": False}
    names = [r.strip().lower() for r in roles]
    applicable = [p for p in policies if p["roleName"].strip().lower() in names]
    if not applicable:
        return {"allowed": True, "approval": False}
    cap = min(num(p["maxDiscountPercent"]) for p in applicable)
    thresholds = [num(p["requiresApprovalAbovePercent"]) for p in applicable
                  if p["requiresApprovalAbovePercent"] is not None]
    threshold = min(thresholds) if thresholds else None
    if requested > cap:
        if approved:
            return {"allowed": True, "approval": True}
        return {"allowed": False, "reason": f"Discount of {js_num(requested)}% exceeds the "
                                            f"{js_num(cap)}% cap for this role. An admin "
                                            "approval is required."}
    if threshold is not None and requested > threshold and not approved:
        return {"allowed": False,
                "reason": f"Discount above {js_num(threshold)}% needs an approval."}
    return {"allowed": True, "approval": bool(approved)}


def js_num(value) -> str:
    n = float(value)
    return str(int(n)) if n.is_integer() else repr(n)


LOCK_MINUTES = (5, 15, 30, 60)


def _verify_pin(conn: Connection, tenant: str, approver, pin) -> None:
    from app.core.passwords import verify_password
    supplied = "".join(str(pin or "").split())
    if not supplied:
        raise bad_request("This discount needs an approver PIN at the terminal.")
    row = fetch_one(conn, 'SELECT * FROM pharmacy_approval_pins WHERE "tenantId" = :t AND'
                          ' "userId" = :u AND "deletedAt" IS NULL FOR UPDATE', t=tenant, u=approver)
    if not row:
        raise bad_request("That approver has not set an approval PIN.")
    now = datetime.now()
    if row["lockedUntil"] and row["lockedUntil"] > now:
        seconds = int((row["lockedUntil"] - now).total_seconds() + 0.999)
        raise bad_request(f"Too many wrong PINs. Try again in {-(-seconds // 60)} minute(s).")
    if not verify_password(row["pinHash"], supplied):
        failed = row["failedAttempts"] + 1
        locked = row["lockedUntil"]
        if failed % 5 == 0:
            minutes = LOCK_MINUTES[min(failed // 5 - 1, 3)]
            locked = now + timedelta(minutes=minutes)
        update(conn, "pharmacy_approval_pins", row, {"failedAttempts": failed, "lockedUntil": locked})
        if locked and locked > now:
            raise bad_request("Approval PIN is wrong. It is now locked for a few minutes.")
        raise bad_request(f"Approval PIN is wrong. {5 - failed % 5} attempt(s) left.")
    update(conn, "pharmacy_approval_pins", row,
           {"failedAttempts": 0, "lockedUntil": None, "lastUsedAt": now})


def assert_discount(conn: Connection, user: User, percent: float, approver=None, pin=None) -> None:
    if not percent:
        return
    policies = fetch_all(conn, 'SELECT * FROM pharmacy_discount_policies WHERE "tenantId" = :t'
                               ' AND "isActive" AND "deletedAt" IS NULL', t=user.tenant_id)
    if not policies:
        return
    verdict = _verdict(policies, [user.role] if user.role else [], percent, approver)
    if not verdict["allowed"]:
        raise bad_request(verdict["reason"])
    if verdict["approval"] and approver:
        if str(approver) == str(user.id):
            raise bad_request("A discount cannot be approved by the person raising the bill.")
        row = fetch_one(conn, 'SELECT u."isActive", r.name AS role FROM users u LEFT JOIN roles r'
                              ' ON r.id = u."roleId" AND r."deletedAt" IS NULL WHERE u.id = :i'
                              ' AND u."tenantId" = :t AND u."deletedAt" IS NULL',
                        i=approver, t=user.tenant_id)
        if not row or not row["isActive"]:
            raise bad_request("The named approver is not an active user of this clinic.")
        outcome = _verdict(policies, [row["role"]] if row["role"] else [], percent, None)
        if not outcome["allowed"]:
            raise bad_request(f"{row['role'] or 'That approver'} cannot authorise a "
                              f"{js_num(percent)}% discount either.")
        _verify_pin(conn, user.tenant_id, approver, pin)


# ------------------------------------------------------------------ places and people

def assert_posted_at(conn: Connection, user: User, pharmacy_id) -> None:
    if not pharmacy_id:
        return
    posted = [str(r["pharmacyId"]) for r in fetch_all(
        conn, 'SELECT "pharmacyId" FROM pharmacy_user_locations WHERE "tenantId" = :t AND'
              ' "userId" = :u AND "deletedAt" IS NULL', t=user.tenant_id, u=user.id)]
    if not posted or str(pharmacy_id) in posted:
        return
    if not resolve_scope(conn, user).tenant_wide:
        raise forbidden("You are not posted at this pharmacy.")


def stock_location(conn: Connection, tenant: str, pharmacy_id=None) -> dict | None:
    from app.core.pharmacy_stock import stock_scope
    if not pos_settings(conn, tenant)["enableMultiplePharmacies"]:
        return None
    if not pharmacy_id:
        raise bad_request("Active pharmacy is required when multiple pharmacies are enabled.")
    return stock_scope(conn, tenant, None, pharmacy_id)


def pharmacist(conn: Connection, user_id) -> dict:
    profile = fetch_one(conn, 'SELECT "firstName", "lastName", "licenseNo" FROM user_profiles'
                              ' WHERE "userId" = :u AND "deletedAt" IS NULL', u=user_id)
    if not profile:
        return {"userId": user_id, "name": None, "registrationNo": None}
    name = " ".join(p for p in (profile["firstName"], profile["lastName"]) if p).strip()
    return {"userId": user_id, "name": name or None,
            "registrationNo": (profile["licenseNo"] or "").strip() or None}


def prescriber(conn: Connection, user: User, body: dict) -> dict | None:
    """resolvePosPrescriber, for a bill with no linked prescription."""
    typed = (body.get("doctorName") or "").strip() or None
    registration = (body.get("doctorRegistrationNo") or "").strip() or None
    doctor = body.get("doctorId")
    if doctor:
        row = fetch_one(conn, 'SELECT r.name AS role FROM users u LEFT JOIN roles r ON r.id ='
                              ' u."roleId" AND r."deletedAt" IS NULL WHERE u.id = :i AND'
                              ' u."tenantId" = :t AND u."deletedAt" IS NULL',
                        i=doctor, t=user.tenant_id)
        if not row:
            raise bad_request("Prescriber not found in this clinic.")
        if str(doctor) == str(user.id):
            raise bad_request("The person billing cannot be the prescribing doctor.")
        if not clinician_role(row["role"]):
            raise bad_request("Only a doctor can be the prescriber.")
        profile = fetch_one(conn, 'SELECT "firstName", "lastName", "licenseNo" FROM user_profiles'
                                  ' WHERE "userId" = :u AND "deletedAt" IS NULL', u=doctor)
        name = " ".join(p for p in (profile["firstName"], profile["lastName"]) if p).strip() \
            if profile else None
        return {"doctorId": doctor, "outsideDoctorId": None, "name": name or typed,
                "registrationNo": ((profile["licenseNo"] or "").strip() or None if profile
                                   else None) or registration}
    if body.get("outsideDoctorId"):
        outside = find(conn, "pharmacy_outside_doctors", user.tenant_id, body["outsideDoctorId"])
        if not outside:
            raise bad_request("Outside doctor not found.")
        return {"doctorId": None, "outsideDoctorId": str(outside["id"]), "name": outside["name"],
                "registrationNo": (outside["registrationNo"] or "").strip() or registration}
    if typed or registration:
        return {"doctorId": None, "outsideDoctorId": None, "name": typed,
                "registrationNo": registration}
    return None


# ------------------------------------------------------------------ packages, wallet, loyalty

def entitlement_claims(conn: Connection, tenant: str, body: dict) -> dict:
    """resolveEntitlementClaims: {line index: entitlement id}."""
    claims, wanted = {}, {}
    for index, item in enumerate(body["items"]):
        entitlement = item.get("packageEntitlementId")
        if entitlement:
            claims[index] = entitlement
            wanted[entitlement] = wanted.get(entitlement, 0) + num(item["qty"])
    if not claims:
        return claims
    if not body.get("patientId"):
        raise bad_request("A package item can only be redeemed on a bill raised for the patient"
                          " who owns the package.")
    rows = {str(r["id"]): r for r in fetch_all(
        conn, 'SELECT e.*, p."patientId" AS owner FROM pharmacy_package_entitlements e LEFT JOIN'
              ' patient_packages p ON p.id = e."patientPackageId" AND p."deletedAt" IS NULL'
              ' WHERE e."tenantId" = :t AND e.id = ANY(CAST(:ids AS uuid[])) AND'
              ' e."deletedAt" IS NULL', t=tenant, ids=list(wanted))}
    for index, entitlement in claims.items():
        row = rows.get(str(entitlement).lower())
        if not row:
            raise not_found("Package entitlement not found.")
        if str(row["owner"]) != str(body["patientId"]).lower():
            raise bad_request("That package belongs to a different patient.")
        if str(row["medicineId"]) != str(body["items"][index]["medicineId"]).lower():
            raise bad_request("That package does not include the item on this line.")
    for entitlement, qty in wanted.items():
        row = rows[str(entitlement).lower()]
        left = num(row["includedQty"]) - num(row["claimedQty"])
        if qty > left:
            raise bad_request(f"This package has {js_num(left)} unit(s) of that item left; "
                              f"{js_num(qty)} cannot be redeemed against it.")
    return claims


def claim_entitlement(conn: Connection, tenant: str, entitlement, qty) -> None:
    row = find(conn, "pharmacy_package_entitlements", tenant, entitlement, lock=True)
    if not row:
        raise not_found("Package entitlement not found.")
    left = num(row["includedQty"]) - num(row["claimedQty"])
    if qty > left:
        raise bad_request(f"This package has {js_num(left)} unit(s) of that item left; "
                          f"{js_num(qty)} cannot be redeemed against it.")
    update(conn, "pharmacy_package_entitlements", row,
           {"claimedQty": num(row["claimedQty"]) + int(qty)})


def wallet_application(conn: Connection, user: User, body: dict, total: float) -> float:
    from app.core.pharmacy_pos_shared import wallet_balance
    requested = round2(body.get("walletAmount") or 0)
    if requested <= 0:
        return 0
    if not body.get("patientId"):
        raise bad_request("An advance balance belongs to a patient, so it cannot settle a"
                          " walk-in bill.")
    balance = wallet_balance(conn, user.tenant_id, body["patientId"])
    if requested > balance:
        raise bad_request(f"The advance holds ₹{balance:.2f}; ₹{requested:.2f} cannot be taken"
                          " from it.")
    return min(requested, round2(total))


def award_loyalty(conn: Connection, user: User, patient_id, sale_id, reference, paid) -> None:
    row = pos_settings(conn, user.tenant_id)
    per = max(0, num(row["loyaltyRupeesPerPoint"] if row["loyaltyRupeesPerPoint"] is not None
                     else 100))
    if not row["loyaltyEnabled"] or per <= 0:
        return
    points = int(gst.js_round(max(0, paid) * 100) // gst.js_round(per * 100))
    if points > 0:
        insert(conn, "pharmacy_loyalty_entries", {
            "tenantId": user.tenant_id, "patientId": patient_id, "kind": "earn",
            "points": points, "reference": reference, "saleId": sale_id, "actorUserId": user.id})


def due_allowed(body: dict, due: float, allow_walk_in: bool) -> str | None:
    """assertDueAllowed: the mobile to store."""
    import re
    mobile = (body.get("customerMobile") or "").strip() or None
    if body["customerType"] != "walkin" or round2(due) <= 0:
        return mobile
    if not allow_walk_in:
        raise bad_request("A walk-in bill has to be paid in full. Bill it to a registered"
                          " patient, or ask a stock manager to allow walk-in dues in POS"
                          " settings.")
    normalised = re.sub(r"[\s-]+", "", mobile or "")
    if not re.fullmatch(r"\d{10,}", normalised.lstrip("+") if normalised.startswith("+")
                        else normalised):
        raise bad_request("A walk-in bill left with a due needs the customer's mobile number"
                          " (at least 10 digits), so the due can be collected.")
    return normalised


def invoice_number(conn: Connection, tenant: str, branch_id, invoice_date: str,
                   prefix: str) -> tuple:
    year = gst.financial_year(invoice_date)
    prefix = (prefix or "").strip() or "INV"
    for _ in range(1000):
        sequence = series(conn, tenant, "INV", branch_id, year)
        candidate = f"{prefix}/{year}/{sequence:06d}"
        if not fetch_one(conn, 'SELECT 1 FROM pharmacy_pos_sales WHERE "tenantId" = :t AND'
                               ' "invoiceNumber" = :n', t=tenant, n=candidate):
            return candidate, year
    from app.common.filters.errors import ApiError
    raise ApiError(409, "Could not find an unused INV number after 1000 attempts. The numbering"
                        " series needs looking at.")


def h1_entries(conn: Connection, user: User, sale: dict, items: list, medicines: dict,
               who: dict | None, entry_date=None, sign: int = 1, notes=None) -> None:
    """recordH1RegisterEntries."""
    registrable = [i for i in items if schedule_of(
        (medicines.get(str(i["medicineId"])) or {}).get("schedule")) in REGISTER]
    if not registrable:
        return
    day = entry_date or (str(sale["invoiceDate"]) if sale["invoiceDate"]
                         else datetime.utcnow().date().isoformat())
    by = pharmacist(conn, user.id)
    for item in registrable:
        medicine = medicines[str(item["medicineId"])]
        serial = series(conn, user.tenant_id, "STK", None, "H1" + day[2:].replace("-", ""))
        insert(conn, "pharmacy_schedule_h1_register", {
            "tenantId": user.tenant_id, "entryDate": day, "serialNo": serial,
            "saleId": sale["id"], "saleCode": sale["code"], "invoiceNumber": sale["invoiceNumber"],
            "patientId": sale["patientId"], "patientName": sale["customerName"],
            "patientMobile": sale["customerMobile"],
            "prescriberName": (who or {}).get("name") if (who or {}).get("name") is not None
            else sale["doctorName"],
            "prescriberRegistrationNo": (who or {}).get("registrationNo")
            if (who or {}).get("registrationNo") is not None else sale["doctorRegistrationNo"],
            "prescriptionId": sale["prescriptionId"], "medicineId": medicine["id"],
            "medicineName": medicine["name"], "schedule": schedule_of(medicine.get("schedule")),
            "batchNo": item["batchNo"],
            "expiryDate": str(item["expiryDate"]) if item["expiryDate"] else None,
            "quantity": sign * num(item["qty"]), "dispensedByUserId": user.id,
            "dispensedByName": by["name"], "notes": notes})
