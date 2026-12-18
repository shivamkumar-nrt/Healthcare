"""Clinic departments business logic. Port of departments.service.ts."""

import logging

from sqlalchemy.engine import Connection, Engine

from app.core import tabular
from app.common.filters.errors import ApiError, bad_request, not_found
from app.common.interceptors.response import iso_utc
from app.core.setup_guide_live import publish_for_tenant
from app.core.tabular import row_error_message
from app.modules.departments.repository import departments_repository as repo
from app.modules.departments.dto.departments_dto import IMPORT_LIMITS
from app.modules.departments.entity.departments_entity import FIELDS, OPTIONAL_TEXT, TYPES

logger = logging.getLogger("klinivate")


def _response(conn: Connection, tenant_id: str, row) -> dict:
    staff = repo.count_staff(conn, row["id"])
    doctor_role = repo.doctor_role_id(conn, tenant_id)
    doctors = repo.count_doctors(conn, tenant_id, row["id"], doctor_role) if doctor_role else 0
    return {
        **{key: row[key] for key in FIELDS},
        "id": str(row["id"]),
        "staffCount": staff,
        "doctorCount": doctors,
        "createdAt": iso_utc(row["createdAt"]),
        "updatedAt": iso_utc(row["updatedAt"]),
    }


def _find(conn: Connection, tenant_id: str, department_id: str):
    rows = repo.find_all(conn, tenant_id, " AND d.id = :id", id=department_id)
    if not rows:
        raise not_found("Department not found")
    return rows[0]


def _assert_unique(conn: Connection, tenant_id: str, column: str, value: str, label: str,
                   exclude=None) -> None:
    rows = repo.find_all(conn, tenant_id, f" AND d.{column} = :value LIMIT 1", value=value)
    if rows and str(rows[0]["id"]) != str(exclude):
        raise bad_request(f"Department {label} already exists.")


def list_departments(engine: Engine, tenant_id: str, query: dict):
    with engine.connect() as conn:
        rows, meta, links = repo.paginate_all(conn, tenant_id, query)
        return [_response(conn, tenant_id, row) for row in rows], meta, links


def list_options(engine: Engine, tenant_id: str) -> list[dict]:
    with engine.connect() as conn:
        rows = repo.find_all(conn, tenant_id, ' AND d."isActive" = true ORDER BY d.name ASC')
    return [{"id": str(r["id"]), "name": r["name"], "code": r["code"], "isActive": r["isActive"]}
            for r in rows]


def get_summary(engine: Engine, tenant_id: str) -> dict:
    with engine.connect() as conn:
        items = [_response(conn, tenant_id, r)
                 for r in repo.find_all(conn, tenant_id, " ORDER BY d.name ASC")]
    return {
        "totalDepartments": len(items),
        "activeDepartments": sum(bool(i["isActive"]) for i in items),
        "clinicalDepartments": sum(i["type"] == "Clinical" for i in items),
        "totalStaff": sum(i["staffCount"] for i in items),
        "totalDoctors": sum(i["doctorCount"] for i in items),
    }


def get_department(engine: Engine, tenant_id: str, department_id: str) -> dict:
    with engine.connect() as conn:
        return _response(conn, tenant_id, _find(conn, tenant_id, department_id))


def create_department(engine: Engine, tenant_id: str, dto: dict) -> dict:
    code = (dto.get("code") or "").strip().upper()
    active = dto.get("isActive")
    with engine.begin() as conn:
        _assert_unique(conn, tenant_id, "name", dto["name"].strip(), "name")
        if code:
            _assert_unique(conn, tenant_id, "code", code, "code")
        values = {key: (dto.get(key) or "").strip() or None for key in OPTIONAL_TEXT}
        values |= {"name": dto["name"].strip(), "code": code or None, "type": dto["type"],
                   "isActive": True if active is None else active, "tenant": tenant_id}
        department_id = repo.insert(conn, values)
    publish_for_tenant(tenant_id)
    return get_department(engine, tenant_id, str(department_id))


def update_department(engine: Engine, tenant_id: str, department_id: str, dto: dict) -> dict:
    with engine.begin() as conn:
        row = _find(conn, tenant_id, department_id)
        values = {key: row[key] for key in FIELDS}
        if "name" in dto and dto["name"].strip().lower() != row["name"].strip().lower():
            _assert_unique(conn, tenant_id, "name", dto["name"].strip(), "name", row["id"])
            values["name"] = dto["name"].strip()
        if "code" in dto:
            code = dto["code"].strip().upper()
            if (row["code"] or "") != code and code:
                _assert_unique(conn, tenant_id, "code", code, "code", row["id"])
            values["code"] = code or None
        for key in OPTIONAL_TEXT:
            if key in dto:
                values[key] = dto[key].strip() or None
        for key in ("type", "isActive"):
            if key in dto:
                values[key] = dto[key]
        if values != {key: row[key] for key in FIELDS}:
            repo.update(conn, {**values, "id": department_id, "tenant": tenant_id})
    publish_for_tenant(tenant_id)
    return get_department(engine, tenant_id, department_id)


def delete_department(engine: Engine, tenant_id: str, department_id: str) -> dict:
    with engine.begin() as conn:
        result = _response(conn, tenant_id, _find(conn, tenant_id, department_id))
        if result["staffCount"] > 0:
            raise bad_request(
                f'Cannot delete "{result["name"]}" because staff are still assigned to it.'
            )
        repo.delete(conn, tenant_id, department_id)
    publish_for_tenant(tenant_id)
    return result


def import_template(file_format: str | None) -> dict:
    return tabular.build_template(file_format, "department-import-template", "Departments", {
        "name": "Cardiology", "code": "CARD", "type": "Clinical",
        "headDoctorName": "Dr. Sharma", "floor": "2nd Floor", "extension": "210",
        "description": "Cardiology department", "isActive": True,
    })


def _import_dto(row: dict) -> dict:
    """A blank optional cell is left out, so an update keeps what is stored."""
    cell = lambda key: tabular.text_of(row.get(tabular.header_key(key), ""))
    dto = {"name": cell("name"), "type": cell("type")}
    for key in ("code", *OPTIONAL_TEXT):
        if cell(key).strip():
            dto[key] = cell(key).strip()
    active = cell("isActive").strip().lower()
    if active:
        dto["isActive"] = active in ("true", "1", "yes", "y", "active")
    return dto


def _import_fault(dto: dict) -> str | None:
    """The first class-validator message, unreworded, as the import screen shows it."""
    limits = IMPORT_LIMITS
    if len(dto["name"]) < 2:
        return "name must be longer than or equal to 2 characters"
    for key in ("name", "code", "type", "headDoctorName", "floor", "extension", "description"):
        if key == "type":
            if dto["type"] not in TYPES:
                return f"type must be one of the following values: {', '.join(TYPES)}"
        elif len(dto.get(key, "")) > limits[key]:
            return f"{key} must be shorter than or equal to {limits[key]} characters"
    return None


def import_departments(engine: Engine, tenant_id: str, filename: str, data: bytes) -> dict:
    result = {"createdCount": 0, "updatedCount": 0, "successCount": 0, "failureCount": 0,
              "rowErrors": []}
    for index, row in enumerate(tabular.parse_rows(filename, data, ("name", "type"))):
        try:
            dto = _import_dto(row)
            fault = _import_fault(dto)
            if fault:
                raise bad_request(fault)
            code = dto.get("code", "").upper()
            match, value = (
                (" AND d.code = :value", code) if code
                else (" AND LOWER(d.name) = :value", dto["name"].strip().lower())
            )
            with engine.connect() as conn:
                existing = repo.find_all(conn, tenant_id, match + " LIMIT 1", value=value)
            if existing:
                update_department(engine, tenant_id, str(existing[0]["id"]), dto)
                result["updatedCount"] += 1
            else:
                create_department(engine, tenant_id, dto)
                result["createdCount"] += 1
            result["successCount"] += 1
        except Exception as error:  # one bad row must not stop the file
            if not isinstance(error, ApiError):
                logger.error("Department import row failed", exc_info=error)
            result["failureCount"] += 1
            result["rowErrors"].append({
                "row": index + 2,
                "message": row_error_message(error),
            })
    return result
