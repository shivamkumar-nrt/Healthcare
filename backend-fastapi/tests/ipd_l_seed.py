"""Admissions seeded straight into the database, and a recorder for the second IPD half."""

import json
import re
import uuid
from datetime import UTC, datetime, timedelta

from sqlalchemy import text

from app.common.guards.permissions import PERMISSIONS
from tests import scenario
from tests.clinic_grants import clinic_with

GRANTS = tuple(k for k in PERMISSIONS if k.startswith("tenant:ipd.")) + (
    "tenant:opd.appointment:booking",)
_UUID = re.compile(r"[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}")
_STAMP = re.compile(r"\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d{3})?(Z|\+00:00)?")


def ago(**delta) -> datetime:
    """A naive UTC instant, as the chart's timestamp columns hold it."""
    return (datetime.now(UTC) - timedelta(**delta)).replace(tzinfo=None, microsecond=0)


def insert(c, table: str, **values) -> str:
    names = ", ".join(f'"{k}"' for k in values)
    binds, params = [], {}
    for key, value in values.items():
        if isinstance(value, dict) or (isinstance(value, list) and value
                                       and isinstance(value[0], dict)):
            binds.append(f"CAST(:{key} AS jsonb)")
            params[key] = json.dumps(value)
        else:
            binds.append(f":{key}")
            params[key] = value
    return str(c.execute(text(f"INSERT INTO {table} ({names}) VALUES ({', '.join(binds)})"
                              " RETURNING id"), params).scalar_one())


class Ipd:
    """One freshly seeded clinic per server: two branches, a ward, beds and patients."""

    def __init__(self, client, engine, base: str = "/api/v1/ipd", grants=GRANTS):
        self.client, self.engine, self.base = client, engine, base
        self.clinic = clinic_with(engine, *grants)
        self.tenant = self.clinic["tenant"]
        self.director = self.clinic["users"]["director"]
        self.ids: dict[str, str] = {}
        self.extra: dict[str, str] = {}
        self.log: list = []
        self._beds = 0
        self.name("tenant", self.tenant)
        self.name("director", self.director)
        self.name("branch", self.clinic["branch"])
        with engine.begin() as c:
            t = self.tenant
            insert(c, "user_profiles", userId=self.director, firstName="Dee", lastName="Rector")
            self.name("annex", insert(c, "branches", tenantId=t, name="Annex",
                                      code=uuid.uuid4().hex[:6]))
            self.name("dept", insert(c, "departments", tenantId=t, name="Medicine",
                                     type="Clinical"))
            self.name("doctor", self.staff(c, "Asha", "Rao", "Doctors"))
            self.name("nurse", self.staff(c, "Nina", "Das", "Nurse"))
            for branch, key in (("branch", ""), ("annex", "annex_")):
                building = insert(c, "hospital_buildings", tenantId=t,
                                  branchId=self.ids[branch], name=f"{key}Block")
                floor = insert(c, "hospital_floors", tenantId=t, buildingId=building,
                               name="G", floorNumber=0)
                ward = insert(c, "hospital_wards", tenantId=t, floorId=floor,
                              name=f"{key}General Ward", wardType="General", ratePerDay=1500)
                self.name(f"{key}ward", ward)
                self.name(f"{key}room", insert(
                    c, "procedure_rooms", tenantId=t, name=f"{key}R1", code=f"{key}R1",
                    type="Ward", floor="G", building="Block", wardId=ward, floorId=floor,
                    branchId=self.ids[branch]))

    def name(self, key: str, value: str) -> str:
        self.ids[key] = value
        return value

    def staff(self, c, first: str, last: str, role: str) -> str:
        t = self.tenant
        found = c.execute(text('SELECT id FROM roles WHERE "tenantId" = :t AND name = :n'),
                          {"t": t, "n": role}).scalar()
        role_id = str(found) if found else insert(c, "roles", name=role, tenantId=t)
        user = insert(c, "users", email=f"{uuid.uuid4().hex[:8]}@example.test",
                      password="unused", userType="TENANT", tenantId=t, roleId=role_id)
        insert(c, "user_profiles", userId=user, firstName=first, lastName=last,
               branchId=self.ids["branch"])
        return user

    def patient(self, c, key: str, full_name: str, **columns) -> str:
        found = insert(c, "patients", fullName=full_name,
                       patientNumber=f"P-{uuid.uuid4().hex[:8]}", **columns)
        insert(c, "patient_tenant_links", patientId=found, tenantId=self.tenant)
        number = c.execute(text('SELECT "patientNumber" FROM patients WHERE id = :i'),
                           {"i": found}).scalar_one()
        self.extra[number] = f"<{key} no>"
        return self.name(key, found)

    def admit(self, key: str, full_name: str, branch: str = "branch", **columns) -> str:
        """An admission with its own patient and bed. Ids: key, key_patient, key_bed."""
        self._beds += 1
        prefix = "annex_" if branch == "annex" else ""
        number = f"IPD-{self.tenant[-8:]}-{self._beds:04d}"
        with self.engine.begin() as c:
            patient = self.patient(c, f"{key}_patient", full_name)
            bed = self.name(f"{key}_bed", insert(
                c, "hospital_beds", tenantId=self.tenant, roomId=self.ids[f"{prefix}room"],
                branchId=self.ids[branch], bedNumber=f"B{self._beds}"))
            values = {
                "tenantId": self.tenant, "branchId": self.ids[branch], "patientId": patient,
                "doctorId": self.ids["doctor"], "departmentId": self.ids["dept"], "bedId": bed,
                "admissionType": "Planned", "status": "Active",
                "admittedOn": ago(days=3), "provisionalDiagnosis": "Fever",
                "paymentMode": "Cash", "emergencyContact": "Kin", "emergencyPhone": "999",
                "createdByUserId": self.director, "admissionNumber": number, **columns,
            }
            admission = insert(c, "ipd_admissions", **values)
        self.extra[number] = f"<{key} number>"
        return self.name(key, admission)

    def add(self, table: str, **values) -> str:
        with self.engine.begin() as c:
            return insert(c, table, **values)

    def medicine(self, name: str, **columns) -> str:
        values = {"tenantId": self.tenant, "name": name, "code": uuid.uuid4().hex[:10],
                  "genericName": name, "category": "Tablet", "manufacturer": "Acme", "mrp": 10,
                  "purchasePrice": 5, "sellingPrice": 8, **columns}
        return self.name(f"med {name}", self.add("pharmacy_medicines", **values))

    def chart(self, table: str, admission: str, **values) -> str:
        """A row of a nursing-style table: tenant, branch and patient follow the admission."""
        return self.add(table, tenantId=self.tenant, branchId=self.ids["branch"],
                        admissionId=self.ids[admission],
                        patientId=self.ids[f"{admission}_patient"], **values)

    def sql(self, sql: str, **params) -> None:
        with self.engine.begin() as c:
            c.execute(text(sql), {"t": self.tenant, **params})

    def headers(self, who="director"):
        return scenario.headers(self.clinic, who)

    def clean(self, value):
        if isinstance(value, dict):
            return {k: self.clean(v) for k, v in value.items()}
        if isinstance(value, list):
            return [self.clean(v) for v in value]
        if isinstance(value, str):
            known = {**{v: f"<{k}>" for k, v in self.ids.items()}, **self.extra}
            for real, alias in known.items():
                value = value.replace(real, alias)
            value = _UUID.sub("<uuid>", value)
            value = value.replace(self.tenant[-8:], "<t>")
            now = datetime.now(UTC)

            def stamp(match):
                moment = datetime.fromisoformat(match[0].replace("Z", "+00:00"))
                moment = moment if moment.tzinfo else moment.replace(tzinfo=UTC)
                return "<now>" if abs(now - moment) < timedelta(minutes=30) else match[0]

            value = _STAMP.sub(stamp, value)
            # seeded offsets from "now" differ by seconds between the two runs
            return re.sub(_STAMP, lambda m: "<recent>" if _near(m[0], now) else m[0], value)
        return value

    def __call__(self, step, method, path="", who="director", base=None, **kwargs):
        headers = self.headers(who) if isinstance(who, str) else who
        response = self.client.request(method, (self.base if base is None else base) + path,
                                       headers=headers, **kwargs)
        try:
            body = response.json()
        except ValueError:
            body = {"text": response.text}
        assert step not in {s for s, _, _ in self.log}, f"step used twice: {step}"
        self.log.append((step, response.status_code, self.clean(body)))
        return body

    def data(self, step, method, path="", **kwargs):
        return self(step, method, path, **kwargs).get("data")

    def table(self, step: str, sql: str, **params) -> list:
        """Stored rows, compared like a response. `:t` is the tenant."""
        with self.engine.connect() as c:
            found = c.execute(text(sql), {"t": self.tenant, **params}).all()
        stored = [[self.clean(_plain(v)) for v in row] for row in found]
        self.log.append((step, 0, stored))
        return stored

    def journal(self, step: str = "journal") -> list:
        return self.table(step, 'SELECT action::text, "entityType", "actorNamespace"::text,'
                                ' "oldData", "newData" FROM activity_logs WHERE "tenantId" = :t'
                                ' ORDER BY "createdAt", "entityType"')


def _near(value: str, now: datetime) -> bool:
    moment = datetime.fromisoformat(value.replace("Z", "+00:00"))
    moment = moment if moment.tzinfo else moment.replace(tzinfo=UTC)
    return abs(now - moment) < timedelta(days=8)


def _plain(value):
    if value is None or isinstance(value, (str, int, float, bool, dict, list)):
        return value
    if isinstance(value, datetime):
        return value.isoformat(timespec="milliseconds") + ("Z" if not value.tzinfo else "")
    return str(value)
