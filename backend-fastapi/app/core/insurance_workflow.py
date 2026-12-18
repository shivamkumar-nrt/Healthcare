"""What the insurance case records (authorisations, claims, settlements) have in common."""

import re
from collections.abc import Callable
from dataclasses import dataclass
from datetime import UTC, datetime

from fastapi import Request
from sqlalchemy import text
from sqlalchemy.engine import Connection, Engine

from app.common.guards.auth import User
from app.common.filters.errors import bad_request
from app.core.insurance import attach, branch_scope, find, fixed2, iso, journal, load, plain
from app.common.pipes.pagination import Config, paginate

# Selected only on request by the link entity, so never part of a loaded one.
LINK_SECRETS = ("kycOtpHash", "kycOtpExpiresAt", "kycOtpAttempts")
INSTANTS = ("submittedAt", "decisionAt", "settledAt", "createdAt", "updatedAt")

LINK_RELATION = (
    "patientInsuranceLinkId", "patient_insurance_links",
    {"patient": ("patientId", "patients", None),
     "insurer": ("insurerId", "insurance_providers", None),
     "tpa": ("tpaId", "insurance_tpas", None)})
LINK_JOINS = (' LEFT JOIN patient_insurance_links l ON l.id = t."patientInsuranceLinkId"'
              ' AND l."deletedAt" IS NULL'
              ' LEFT JOIN patients p ON p.id = l."patientId" AND p."deletedAt" IS NULL'
              ' LEFT JOIN insurance_providers i ON i.id = l."insurerId" AND i."deletedAt" IS NULL')
LINK_SEARCH = {"patientInsuranceLink.patient.fullName": 'p."fullName"',
               "patientInsuranceLink.patient.patientNumber": 'p."patientNumber"',
               "patientInsuranceLink.insurer.name": "i.name"}


def config(sortable: tuple, searchable: tuple, filterable: tuple) -> Config:
    """A case list: its own columns, the linked patient's and insurer's for search."""
    own = {name: f't."{name}"' for name in (*sortable, *searchable, *filterable)
           if "." not in name}
    return Config(columns={**own, **LINK_SEARCH}, sortable=sortable, searchable=searchable,
                  default_sort=(("createdAt", "DESC"),),
                  filterable={name: ("$eq",) for name in filterable})


def append(remarks: str | None, line: str) -> str:
    return f"{remarks}\n\n{line}" if remarks else line


def is_vidal(link: dict | None, code_too: bool = True) -> bool:
    tpa = None if link is None else link.get("tpa")
    if tpa is None:
        return False
    return (code_too and tpa["code"] == "VIDAL") or "vidal" in tpa["name"].lower()


def link_value(entity: dict, *path: str):
    """`entity.patientInsuranceLink?.a?.b ?? null`."""
    value = entity.get("patientInsuranceLink")
    for name in path:
        if value is None:
            return None
        value = value.get(name)
    return value


def common_response(entity: dict) -> dict:
    """The link-derived fields every case response carries."""
    branch, admission = entity.get("branch"), entity.get("admission")
    return {
        "id": entity["id"], "branchId": entity["branchId"],
        "branchName": None if branch is None else branch["name"],
        "patientInsuranceLinkId": entity.get("patientInsuranceLinkId"),
        "patientName": link_value(entity, "patient", "fullName"),
        "patientNumber": link_value(entity, "patient", "patientNumber"),
        "insurerName": link_value(entity, "insurer", "name"),
        "tpaName": link_value(entity, "tpa", "name"),
        "memberId": link_value(entity, "memberId"),
        "admissionId": entity.get("admissionId"),
        "admissionNumber": None if admission is None else admission["admissionNumber"],
        "createdAt": entity["createdAt"], "updatedAt": entity["updatedAt"],
    }


# --- writes ----------------------------------------------------------------

def insert(conn: Connection, table: str, values: dict) -> str:
    names = ", ".join(f'"{name}"' for name in values)
    marks = ", ".join(f":{name}" for name in values)
    return str(conn.execute(
        text(f"INSERT INTO {table} ({names}) VALUES ({marks}) RETURNING id"), values).scalar_one())


def save(conn: Connection, user: User, table: str, row_id: str, values: dict) -> None:
    """Write what differs from the row; updatedAt moves only when something does."""
    row = load(conn, table, row_id, user.tenant_id)
    changed = {k: v for k, v in values.items() if row[k] != v}
    if changed:
        assignments = ", ".join(f'"{name}" = :{name}' for name in changed)
        conn.execute(
            text(f'UPDATE {table} SET {assignments}, "updatedAt" = now()'
                 ' WHERE id = :id AND "tenantId" = :tenant'),
            {**changed, "id": row_id, "tenant": user.tenant_id})


def next_number(conn: Connection, table: str, column: str, tenant_id: str, branch_id: str,
                prefix: str) -> str:
    """PREFIX-YYYYMMDD-0001, per branch and UTC day."""
    prefix = f"{prefix}-{datetime.now(UTC):%Y%m%d}"
    last = conn.execute(
        text(f'SELECT "{column}" FROM {table} WHERE "tenantId" = :tenant AND "branchId" = :branch'
             f' AND "{column}" LIKE :prefix AND "deletedAt" IS NULL'
             f' ORDER BY "{column}" DESC LIMIT 1'),
        {"tenant": tenant_id, "branch": branch_id, "prefix": f"{prefix}%"}).scalar()
    digits = re.match(r"\s*(\d+)", last.split("-")[-1]) if last else None
    return f"{prefix}-{(int(digits[1]) if digits else 0) + 1:04d}"


# --- checks ----------------------------------------------------------------

def row_in_branch(conn: Connection, table: str, row_id: str, tenant_id: str, branch_id: str,
                  message: str) -> dict:
    row = load(conn, table, row_id, tenant_id)
    if row is None or row["branchId"] != branch_id:
        raise bad_request(message)
    return row


def link_in_branch(conn: Connection, link_id: str, tenant_id: str, branch_id: str) -> dict:
    return row_in_branch(conn, "patient_insurance_links", link_id, tenant_id, branch_id,
                         "Selected patient insurance link does not belong to this branch.")


def admission_id(conn: Connection, value: str | None, tenant_id: str, branch_id: str,
                 patient_id: str) -> str | None:
    """resolveClaimAdmission: the stay must be this patient's, in this branch (BR-10.4)."""
    if not value:
        return None
    admission = load(conn, "ipd_admissions", value, tenant_id)
    if admission is None:
        raise bad_request("Admission not found for this tenant.")
    number = admission["admissionNumber"]
    if admission["patientId"] != patient_id:
        raise bad_request(f"Admission {number} belongs to a different patient than the policy"
                          " on this claim.")
    if admission["branchId"] != branch_id:
        raise bad_request(f"Admission {number} is in another branch, so it cannot be claimed"
                          " from this one.")
    return admission["id"]


def approved_amount(entity: dict, dto_: dict, ceiling: str, word: str) -> str | None:
    """The approved amount a decision stores; `ceiling` is what was asked for."""
    status, amount = dto_["status"], dto_.get("approvedAmount")
    if status == "REJECTED":
        return None
    if amount is None:
        if status in ("APPROVED", "PARTIALLY_APPROVED"):
            raise bad_request("Approved amount is required for an approval decision.")
        return entity["approvedAmount"]
    stored = fixed2(amount)
    approved, asked = float(stored), float(entity[ceiling])
    if status == "PARTIALLY_APPROVED" and (approved <= 0 or approved >= asked):
        raise bad_request("For a partial approval, the approved amount must be above zero and"
                          f" below the {word} amount.")
    if approved > asked:
        raise bad_request(f"Approved amount cannot exceed the {word} amount.")
    return stored


def _en_in(value: float) -> str:
    """Number.toLocaleString('en-IN') for an amount with at most two decimals."""
    whole, _, fraction = f"{value:.2f}".partition(".")
    head, tail = whole[:-3], whole[-3:]
    groups = []
    while head:
        groups.insert(0, head[-2:])
        head = head[:-2]
    fraction = fraction.rstrip("0")
    return ",".join([*groups, tail]) + (f".{fraction}" if fraction else "")


def hbp_package(conn: Connection, package_id: str | None, dto_: dict, tenant_id: str,
                branch_id: str) -> dict:
    """A chosen HBP package overrides the typed code and name and caps the amount."""
    if not package_id:
        return {"hbpPackageId": None,
                "packageCode": (dto_.get("packageCode") or "").strip() or None,
                "packageName": (dto_.get("packageName") or "").strip() or None}
    package = row_in_branch(conn, "insurance_hbp_packages", package_id, tenant_id, branch_id,
                            "HBP package not found for this branch.")
    if not package["isActive"]:
        raise bad_request("The selected HBP package is inactive.")
    rate = float(package["rate"])
    if dto_["requestedAmount"] > rate:
        raise bad_request(f"Requested amount exceeds the HBP package rate of ₹{_en_in(rate)}")
    return {"hbpPackageId": package["id"], "packageCode": package["packageCode"],
            "packageName": package["packageName"]}


# --- history ---------------------------------------------------------------

def history(conn: Connection, tenant_id: str, entity_type: str, entity_id: str) -> list[dict]:
    """toHistoryEntries: staff names inside the tenant only; platform admins stay unnamed."""
    entries = conn.execute(
        text('SELECT id, action::text AS action, "actorUserId", "actorNamespace"::text AS ns,'
             ' "oldData", "newData", "createdAt" FROM activity_logs WHERE "tenantId" = :tenant'
             ' AND "entityType" = :type AND "entityId" = :id ORDER BY "createdAt"'),
        {"tenant": tenant_id, "type": entity_type, "id": entity_id}).mappings().all()
    staff = list({str(e["actorUserId"]) for e in entries if e["ns"] != "admin"})
    users = {}
    if staff:
        for row in conn.execute(
                text('SELECT u.id, u.email, pr."firstName", pr."lastName" FROM users u'
                     ' LEFT JOIN user_profiles pr ON pr."userId" = u.id'
                     ' AND pr."deletedAt" IS NULL WHERE u.id = ANY(CAST(:ids AS uuid[]))'
                     ' AND u."tenantId" = :tenant AND u."deletedAt" IS NULL'),
                {"ids": staff, "tenant": tenant_id}).mappings():
            users[str(row["id"])] = row
    result = []
    for entry in entries:
        user = users.get(str(entry["actorUserId"]))
        name = "" if user is None else " ".join(
            filter(None, (user["firstName"], user["lastName"]))).strip()
        email = None if user is None else user["email"]
        fallback = "Platform admin" if entry["ns"] == "admin" else "Unknown user"
        result.append({
            "id": str(entry["id"]), "action": entry["action"],
            "actorName": name or email or fallback, "actorEmail": email,
            "oldData": entry["oldData"], "newData": entry["newData"],
            "createdAt": iso(plain(entry["createdAt"]))})
    return result


# --- one kind of case ------------------------------------------------------

@dataclass(frozen=True)
class Flow:
    table: str
    entity_type: str
    missing: str
    relations: dict
    response: Callable[[dict], dict]  # entity -> response, Dates still dates

    def _strip(self, entity: dict) -> dict:
        # A foreign key nobody validated must never pull in another tenant's record.
        for name in self.relations:
            related = entity.get(name)
            if related and related.get("tenantId", entity["tenantId"]) != entity["tenantId"]:
                entity[name] = None
        link = entity.get("patientInsuranceLink")
        if link is not None:
            for name in LINK_SECRETS:
                link.pop(name, None)
        return entity

    def find(self, conn: Connection, user: User, row_id: str) -> dict:
        return self._strip(
            find(conn, user, self.table, row_id, self.missing, self.relations))

    def out(self, response: dict) -> dict:
        return {**response, **{k: iso(response[k]) for k in INSTANTS if k in response}}

    def page(self, engine: Engine, user: User, request: Request, query: dict, pagination: Config,
             joins: str = LINK_JOINS):
        where = ['t."tenantId" = :tenant', 't."deletedAt" IS NULL']
        params = {"tenant": user.tenant_id}
        with engine.connect() as conn:
            branch_scope(conn, request, user, 't."branchId"', where, params)
            rows, meta, links = paginate(
                conn, query, pagination, select="t.id", source=f"{self.table} t{joins}",
                where=where, params=params)
            data = []
            for row in rows:
                entity = attach(conn, load(conn, self.table, row["id"]), self.relations)
                data.append(self.out(self.response(self._strip(entity))))
        return data, meta, links

    def get(self, engine: Engine, user: User, row_id: str) -> dict:
        with engine.connect() as conn:
            return self.out(self.response(self.find(conn, user, row_id)))

    def history(self, engine: Engine, user: User, row_id: str) -> list[dict]:
        with engine.connect() as conn:
            self.find(conn, user, row_id)
            return history(conn, user.tenant_id, self.entity_type, row_id)

    def create(self, conn: Connection, request: Request, user: User, values: dict) -> dict:
        row_id = insert(conn, self.table, values)
        hydrated = self.find(conn, user, row_id)
        journal(conn, request, user, "CREATE", self.entity_type, row_id, None, hydrated)
        return self.out(self.response(hydrated))

    def change(self, conn: Connection, request: Request, user: User, entity: dict,
               values: dict) -> dict:
        """Save `values` on a loaded entity and journal the step."""
        old = self.response(entity)
        values = dict(values)
        # TypeORM: a relation that was loaded wins over its changed foreign key.
        for relation, (column, _, _) in self.relations.items():
            if entity.get(relation) is not None:
                values.pop(column, None)
        save(conn, user, self.table, entity["id"], values)
        hydrated = self.find(conn, user, entity["id"])
        journal(conn, request, user, "UPDATE", self.entity_type, entity["id"], old, hydrated)
        return self.out(self.response(hydrated))

    def remove(self, conn: Connection, request: Request, user: User, entity: dict) -> dict:
        old = self.response(entity)
        conn.execute(
            text(f'UPDATE {self.table} SET "deletedAt" = now(), "updatedAt" = now()'
                 ' WHERE id = :id AND "tenantId" = :tenant'),
            {"id": entity["id"], "tenant": user.tenant_id})
        journal(conn, request, user, "DELETE", self.entity_type, entity["id"], old, None)
        return self.out(old)
