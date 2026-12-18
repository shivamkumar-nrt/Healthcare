"""A clinic with wards, beds, patients and doctors, for the IPD parity tests."""

import json
import re
import uuid
from datetime import datetime, timedelta

from sqlalchemy import text

from app.common.guards.permissions import PERMISSIONS
from tests import scenario
from tests.harness import Recorder

_UUID = re.compile(r"[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}")
_STAMP = re.compile(r"\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z")
SLUGS = sorted(k for k in PERMISSIONS if k.startswith(("tenant:ipd.", "tenant:patients:")))
PLAN = tuple(sorted({PERMISSIONS[k]["requirement"]["slug"] for k in SLUGS
                     if PERMISSIONS[k]["requirement"]["type"] == "feature"}))


def add(engine, table: str, **values) -> str:
    """One row; dicts and lists of dicts go in as jsonb."""
    columns = ", ".join(f'"{k}"' for k in values)
    marks = ", ".join(f"CAST(:{k} AS jsonb)" if isinstance(v, (dict, list)) else f":{k}"
                      for k, v in values.items())
    bound = {k: json.dumps(v) if isinstance(v, (dict, list)) else list(v) if isinstance(v, tuple) else v
             for k, v in values.items()}
    with engine.begin() as c:
        return str(c.execute(text(f"INSERT INTO {table} ({columns}) VALUES ({marks}) RETURNING id"),
                             bound).scalar_one())


def run_sql(engine, sql: str, **params) -> list:
    with engine.begin() as c:
        result = c.execute(text(sql), params)
        return [list(r) for r in result] if result.returns_rows else []


def _role(engine, tenant: str, name: str, slugs) -> str:
    role = add(engine, "roles", name=name, tenantId=tenant)
    for slug in slugs:
        required = PERMISSIONS[slug]
        found = run_sql(engine, "SELECT id FROM permissions WHERE slug = :s", s=slug)
        permission = str(found[0][0]) if found else add(
            engine, "permissions", slug=slug, permission=required["permission"],
            user="tenant", feature=required["feature"])
        run_sql(engine, 'INSERT INTO role_permissions ("roleId", "permissionId") VALUES (:r, :p)',
                r=role, p=permission)
    return role


class World:
    def __init__(self, engine):
        self.engine = engine
        clinic = scenario.seed(engine, features=PLAN)
        self.clinic, self.tenant = clinic, clinic["tenant"]
        tag = self.tag = uuid.uuid4().hex[:8]
        self.names: dict = {self.tenant: "<tenant>", tag.upper(): "<TAG>"}
        self.branch = self.alias(add(engine, "branches", tenantId=self.tenant, name="Main",
                                     code=tag, isPrimary=True), "main")
        self.north = self.alias(add(engine, "branches", tenantId=self.tenant, name="North",
                                    code="n" + tag, isPrimary=False), "north")
        self.roles = {"Director": _role(engine, self.tenant, "Director", SLUGS)}
        self.director = self.user("director", "Director", "Dana", "Director")
        self.doctor = self.user("doctor", "Doctor", "Asha", "Rao")
        self.doctor2 = self.user("doctor2", "Doctor", "Dr. Vik", "Sen")

    def alias(self, value: str, name: str) -> str:
        self.names[value] = f"<{name}>"
        return value

    def user(self, key, role, first, last, slugs=SLUGS, branch=None) -> str:
        """Also registered as a caller: `who=key`."""
        engine = self.engine
        if role not in self.roles:
            self.roles[role] = _role(engine, self.tenant, role, slugs)
        user = add(engine, "users", email=f"{key}-{self.tag}@example.test", password="unused",
                   userType="TENANT", tenantId=self.tenant, roleId=self.roles[role])
        add(engine, "user_profiles", userId=user, firstName=first, lastName=last,
            branchId=branch or self.branch)
        add(engine, "user_branch_assignments", tenantId=self.tenant, userId=user,
            branchId=branch or self.branch, isPrimary=True)
        self.clinic["users"][key] = user
        return self.alias(user, key)

    def ward(self, name: str, rate: float = 1500, beds: int = 3, branch=None) -> dict:
        engine, t, branch = self.engine, self.tenant, branch or self.branch
        building = add(engine, "hospital_buildings", tenantId=t, branchId=branch, name=f"Block {name}")
        floor = add(engine, "hospital_floors", tenantId=t, buildingId=building, name="Ground",
                    floorNumber=0)
        ward = add(engine, "hospital_wards", tenantId=t, floorId=floor, name=name,
                   wardType="General", ratePerDay=rate)
        room = add(engine, "procedure_rooms", tenantId=t, name=f"{name} R1",
                   code=f"{name}-{self.tag}", type="Room", floor="G", building=name,
                   wardId=ward, branchId=branch, floorId=floor)
        made = {"building": building, "floor": floor, "ward": ward, "room": room}
        for key, value in made.items():
            self.alias(value, f"{name}.{key}")
        made["beds"] = [self.alias(add(engine, "hospital_beds", tenantId=t, roomId=room,
                                       branchId=branch, bedNumber=f"{name}{i}"), f"{name}{i}")
                        for i in range(1, beds + 1)]
        return made

    def patient(self, name: str, **values) -> str:
        values = {"dateOfBirth": "1980-05-05", "gender": "Female", **values}
        patient = add(self.engine, "patients", fullName=name, **values)
        add(self.engine, "patient_tenant_links", patientId=patient, tenantId=self.tenant)
        number = run_sql(self.engine, 'SELECT "patientNumber" FROM patients WHERE id = :i', i=patient)
        self.names[number[0][0]] = f"<uhid {name}>"
        return self.alias(patient, name)

    def admission(self, patient: str, bed: str, ward: dict, days_ago: int = 3,
                  doctor=None, branch=None, **values) -> str:
        """An admission written straight to the tables, with its bed stay."""
        engine, t, branch = self.engine, self.tenant, branch or self.branch
        at = datetime.utcnow().replace(microsecond=0) - timedelta(days=days_ago)
        number = values.pop("number", f"ADM-{uuid.uuid4().hex[:8]}")
        status = values.get("status", "Active")
        admission = add(engine, "ipd_admissions", tenantId=t, branchId=branch, patientId=patient,
                        doctorId=doctor or self.doctor, bedId=bed, admissionType="Planned",
                        admittedOn=at, provisionalDiagnosis="Fever", paymentMode="Cash",
                        emergencyContact="Ravi", emergencyPhone="9876543210",
                        createdByUserId=self.director, admissionNumber=number,
                        **values)
        add(engine, "ipd_bed_stays", tenantId=t, branchId=branch, admissionId=admission, bedId=bed,
            wardId=ward["ward"], wardName="W", ratePerDay=1000, startReason="Admission",
            allocatedAt=at, allocatedByUserId=self.director,
            releasedAt=None if status == "Active" else at + timedelta(days=1))
        if status == "Active":
            run_sql(engine, 'UPDATE hospital_beds SET status = \'Occupied\','
                    ' "currentAdmissionId" = :a WHERE id = :b', a=admission, b=bed)
        self.names[number] = "<admission number>"
        return self.alias(admission, f"adm {self.patient_name(patient)}")

    def patient_name(self, patient: str) -> str:
        return self.names[patient].strip("<>")


def medicine(engine, tenant: str, name: str, **values) -> str:
    return add(engine, "pharmacy_medicines", tenantId=tenant, code=f"M{uuid.uuid4().hex[:8]}",
               name=name, genericName=values.pop("genericName", name), category="Tablet",
               manufacturer="Acme", mrp=10, purchasePrice=5, sellingPrice=8, **values)


class Ipd(Recorder):
    """Ids not named by the script and times set by the server are blanked."""

    def __init__(self, client, world: World, base: str = "/api/v1/ipd"):
        super().__init__(client, base, world.clinic, names=world.names)
        self.world = world
        self.started = datetime.utcnow() - timedelta(minutes=2)

    def _stamp(self, match) -> str:
        """A time near the run, as whole hours from its start: two runs then agree."""
        hours = (datetime.fromisoformat(match[0][:-1]) - self.started).total_seconds() / 3600
        return f"<T{round(hours):+d}h>" if abs(hours) < 24 * 30 else match[0]

    def _clean(self, value):
        if isinstance(value, str):
            for real, alias in self.names.items():
                value = value.replace(real, alias)
            value = _UUID.sub("<uuid>", value)
            return _STAMP.sub(self._stamp, value)
        return super()._clean(value)

    def __call__(self, step, method, path="", who="director", **kwargs):
        headers = scenario.headers(self.clinic, who) if isinstance(who, str) else who
        response = self.client.request(method, self.base + path, headers=headers, **kwargs)
        body = response.json()
        self.log.append((step, response.status_code, self._clean(body)))
        return body

    def journal(self, step="journal"):
        """Every activity log entry of this clinic, ids blanked."""
        found = run_sql(self.world.engine, 'SELECT action::text, "entityType", "oldData", "newData"'
                        ' FROM activity_logs WHERE "tenantId" = :t ORDER BY "createdAt", id',
                        t=self.world.tenant)
        self.log.append((step, 0, self._clean(found)))


def statuses(log) -> dict:
    return {step: (status, body) for step, status, body in log}
