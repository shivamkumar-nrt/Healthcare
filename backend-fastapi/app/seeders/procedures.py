"""ProcedureSmokeSeeder and HospitalInfrastructureSeeder (dev/demo data for the seeded tenants)."""

import re
from datetime import date, datetime, timedelta

from sqlalchemy import text
from sqlalchemy.engine import Connection

from app.core.passwords import hash_password

from ._common import Json, catalogs, env_secret, upsert_by_keys

DOCTORS_ROLE_NAME = "Doctors"

PATIENT_NAMES = [
    ("Aarav", "Sharma"), ("Diya", "Patel"), ("Vivaan", "Rao"), ("Anika", "Nair"),
    ("Kabir", "Verma"), ("Ira", "Kulkarni"), ("Reyansh", "Bose"), ("Myra", "Singh"),
    ("Advik", "Menon"), ("Saanvi", "Joshi"), ("Arjun", "Das"), ("Kiara", "Iyer"),
    ("Ishaan", "Kapoor"), ("Aadhya", "Mishra"), ("Veer", "Khanna"), ("Riya", "Saxena"),
    ("Yash", "Pillai"), ("Sara", "Thomas"), ("Ritvik", "Shetty"), ("Tara", "Bhat"),
]


def _fmt(d: date) -> str:
    return d.isoformat()


def _days(offset: int) -> date:
    return date.today() + timedelta(days=offset)


def _total(base_cost, gst_percent=0) -> float:
    base, gst = float(base_cost or 0), float(gst_percent or 0)
    return round(base + base * gst / 100 + 1e-9, 2)


def _smoke_tenants(conn: Connection) -> list:
    """shouldSeedProcedureSmokeForTenant: active, seeded, and not the admin tenant."""
    return conn.execute(text(
        'SELECT id, slug FROM tenants WHERE status = \'active\' AND type <> \'admin\''
        ' AND "isSeededTenant" = true AND "deletedAt" IS NULL')).all()


def _upsert_tenant_user(conn, tenant_id, password_hash, email, role_id, profile):
    user = conn.execute(text(
        'SELECT id, "tenantId", "userType", "roleId" FROM users WHERE email = :e'
        ' AND "deletedAt" IS NULL LIMIT 1'), {"e": email}).first()
    if user is None:
        user_id = conn.execute(text(
            'INSERT INTO users (email, password, "userType", "tenantId", "roleId", "isActive",'
            ' "mustChangePassword") VALUES (:e, :p, \'TENANT\', :t, :r, true, false) RETURNING id'),
            {"e": email, "p": password_hash, "t": tenant_id, "r": role_id}).scalar_one()
    else:
        user_id = user.id
        moved = user.tenantId != tenant_id
        sets = []
        if moved or user.userType != "TENANT":
            sets.append("\"tenantId\" = :t, \"userType\" = 'TENANT', \"isActive\" = true")
        # A role the clinic has since given the user by hand is kept.
        if role_id and (not user.roleId or moved):
            sets.append('"roleId" = :r')
        if sets:
            conn.execute(text(f'UPDATE users SET {", ".join(sets)}, "updatedAt" = now()'
                              " WHERE id = :id"), {"t": tenant_id, "r": role_id, "id": user_id})
    existing = conn.execute(text('SELECT id FROM user_profiles WHERE "userId" = :u'
                                 ' AND "deletedAt" IS NULL LIMIT 1'), {"u": user_id}).scalar()
    cols = list(profile)
    if existing is None:
        conn.execute(text(
            'INSERT INTO user_profiles ("userId", ' + ", ".join(f'"{c}"' for c in cols) +
            ") VALUES (:u, " + ", ".join(f":{c}" for c in cols) + ")"), {"u": user_id, **profile})
    else:
        conn.execute(text("UPDATE user_profiles SET " + ", ".join(f'"{c}" = :{c}' for c in cols) +
                          ', "updatedAt" = now() WHERE id = :id'), {**profile, "id": existing})
    return user_id


def _upsert_patient(conn, tenant_id, actor_id, p):
    normalized = p["email"].strip().lower()
    row = conn.execute(text('SELECT id FROM patients WHERE "normalizedEmail" = :n'
                            ' AND "deletedAt" IS NULL LIMIT 1'), {"n": normalized}).scalar()
    params = {"fullName": p["fullName"], "email": p["email"], "normalizedEmail": normalized,
              "gender": p["gender"], "dateOfBirth": p["dateOfBirth"], "status": "ACTIVE",
              "branch": p["branch"], "primaryDoctor": p["primaryDoctor"]}
    if row is None:
        patient_id = conn.execute(text(
            'INSERT INTO patients ("fullName", email, "normalizedEmail", gender, "dateOfBirth",'
            ' status, branch, "primaryDoctor", "totalVisits", allergies, "medicalHistory",'
            ' "currentMedications") VALUES (:fullName, :email, :normalizedEmail, :gender,'
            " :dateOfBirth, :status, :branch, :primaryDoctor, 0, '{}', '{}', '{}') RETURNING id"),
            params).scalar_one()
    else:
        patient_id = row
        conn.execute(text(
            'UPDATE patients SET "fullName"=:fullName, email=:email,'
            ' "normalizedEmail"=:normalizedEmail, gender=:gender, "dateOfBirth"=:dateOfBirth,'
            ' status=:status, branch=:branch, "primaryDoctor"=:primaryDoctor, "updatedAt"=now()'
            " WHERE id=:id"), {**params, "id": patient_id})
    if conn.execute(text('SELECT 1 FROM patient_tenant_links WHERE "tenantId" = :t'
                         ' AND "patientId" = :p AND "deletedAt" IS NULL LIMIT 1'),
                    {"t": tenant_id, "p": patient_id}).scalar() is None:
        conn.execute(text('INSERT INTO patient_tenant_links ("tenantId", "patientId", "createdBy",'
                          ' "updatedBy") VALUES (:t, :p, :a, :a)'),
                     {"t": tenant_id, "p": patient_id, "a": actor_id})
    return patient_id


def _ensure_floor_by_name(conn, tenant_id, branch_id, building_name, floor_name):
    """Port of ensureFloorByName: find-or-create a Building > Floor path by name."""
    name = building_name.strip()
    find_building = (
        'SELECT id FROM hospital_buildings WHERE "tenantId" = :t AND "branchId" = :b'
        ' AND LOWER(BTRIM(name)) = LOWER(:n) AND "deletedAt" IS {} NULL'
        ' ORDER BY "createdAt", id LIMIT 1')
    args = {"t": tenant_id, "b": branch_id, "n": name}
    building = conn.execute(text(find_building.format("")), args).scalar()
    if building is None:
        buried = conn.execute(text(find_building.format("NOT")), args).scalar()
        if buried is not None:  # the unique index covers soft-deleted rows: revive, don't duplicate
            conn.execute(text('UPDATE hospital_buildings SET "deletedAt" = NULL, "isActive" = true,'
                              ' "updatedAt" = now() WHERE id = :id'), {"id": buried})
            building = buried
        else:
            building = conn.execute(text(
                'INSERT INTO hospital_buildings ("tenantId", "branchId", name, "isActive")'
                " VALUES (:t, :b, :n, true) RETURNING id"), args).scalar_one()
    fname = floor_name.strip()
    floor = conn.execute(text(
        'SELECT id FROM hospital_floors WHERE "tenantId" = :t AND "buildingId" = :b'
        ' AND LOWER(BTRIM(name)) = LOWER(:n) AND "deletedAt" IS NULL'
        ' ORDER BY "createdAt", id LIMIT 1'), {"t": tenant_id, "b": building, "n": fname}).scalar()
    if floor is None:
        used = {int(r[0]) for r in conn.execute(text(
            'SELECT "floorNumber" FROM hospital_floors WHERE "tenantId" = :t AND "buildingId" = :b'),
            {"t": tenant_id, "b": building})}
        digits = "".join(ch for ch in fname if ch.isdigit())
        if digits:
            number = int(digits)
        else:
            number = -1 if re.search(r"basement|lower\s*ground", fname, re.I) else 0
        while number in used:
            number += 1
        floor = conn.execute(text(
            'INSERT INTO hospital_floors ("tenantId", "buildingId", name, "floorNumber", "isActive")'
            " VALUES (:t, :b, :n, :f, true) RETURNING id"),
            {"t": tenant_id, "b": building, "n": fname, "f": number}).scalar_one()
    return building, floor


def _consumable(conn, consumable_id):
    return conn.execute(text(
        'SELECT name, category, unit, "issuePrice", "purchasePrice" FROM procedure_consumables'
        " WHERE id = :i"), {"i": consumable_id}).one()


def procedure_smoke_seeder(conn: Connection) -> None:
    smoke = catalogs()["procedureSmoke"]
    procs, rooms_bp, sups_bp = smoke["procedures"], smoke["rooms"], smoke["suppliers"]
    equip_bp, cons_bp = smoke["equipment"], smoke["consumables"]

    for tenant in _smoke_tenants(conn):
        tid = tenant.id
        departments = conn.execute(text(
            'SELECT id, name FROM departments WHERE "tenantId" = :t AND "isActive" = true'
            ' AND "deletedAt" IS NULL ORDER BY "createdAt", id'), {"t": tid}).all()
        branches = conn.execute(text(
            'SELECT id, name FROM branches WHERE "tenantId" = :t AND "isActive" = true'
            ' AND "deletedAt" IS NULL ORDER BY "createdAt", id'), {"t": tid}).all()
        if not departments or not branches:
            continue
        dept_map = {d.name.lower(): d for d in departments}
        password_hash = hash_password(env_secret("SEED_TENANT_USER_PASSWORD", "Password@1234"))

        # The clinic's Doctors role (roleSeeder runs first): doctor pickers find doctors by role.
        doctor_role = conn.execute(text(
            'SELECT id FROM roles WHERE "tenantId" = :t AND name = :n AND "deletedAt" IS NULL'
            " LIMIT 1"), {"t": tid, "n": DOCTORS_ROLE_NAME}).scalar()
        if doctor_role is None:
            print(f'Procedure smoke seed: tenant "{tenant.slug}" has no "{DOCTORS_ROLE_NAME}" role, '
                  "so its demo doctors are left without a role. Run the role seeder first.")

        doctors = []  # (id, email)
        for i, item in enumerate(procs):
            first, *rest = item["name"].replace("Smoke ", "").split(" ")
            dept = dept_map.get(item["departmentName"].lower(), departments[0])
            email = f"procedures-doctor-{i + 1:02d}.{tenant.slug}@test.local"
            uid = _upsert_tenant_user(conn, tid, password_hash, email, doctor_role, {
                "firstName": f"Dr {first}", "lastName": " ".join(rest) or "Clinician",
                "departmentId": dept.id, "department": dept.name,
                "branchId": branches[i % len(branches)].id, "designation": "Consultant",
                "specialization": item["departmentName"], "jobRole": "Doctor",
                "phoneNumber": f"+91 91000{i + 1:05d}"})
            doctors.append((uid, email))
        actor = doctors[0][0]

        patients = []
        for i, (first, last) in enumerate(PATIENT_NAMES):
            patients.append(_upsert_patient(conn, tid, actor, {
                "fullName": f"{first} {last}",
                "email": f"procedures-patient-{i + 1:02d}.{tenant.slug}@test.local",
                "gender": "Male" if i % 2 == 0 else "Female",
                "dateOfBirth": _fmt(_days(-365 * (24 + i))),
                "branch": branches[i % len(branches)].name,
                "primaryDoctor": doctors[i % len(doctors)][1]}))

        suppliers = []
        for s in sups_bp:
            suppliers.append(upsert_by_keys(conn, "procedure_inventory_suppliers",
                {"tenantId": tid, "code": s["code"]},
                {"name": s["name"], "contactPerson": s["contactPerson"], "phone": s["phone"],
                 "email": f"{s['emailHandle']}.{tenant.slug}@test.local", "address": s["address"],
                 "gstin": s["gstin"], "licenseNumber": s["licenseNumber"], "status": s["status"],
                 "rating": s["rating"], "paymentTerms": s["paymentTerms"],
                 "isActive": s["status"] == "Active"}))

        consumables = []
        for i, c in enumerate(cons_bp):
            consumables.append(upsert_by_keys(conn, "procedure_consumables",
                {"tenantId": tid, "code": c["code"]},
                {"name": c["name"], "category": c["category"], "manufacturer": c["manufacturer"],
                 "batchNo": c["batchNo"], "unit": c["unit"], "stockQty": c["stockQty"],
                 "minStockLevel": c["minStockLevel"], "maxStockLevel": c["maxStockLevel"],
                 "reorderLevel": c["reorderLevel"], "purchasePrice": c["purchasePrice"],
                 "issuePrice": c["issuePrice"], "expiryDate": _fmt(_days(c["expiryOffsetDays"])),
                 "locationLabel": c["locationLabel"], "supplierId": suppliers[i % len(suppliers)],
                 "status": c["status"], "isActive": True,
                 "lastRestocked": datetime.now() - timedelta(days=5)}))

        equipment = []  # (id, name, status, code)
        for i, e in enumerate(equip_bp):
            dept = dept_map.get(e["departmentName"].lower(), departments[0])
            eid = upsert_by_keys(conn, "procedure_equipment_assets",
                {"tenantId": tid, "code": e["code"]},
                {"name": e["name"], "category": e["category"], "departmentId": dept.id,
                 "branchId": branches[i % len(branches)].id, "locationLabel": e["locationLabel"],
                 "manufacturer": e["manufacturer"], "modelNumber": e["modelNumber"],
                 "serialNumber": e["serialNumber"], "supplierId": suppliers[i % len(suppliers)],
                 "purchaseDate": _fmt(_days(-180)), "warrantyExpiryDate": _fmt(_days(365)),
                 "status": e["status"],
                 "maintenanceNotes": "Seeded smoke maintenance note."
                 if e["status"] == "Under Maintenance" else None,
                 "isActive": e["status"] != "Retired"})
            equipment.append((eid, e["name"], e["status"], e["code"]))

        procedures = []
        for i, p in enumerate(procs):
            dept = dept_map.get(p["departmentName"].lower(), departments[0])
            eq, con = equipment[i % len(equipment)], consumables[i % len(consumables)]
            pid = upsert_by_keys(conn, "procedure_catalog", {"tenantId": tid, "code": p["code"]}, {
                "departmentId": dept.id, "name": p["name"], "category": p["category"],
                "description": p["description"],
                "estimatedDurationMinutes": p["estimatedDurationMinutes"],
                "baseCost": f"{p['baseCost']:.2f}", "anesthesiaRequired": p["anesthesiaRequired"],
                "anesthesiaType": p["anesthesiaType"], "consentRequired": p["consentRequired"],
                "isActive": True,
                "equipmentRequired": Json([{"equipmentId": str(eq[0]), "label": p["equipmentLabel"],
                                            "quantity": 1, "notes": "Seeded smoke equipment plan"}]),
                "materialsRequired": Json([{
                    "consumableId": str(con), "name": p["materialName"],
                    "category": p["materialCategory"], "quantity": p["materialQuantity"],
                    "unit": p["materialUnit"], "unitCost": p["materialUnitCost"],
                    "notes": "Seeded smoke consumable plan"}]),
                "preOpChecklist": Json(["Identity verified", "Consent reviewed",
                                        "Vitals documented"]),
                "postOpInstructions": Json(["Observe for 30 minutes", "Share discharge summary",
                                            "Book follow-up review"])})
            gst = conn.execute(text('SELECT "gstPercent" FROM procedure_catalog WHERE id = :i'),
                               {"i": pid}).scalar()
            procedures.append({"id": pid, "code": p["code"], "name": p["name"],
                               "baseCost": float(p["baseCost"]), "gstPercent": float(gst or 0),
                               "anesthesiaType": p["anesthesiaType"],
                               "minutes": p["estimatedDurationMinutes"], "dept": dept.id})

        rooms = []  # (id, name)
        for i, r in enumerate(rooms_bp):
            eq = equipment[i % len(equipment)]
            branch = branches[i % len(branches)].id
            eq_status = {"Under Maintenance": "Needs Repair",
                         "Retired": "Out of Service"}.get(eq[2], "Working")
            _, floor_id = _ensure_floor_by_name(conn, tid, branch, r["building"], r["floor"])
            rid = upsert_by_keys(conn, "procedure_rooms", {"tenantId": tid, "code": r["code"]}, {
                "branchId": branch, "floorId": floor_id, "name": r["name"], "type": r["type"],
                "floor": r["floor"], "building": r["building"], "capacity": r["capacity"],
                "status": r["status"], "features": Json(r["features"]),
                "operatingHours": Json({"start": "08:00", "end": "18:00"}),
                "turnaroundTime": 20, "isActive": True,
                "notes": "Seeded room for procedures smoke testing.",
                "lastCleanedAt": datetime.now() - timedelta(days=1),
                "nextMaintenanceDate": _fmt(_days(30)),
                "equipment": Json([{"id": str(eq[0]), "name": eq[1], "status": eq_status,
                                    "lastMaintenance": _fmt(_days(-20))}])})
            rooms.append((rid, r["name"]))

        for i, pr in enumerate(procedures):
            total = _total(pr["baseCost"], pr["gstPercent"])
            gst_amount = round(pr["baseCost"] * pr["gstPercent"] / 100 + 1e-9, 2)
            upsert_by_keys(conn, "procedure_packages",
                {"tenantId": tid, "code": f"SMK-PKG-{i + 1:03d}"}, {
                "departmentId": pr["dept"], "name": f"{pr['name']} Package",
                "description": "Seeded package bundle for procedures smoke testing.",
                "procedures": Json([{"procedureId": str(pr["id"]), "procedureCode": pr["code"],
                                     "procedureName": pr["name"], "baseCost": pr["baseCost"],
                                     "gstPercent": pr["gstPercent"], "gstAmount": gst_amount,
                                     "totalCost": total, "count": 1}]),
                "roomCharges": f"{900 + i * 75:.2f}",
                "packagePrice": f"{max(total - 1200, 1000):.2f}",
                "validityDays": 30 + (i % 3) * 15, "isActive": True})

        today = _fmt(date.today())

        def schedule(**kw):
            keys = {k: kw.pop(k) for k in ("tenantId", "patientId", "procedureId",
                                           "scheduledDate", "scheduledTime")}
            for k in ("plannedEquipment", "plannedConsumables", "assignedEquipment",
                      "actualConsumables"):
                kw[k] = Json(kw[k])
            upsert_by_keys(conn, "procedure_scheduled_cases", keys, kw)

        for i, bp in enumerate(smoke["todayCases"]):
            pr = procedures[i % len(procedures)]
            con_id, eq = consumables[i % len(consumables)], equipment[i % len(equipment)]
            room = rooms[bp["roomIndex"] % len(rooms)]
            con = _consumable(conn, con_id)
            price, status = float(con.issuePrice), bp["status"]
            checked_out = status == "Checked Out"
            schedule(
                tenantId=tid, patientId=patients[i % len(patients)], procedureId=pr["id"],
                scheduledDate=today, scheduledTime=bp["time"],
                doctorId=doctors[i % len(doctors)][0],
                branchId=branches[bp["branchIndex"] % len(branches)].id,
                roomId=room[0], roomLabel=room[1], status=status,
                anesthesiaType=pr["anesthesiaType"], anesthesiologist=f"Dr Ana {i + 1}",
                plannedEquipment=[{"equipmentId": str(eq[0]), "label": eq[1], "quantity": 1,
                                   "notes": "Seeded smoke equipment allocation"}],
                plannedConsumables=[{"consumableId": str(con_id), "name": con.name,
                                     "category": con.category, "quantity": 1, "unit": con.unit,
                                     "unitCost": price,
                                     "notes": "Seeded smoke consumable allocation"}],
                assignedEquipment=[] if status in ("Scheduled", "Pre-Op") else [{
                    "equipmentId": str(eq[0]), "code": eq[3], "name": eq[1],
                    "assignedAt": f"{today}T{bp['time']}:00",
                    "releasedAt": f"{today}T15:15:00" if checked_out else None}],
                actualConsumables=[{"consumableId": str(con_id), "name": con.name,
                                    "category": con.category, "plannedQty": 1, "actualQty": 1,
                                    "unit": con.unit, "unitCost": price, "totalCost": price,
                                    "status": "Used", "notes": "Completed same-day smoke case"}]
                if checked_out else [],
                consentStatus="Pending" if status == "Scheduled" else "Signed",
                specialInstructions=f"Seeded same-day smoke procedure {i + 1}",
                procedureNotes="Completed successfully during smoke seeding."
                if checked_out else None,
                complications=None, outcome="Successful" if checked_out else None,
                postOpNotes="Stable for discharge from recovery." if checked_out else None,
                actualDurationMinutes=max(pr["minutes"] - 5, 15) if checked_out else None,
                totalCost=_total(pr["baseCost"], pr["gstPercent"]))

        for i, bp in enumerate(smoke["logCases"]):
            pr = procedures[i % len(procedures)]
            con_id = consumables[(i + 2) % len(consumables)]
            room = rooms[bp["roomIndex"] % len(rooms)]
            con = _consumable(conn, con_id)
            price, cancelled = float(con.issuePrice), bp["status"] == "Cancelled"
            schedule(
                tenantId=tid, patientId=patients[(i + 10) % len(patients)], procedureId=pr["id"],
                scheduledDate=_fmt(_days(bp["dayOffset"])), scheduledTime=bp["time"],
                doctorId=doctors[(i + 3) % len(doctors)][0],
                branchId=branches[bp["branchIndex"] % len(branches)].id,
                roomId=room[0], roomLabel=room[1], status=bp["status"],
                anesthesiaType=pr["anesthesiaType"], anesthesiologist=f"Dr Archive {i + 1}",
                plannedEquipment=[],
                plannedConsumables=[{"consumableId": str(con_id), "name": con.name,
                                     "category": con.category, "quantity": 1, "unit": con.unit,
                                     "unitCost": price,
                                     "notes": "Seeded log consumable allocation"}],
                assignedEquipment=[],
                actualConsumables=[{
                    "consumableId": str(con_id), "name": con.name, "category": con.category,
                    "plannedQty": 1, "actualQty": 0 if cancelled else 1, "unit": con.unit,
                    "unitCost": price, "totalCost": 0 if cancelled else price,
                    "status": "Not Used" if cancelled else "Used",
                    "notes": "Cancelled during pre-op review." if cancelled
                    else "Consumed during completed smoke procedure."}],
                consentStatus="Signed",
                specialInstructions=f"Seeded archive smoke procedure {i + 1}",
                procedureNotes="Cancelled due to pre-op review finding." if cancelled
                else "Completed without complications.",
                complications=None, outcome="Procedure deferred" if cancelled else "Successful",
                postOpNotes="Rescheduled for later review." if cancelled
                else "Recovered in stable condition.",
                actualDurationMinutes=None if cancelled else max(pr["minutes"] - 10, 20),
                totalCost=0 if cancelled else _total(pr["baseCost"], pr["gstPercent"]))

        statuses = ["Draft", "Ordered", "Partially Received", "Received"]
        for i, con_id in enumerate(consumables):
            supplier_id = suppliers[i % len(suppliers)]
            con = _consumable(conn, con_id)
            qty, unit_price = 10 + i, float(con.purchasePrice)
            subtotal = qty * unit_price
            gst_amount = round(subtotal * 0.12 + 1e-9, 2)
            status = statuses[i % 4]
            received = status in ("Received", "Partially Received")
            order_id = upsert_by_keys(conn, "procedure_consumable_purchase_orders",
                {"tenantId": tid, "code": f"SMK-PPO-{i + 1:03d}"}, {
                "supplierId": supplier_id, "orderDate": _fmt(_days(-(i + 1))),
                "expectedDelivery": _fmt(_days(5 + i)),
                "receivedDate": _fmt(_days(-(i % 3))) if received else None, "status": status,
                "subtotal": subtotal, "gstAmount": gst_amount,
                "totalAmount": round(subtotal + gst_amount, 2),
                "notes": "Seeded purchase order for procedures smoke testing.",
                "createdBy": actor, "receivedBy": actor if received else None})
            item_id = upsert_by_keys(conn, "procedure_consumable_purchase_order_items",
                {"tenantId": tid, "purchaseOrderId": order_id, "consumableId": con_id}, {
                "consumableName": con.name, "qty": qty,
                "receivedQty": qty if i % 4 == 0 else qty // 2 if i % 4 == 1 else 0,
                "unitPrice": unit_price, "gstPercent": 12, "amount": subtotal})
            conn.execute(text('DELETE FROM procedure_consumable_purchase_order_items'
                              ' WHERE "tenantId" = :t AND "purchaseOrderId" = :o AND id != :i'),
                         {"t": tid, "o": order_id, "i": item_id})
            conn.execute(text('UPDATE procedure_inventory_suppliers SET "totalOrders" = 1,'
                              ' "lastOrderDate" = :d, "updatedAt" = now() WHERE id = :id'),
                         {"d": _fmt(_days(-(i + 1))), "id": supplier_id})


def hospital_infrastructure_seeder(conn: Connection) -> None:
    """Building > Floor > Ward > Room > Bed demo hierarchy, per active branch of seeded tenants."""
    for tenant in _smoke_tenants(conn):
        tid = tenant.id
        branches = conn.execute(text(
            'SELECT id, name, code FROM branches WHERE "tenantId" = :t AND "isActive" = true'
            ' AND "deletedAt" IS NULL ORDER BY "isPrimary" DESC, "createdAt" ASC'),
            {"t": tid}).all()
        for bi, branch in enumerate(branches):
            tag = ((branch.code or "").strip() or f"B{bi + 1}").upper()
            for b in catalogs()["buildings"]:
                building = upsert_by_keys(conn, "hospital_buildings",
                    {"tenantId": tid, "branchId": branch.id, "name": b["name"]},
                    {"code": b["code"], "isActive": True})
                for f in b["floors"]:
                    floor = upsert_by_keys(conn, "hospital_floors",
                        {"tenantId": tid, "buildingId": building, "floorNumber": f["floorNumber"]},
                        {"name": f["name"], "isActive": True})
                    for w in f["wards"]:
                        _ward_room_beds(conn, tid, branch.id, tag, building, floor, w)


def _ward_room_beds(conn, tid, branch_id, tag, building, floor, w) -> None:
    ward = conn.execute(text(
        'SELECT id, "ratePerDay" FROM hospital_wards WHERE "tenantId" = :t AND "floorId" = :f'
        ' AND name = :n AND "deletedAt" IS NULL ORDER BY "createdAt", id LIMIT 1'),
        {"t": tid, "f": floor, "n": w["name"]}).first()
    if ward is None:
        ward_id = conn.execute(text(
            'INSERT INTO hospital_wards ("tenantId", "floorId", name, code, "wardType",'
            ' "ratePerDay", "isActive") VALUES (:t, :f, :n, :c, :wt, :r, true) RETURNING id'),
            {"t": tid, "f": floor, "n": w["name"], "c": w["wardCode"], "wt": w["wardType"],
             "r": w["ratePerDay"]}).scalar_one()
    else:
        ward_id = ward.id
        # A tariff someone typed into the UI is a deliberate number: only fill it in when unset.
        rate = ward.ratePerDay if float(ward.ratePerDay or 0) else w["ratePerDay"]
        conn.execute(text('UPDATE hospital_wards SET code = :c, "wardType" = :wt, "ratePerDay" = :r,'
                          ' "isActive" = true, "updatedAt" = now() WHERE id = :id'),
                     {"c": w["wardCode"], "wt": w["wardType"], "r": rate, "id": ward_id})

    floor_name = conn.execute(text("SELECT name FROM hospital_floors WHERE id = :i"),
                              {"i": floor}).scalar()
    building_name = conn.execute(text("SELECT name FROM hospital_buildings WHERE id = :i"),
                                 {"i": building}).scalar()
    room_values = {"type": w["roomType"], "floorId": floor, "floor": floor_name,
                   "building": building_name, "capacity": w["capacity"], "wardId": ward_id,
                   "branchId": branch_id, "isActive": True}
    room = upsert_by_keys(conn, "procedure_rooms",
                          {"tenantId": tid, "code": f"{w['roomCode']}-{tag}"},
                          {"name": f"{w['roomName']} ({tag})", **room_values},
                          update_values=room_values)

    seeded_status = {s["bedNumber"]: s for s in w.get("bedStatuses", [])}
    for n in range(1, w["bedCount"] + 1):
        number = f"B{n}"
        s = seeded_status.get(number)
        status, note = (s["status"] if s else "Vacant"), (s["statusNote"] if s else None)
        changed_at = None if status == "Vacant" else datetime.now()
        bed = conn.execute(text(
            'SELECT id, status, "currentAdmissionId" FROM hospital_beds WHERE "tenantId" = :t'
            ' AND "roomId" = :r AND "bedNumber" = :n AND "deletedAt" IS NULL LIMIT 1'),
            {"t": tid, "r": room, "n": number}).first()
        if bed is None:
            conn.execute(text(
                'INSERT INTO hospital_beds ("tenantId", "roomId", "branchId", "bedNumber", category,'
                ' status, "statusNote", "statusChangedAt", "isActive") VALUES (:t, :r, :b, :n, :c,'
                " :s, :note, :at, true)"),
                {"t": tid, "r": room, "b": branch_id, "n": number, "c": w["bedCategory"],
                 "s": status, "note": note, "at": changed_at})
        else:
            sets = 'category = :c, "branchId" = :b, "isActive" = true, "updatedAt" = now()'
            # A bed holding a patient keeps its status.
            if bed.status != "Occupied" and not bed.currentAdmissionId:
                sets += ', status = :s, "statusNote" = :note, "statusChangedAt" = :at'
            conn.execute(text(f"UPDATE hospital_beds SET {sets} WHERE id = :id"),
                         {"c": w["bedCategory"], "b": branch_id, "s": status, "note": note,
                          "at": changed_at, "id": bed.id})
