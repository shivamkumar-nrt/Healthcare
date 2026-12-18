"""Shared by the insurance tests: a clinic whose Director holds the insurance grants."""

import json
import re
import uuid

from sqlalchemy import text

from tests import scenario
from tests.harness import Recorder, director_clinic

PLAN = ("finance.insurance.claims",)


def clinic_with(engine, grants: dict, plan: tuple = PLAN) -> dict:
    """`grants` is {feature: (action, ...)}. Adds a second branch as clinic["north"]."""
    first, *rest = grants
    clinic = director_clinic(engine, first, grants[first], plan)
    with engine.begin() as c:
        role = c.execute(text('SELECT "roleId" FROM users WHERE id = :id'),
                         {"id": clinic["users"]["director"]}).scalar_one()
        for feature in rest:
            for action in grants[feature]:
                slug = f"tenant:{feature}:{action}"
                found = c.execute(text("SELECT id FROM permissions WHERE slug = :s"), {"s": slug}).scalar()
                if not found:
                    found = scenario._one(
                        c, 'INSERT INTO permissions (slug, permission, "user", feature)'
                           " VALUES (:s, :a, 'tenant', :f)", s=slug, a=action, f=feature)
                c.execute(text('INSERT INTO role_permissions ("roleId", "permissionId")'
                               " VALUES (:r, :p)"), {"r": role, "p": str(found)})
        clinic["north"] = scenario._one(
            c, 'INSERT INTO branches ("tenantId", name, code) VALUES (:t, \'North\', :code)',
            t=clinic["tenant"], code="N" + clinic["slug"][-6:])
    return clinic


def journal(engine, tenant_id: str, clean) -> list:
    """The tenant's audit trail, ids replaced."""
    with engine.connect() as c:
        rows = c.execute(text(
            'SELECT action::text, "entityType", "entityId", "oldData", "newData" FROM activity_logs'
            ' WHERE "tenantId" = :t ORDER BY "createdAt", id'), {"t": tenant_id}).all()
    return clean([[r[0], r[1], str(r[2]), r[3], r[4]] for r in rows])


VOLATILE = ("verifiedAt", "kycVerifiedAt", "consentCapturedAt", "expiresAt", "checkedAt",
            "simulatedOtp", "createdAt", "updatedAt",
            "submittedAt", "decisionAt", "settledAt",
            "respondedAt", "resolvedAt", "closedAt", "vingsSyncedAt")


class Masked(Recorder):
    """Also hides the instants and random references insurance routes answer with."""

    def _clean(self, value):
        if isinstance(value, dict):
            return {k: ("<set>" if v else v) if k in VOLATILE else self._clean(v)
                    for k, v in value.items()}
        value = super()._clean(value)
        if isinstance(value, str):
            value = re.sub(r"(VINGS-[A-Z]+-SIM-(?:\d{8}-)?)\d{6}", r"\1<n>", value)
            value = re.sub(r"(VINGS-UTR-\d{8}-)\d{6}", r"\1<n>", value)
            value = re.sub(r"VINGS-QRY-SIM-[A-Za-z0-9]+-01", "VINGS-QRY-SIM-<n>-01", value)
            value = re.sub(r"BIS checked [0-9T:.Z-]+", "BIS checked <time>", value)
        return value


class World:
    """Patients, a bed and the rows a link hangs on."""

    def __init__(self, engine, clinic):
        self.engine, self.clinic = engine, clinic
        self.t, self.branch = clinic["tenant"], clinic["branch"]

    def one(self, sql, **params):
        with self.engine.begin() as c:
            return str(c.execute(text(sql + " RETURNING id"), params).scalar_one())

    def value(self, sql, **params):
        with self.engine.connect() as c:
            return c.execute(text(sql), params).scalar_one()

    def patient(self, name, gender="Female", born="1990-01-15", tenant=None):
        found = self.one('INSERT INTO patients ("fullName", gender, "dateOfBirth", "policyNumber")'
                         " VALUES (:n, :g, :d, 'SECRET-1')", n=name, g=gender, d=born)
        self.one('INSERT INTO patient_tenant_links ("patientId", "tenantId") VALUES (:p, :t)',
                 p=found, t=tenant or self.t)
        return found

    def appointment(self, patient):
        department = self.one('INSERT INTO departments ("tenantId", name, code) VALUES'
                              " (:t, 'Gen', :c)", t=self.t, c=uuid.uuid4().hex[:8])
        return self.one(
            'INSERT INTO appointments ("tenantId", "patientId", "doctorId", "departmentId",'
            ' "branchId", "appointmentDate", "startTime", "endTime") VALUES'
            " (:t, :p, :u, :d, :b, '2026-05-06', '10:00', '10:15')", t=self.t, p=patient,
            u=self.clinic["users"]["director"], d=department, b=self.branch)

    def admission(self, patient, branch=None):
        building = self.one('INSERT INTO hospital_buildings ("tenantId", "branchId", name) VALUES'
                            " (:t, :b, :n)", t=self.t, b=self.branch, n=uuid.uuid4().hex[:8])
        floor = self.one('INSERT INTO hospital_floors ("tenantId", "buildingId", name,'
                         " \"floorNumber\") VALUES (:t, :b, 'First', 1)", t=self.t, b=building)
        room = self.one('INSERT INTO procedure_rooms ("tenantId", name, code, type, floor,'
                        " building, \"floorId\") VALUES (:t, :c, :c, 'ward', '1', 'A', :f)",
                        t=self.t, c=uuid.uuid4().hex[:8], f=floor)
        bed = self.one('INSERT INTO hospital_beds ("tenantId", "roomId", "branchId", "bedNumber")'
                       " VALUES (:t, :r, :b, '1')", t=self.t, r=room, b=self.branch)
        number = "ADM-" + uuid.uuid4().hex[:8]
        found = self.one(
            'INSERT INTO ipd_admissions ("tenantId", "branchId", "patientId", "doctorId", "bedId",'
            ' "admissionType", "admittedOn", "provisionalDiagnosis", "paymentMode",'
            ' "emergencyContact", "emergencyPhone", "createdByUserId", "admissionNumber", status) VALUES'
            " (:t, :b, :p, :u, :bed, 'Planned', '2026-05-06 10:00', 'x', 'Cash', 'x', '1', :u, :n,"
            " :s)",
            t=self.t, b=branch or self.branch, p=patient, u=self.clinic["users"]["director"],
            bed=bed, n=number, s="Discharged" if branch else "Active")
        return found, number, [building, floor, room, bed]


class Setup:
    """A clinic with patients and insurance links for the case modules, ids aliased."""

    def __init__(self, client, engine, grants: dict):
        masters = ("claim-type", "provider-type", "provider", "tpa", "policy", "hbp-package")
        grants = {**grants, "insurance.patient-link": ("create", "update"),
                  **{f"insurance.{f}": ("create",) for f in masters}}
        self.clinic, self.other = clinic_with(engine, grants), clinic_with(engine, grants)
        self.branch, self.north = self.clinic["branch"], self.clinic["north"]
        self.t = self.clinic["tenant"]
        self.world = World(engine, self.clinic)
        self.nothing = str(uuid.uuid4())
        tag = self.clinic["slug"].split("-")[1]
        self.call = Masked(client, "/api/v1/insurance", self.clinic, names={
            self.branch: "<main>", self.north: "<north>", self.t: "<tenant>",
            self.other["branch"]: "<otherbranch>", self.nothing: "<nothing>",
            self.clinic["users"]["director"]: "<director>", tag[-6:]: "<tag>", tag[:8]: "<tag8>"})
        self.alias(self.world.value("SELECT code FROM branches WHERE id = :i", i=self.branch),
                   "code")
        email = self.world.value("SELECT email FROM users WHERE id = :i",
                                 i=self.clinic["users"]["director"])
        self.alias(email, "director email")
        self.other_headers = scenario.headers(self.other, "director")

    def alias(self, value, name: str):
        self.call.names[value] = f"<{name}>"
        return value

    def person(self, name: str, **kwargs) -> str:
        found = self.alias(self.world.patient(name, **kwargs), f"patient {name}")
        self.alias(self.world.value('SELECT "patientNumber" FROM patients WHERE id = :i', i=found),
                   f"no {name}")
        return found

    def admission(self, patient: str, label: str, branch=None) -> str:
        found, number, parts = self.world.admission(patient, branch)
        self.alias(found, label)
        self.alias(number, f"{label} number")
        for index, part in enumerate(parts):
            self.alias(part, f"{label} part{index}")
        return found

    def make(self, path: str, **body) -> str:
        out = self.call(f"make {path} {len(self.call.log)}", "POST", f"/{path}",
                        json={"branchId": self.branch, **body})
        assert out.get("data"), (path, out)
        return out["data"]["id"]

    def links(self) -> None:
        """Asha on a plain insurer, Ravi on the VIDAL TPA, Mira on PM-JAY (not yet verified)."""
        health = self.make("provider-types", code="HEALTH", name="Health")
        self.insurer = self.make("providers", providerTypeId=health, code="PLAIN", name="Plain Co")
        self.pmjay = self.make("providers", providerTypeId=health, code="AYUSHMAN",
                               name="Ayushman")
        self.medi = self.make("tpas", code="MEDI", name="Medi")
        self.vidal = self.make("tpas", code="VIDAL", name="Vidal Health")
        self.claim_type = self.make("claim-types", code="CL", name="Cashless")

        def policy(insurer, number):
            return self.make("policies", insurerId=insurer, policyNumber=number,
                             planName=f"Plan {number}", policyType="FAMILY",
                             startDate="2026-01-01", endDate="2028-12-31", sumInsured=100000)

        plain_policy, pmjay_policy = policy(self.insurer, "P-1"), policy(self.pmjay, "A-1")
        self.asha = self.person("Asha Kumar")
        self.ravi = self.person("Ravi Singh", gender="Male")
        self.mira = self.person("Mira Nair")
        common = {"claimTypeId": self.claim_type}
        self.link = self.make("patient-links", patientId=self.asha, policyId=plain_policy,
                              memberId="MEM-1", tpaId=self.medi, **common)
        self.vidal_link = self.make("patient-links", patientId=self.ravi, policyId=plain_policy,
                                    memberId="MEM-2", tpaId=self.vidal, **common)
        self.pmjay_link = self.make(
            "patient-links", patientId=self.mira, policyId=pmjay_policy, memberId="KA-09-482109",
            pmjayBeneficiary={
                "pmjayId": "KA-09-482109", "familyId": "F", "beneficiaryName": "Mira Nair",
                "gender": "F", "age": 36, "cardStatus": "ISSUED", "state": "Karnataka",
                "district": "Mysuru", "category": "RURAL", "validTill": "2031-01-01"},
            **common)

    def history(self, entity_type: str) -> list:
        """The audit trail of one entity type, aliased like the responses."""
        entries = [e for e in journal(self.world.engine, self.t, lambda v: v)
                   if e[1] == entity_type]
        return self.call._clean(json.loads(json.dumps(entries)))
