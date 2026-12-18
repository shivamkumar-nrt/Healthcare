"""A clinic with doctors, rotas, fees and a published catalogue for the portal tests."""

import json
import uuid

from tests import scenario
from tests.portal_support import one, run_sql

DAYS = ("Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday")


def doctor(engine, clinic: dict, first: str, *, role="Doctor", profile=True, active=True,
           **columns) -> str:
    t, tag = clinic["tenant"], uuid.uuid4().hex[:8]
    role_id = one(engine, 'INSERT INTO roles (name, "tenantId") VALUES (:n, :t)',
                  n=f"{role}", t=t) if role not in clinic["roles"] else clinic["roles"][role]
    clinic["roles"][role] = role_id
    user = one(engine, 'INSERT INTO users (email, password, "userType", "tenantId", "roleId",'
                       ' "isActive") VALUES (:e, \'unused\', \'TENANT\', :t, :r, :a)',
               e=f"{first.lower()}-{tag}@example.test", t=t, r=role_id, a=active)
    if profile:
        values = {"userId": user, "firstName": first, "lastName": "Rao", **columns}
        names = ", ".join(f'"{key}"' for key in values)
        marks = ", ".join(f":{key}" for key in values)
        one(engine, f"INSERT INTO user_profiles ({names}) VALUES ({marks})", **values)
    return user


def rota(engine, clinic: dict, doctor_id: str, branch: str, sessions, department=None) -> str:
    schedule = one(engine, 'INSERT INTO schedules ("tenantId", "doctorId", "departmentId",'
                           ' "branchId") VALUES (:t, :d, :p, :b)',
                   t=clinic["tenant"], d=doctor_id, p=department or clinic["department"], b=branch)
    for day, start, end, kind, status in sessions:
        one(engine, 'INSERT INTO schedule_sessions ("scheduleId", day, "startTime", "endTime",'
                    ' type, "slotDuration", "maxPatientsPerSlot", status) VALUES'
                    " (:s, :d, :a, :b, :k, 30, 1, :st)",
            s=schedule, d=day, a=start, b=end, k=kind, st=status)
    return schedule


def build(engine) -> dict:
    clinic = scenario.seed(engine)
    clinic["roles"] = {}
    t = clinic["tenant"]
    clinic["branch"] = one(engine, 'INSERT INTO branches ("tenantId", name, code, "isPrimary")'
                                   " VALUES (:t, 'Main', :c, true)", t=t, c=uuid.uuid4().hex[:8])
    clinic["north"] = one(engine, 'INSERT INTO branches ("tenantId", name, code) VALUES'
                                  " (:t, 'Annexe', :c)", t=t, c=uuid.uuid4().hex[:8])
    clinic["department"] = one(engine, 'INSERT INTO departments ("tenantId", name, type) VALUES'
                                       " (:t, 'Skin', 'Clinical')", t=t)
    clinic["doctor"] = doctor(
        engine, clinic, "Asha", specialization="Dermatology", designation="Consultant",
        qualification="MD", experience="12", consultationFee=750, licenseNo="L1", bio="Hi",
        branchId=clinic["branch"], workingDays="Mon-Fri", workingHours="9-5", department="Skin")
    clinic["second"] = doctor(engine, clinic, "Bina", consultationFee=None,
                              departmentId=clinic["department"])
    clinic["idle"] = doctor(engine, clinic, "Chetan")  # no rota: listed, not bookable
    doctor(engine, clinic, "Gone", active=False)
    clinic["nurse"] = doctor(engine, clinic, "Nina", role="Nurse")
    everyday = [(day, "09:00", "11:00", "OPD", "active") for day in DAYS]
    rota(engine, clinic, clinic["doctor"], clinic["branch"],
         everyday + [("Friday", "14:00", "15:00", "Teleconsultation", "active"),
                     ("Monday", "07:00", "08:00", "OPD", "inactive")])
    rota(engine, clinic, clinic["doctor"], clinic["north"],
         [("Sunday", "16:00", "17:00", "OPD", "active")])
    rota(engine, clinic, clinic["second"], clinic["branch"],
         [(day, "12:00", "13:00", "OPD", "active") for day in DAYS]
         + [(day, "15:00", "16:00", "Procedure", "active") for day in DAYS])
    for name, amount, unit, order in (("Follow up", 300, "minutes", 2), ("First", 900, "hours", 1),
                                      ("Free", 0, "minutes", 3)):
        one(engine, 'INSERT INTO staff_consultation_types ("tenantId", "userId", name, duration,'
                    ' "durationUnit", amount, "sortOrder") VALUES (:t, :u, :n, 1, :d, :a, :o)',
            t=t, u=clinic["doctor"], n=name, d=unit, a=amount, o=order)
    catalogue = ('INSERT INTO procedure_catalog ("tenantId", code, name, category, description,'
                 ' "departmentId", "estimatedDurationMinutes", "baseCost", "gstPercent",'
                 ' "taxTreatment", "priceIncludesGst", "materialsRequired", "isActive",'
                 ' "isOnlineBookable", "bookingPath") VALUES (:t, :code, :name, :category, :text,'
                 " :dept, 45, :cost, 18, :tax, :inclusive, CAST(:materials AS jsonb), :active,"
                 " :online, :path)")
    base = {"t": t, "text": "d", "dept": clinic["department"], "category": "Minor",
            "cost": 1000, "tax": "taxable", "inclusive": False, "materials": "[]",
            "active": True, "online": True, "path": "direct"}
    materials = json.dumps([{"unitCost": "12.5", "quantity": 2}, {"unitCost": 5, "quantity": -1}])
    clinic["peel"] = one(engine, catalogue, **{**base, "code": "A", "name": "Peel",
                                               "materials": materials})
    clinic["laser"] = one(engine, catalogue, **{**base, "code": "B", "name": "Laser",
                                                "category": "Major", "inclusive": True,
                                                "dept": None, "text": None})
    one(engine, catalogue, **{**base, "code": "C", "name": "Exempt", "tax": "exempt",
                              "cost": 99.99})
    for code, change in (("D", {"online": False}), ("E", {"active": False}),
                         ("F", {"path": "consultation_first"})):
        one(engine, catalogue, **{**base, "code": code, "name": code, **change})
    items = [{"procedureId": clinic["peel"], "procedureCode": "old", "procedureName": "old",
              "baseCost": 1000, "totalCost": 1180, "count": 2},
             {"procedureId": clinic["laser"], "procedureCode": "B", "procedureName": "Laser",
              "baseCost": 1000, "totalCost": 1000, "count": 1}]
    for code, name, active in (("K1", "Glow", True), ("K2", "Off", False)):
        clinic[name.lower()] = one(
            engine, 'INSERT INTO procedure_packages ("tenantId", code, name, procedures,'
                    ' "packagePrice", "gstPercent", "isActive", "departmentId", "roomCharges")'
                    " VALUES (:t, :c, :n, CAST(:p AS jsonb), 2500, 18, :a, :d, 0)",
            t=t, c=code, n=name, p=json.dumps(items), a=active, d=clinic["department"])
    return clinic


def names(calls, clinic: dict, label: str) -> None:
    calls.clinic(clinic, label)
    for key in ("branch", "north", "department", "doctor", "second", "idle", "nurse", "peel",
                "laser", "glow"):
        calls.alias(clinic[key], f"{label}.{key}")
    for table, column in (("schedules", '"tenantId" = :t'),
                          ("staff_consultation_types", '"tenantId" = :t'),
                          ("procedure_catalog", '"tenantId" = :t')):
        order = {"schedules": '"createdAt", id', "staff_consultation_types": '"sortOrder"',
                 "procedure_catalog": "code"}[table]
        for index, row in enumerate(run_sql(
                calls.engine, f"SELECT id FROM {table} WHERE {column} ORDER BY {order}",
                t=clinic["tenant"])):
            calls.alias(str(row[0]), f"{label}.{table}{index}")
    for index, row in enumerate(run_sql(
            calls.engine, 'SELECT ss.id, u.email FROM schedule_sessions ss JOIN schedules s'
                          ' ON s.id = ss."scheduleId" JOIN users u ON u.id = s."doctorId"'
                          ' WHERE s."tenantId" = :t ORDER BY ss."createdAt", ss.day,'
                          ' ss."startTime", split_part(u.email, \'-\', 1)', t=clinic["tenant"])):
        calls.alias(str(row[0]), f"{label}.session{index}")
    for row in run_sql(calls.engine, 'SELECT email FROM users WHERE "tenantId" = :t',
                       t=clinic["tenant"]):
        calls.alias(row[0], row[0].split("-")[0])
