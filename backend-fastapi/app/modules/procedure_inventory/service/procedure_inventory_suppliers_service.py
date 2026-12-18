"""Suppliers."""

from sqlalchemy.engine import Engine

from app.core import dto, tabular
from app.common.filters.errors import ApiError, bad_request, not_found
from app.common.interceptors.response import iso_utc
from app.modules.procedure_inventory.dto import procedure_inventory_dto as dtos
from app.modules.procedure_inventory.repository import procedure_inventory_common_repository as common_repo
from app.modules.procedure_inventory.repository import procedure_inventory_suppliers_repository as repo
from app.modules.procedure_inventory.service import procedure_inventory_common_service as common
from app.modules.procedure_inventory.entity.procedure_inventory_suppliers_entity import ENTITY, TABLE


def response(row) -> dict:
    return {
        "id": row["id"], "code": row["code"], "name": row["name"],
        "contactPerson": row["contactPerson"], "phone": row["phone"], "email": row["email"],
        "address": row["address"], "gstin": row["gstin"], "licenseNumber": row["licenseNumber"],
        "status": row["status"], "rating": common.number(row["rating"]),
        "totalOrders": row["totalOrders"], "lastOrderDate": row["lastOrderDate"],
        "paymentTerms": row["paymentTerms"], "isActive": row["isActive"],
        "createdAt": iso_utc(row["createdAt"]), "updatedAt": iso_utc(row["updatedAt"]),
    }


def find(conn, tenant_id: str, supplier_id: str):
    row = repo.find(conn, tenant_id, supplier_id)
    if not row:
        raise not_found("Supplier not found")
    return row


def assert_scope(conn, tenant_id: str, supplier_id) -> None:
    if supplier_id:
        find(conn, tenant_id, supplier_id)


def list_suppliers(engine: Engine, tenant_id: str, query: dict):
    with engine.connect() as conn:
        rows, meta, links = repo.paginate_all(conn, query, tenant_id)
    return [response(r) for r in rows], meta, links


def options(engine: Engine, tenant_id: str, search: str | None) -> list:
    search = (search or "").strip().lower()
    with engine.connect() as conn:
        rows = repo.options(conn, tenant_id, search)
    return [{"id": r[0], "name": r[1]} for r in rows]


def get(engine: Engine, tenant_id: str, supplier_id: str) -> dict:
    with engine.connect() as conn:
        return response(find(conn, tenant_id, supplier_id))


def _assert_email_free(conn, tenant_id, email, exclude=None):
    """One supplier per email within a clinic."""
    if not email:
        return
    if repo.email_taken(conn, tenant_id, email, exclude):
        raise ApiError(409, "Another supplier already uses this email address.")


def _status(body: dict, current: str | None = None) -> dict:
    status = body.get("status")
    if status is None:
        active = body.get("isActive")
        status = (current or "Active") if active is None else ("Active" if active else "Inactive")
    return {"status": status, "isActive": status == "Active"}


def _fields(body: dict) -> dict:
    for key in ("phone", "email"):
        # NestJS skips these checks for a non-string and then fails on `.trim()`.
        if body.get(key) is not None and not isinstance(body[key], str):
            raise ApiError(500, "Internal server error")
    return {
        "name": body["name"].strip(), "contactPerson": common.trimmed(body, "contactPerson"),
        "phone": common.trimmed(body, "phone"), "email": common.trimmed(body, "email"),
        "address": common.trimmed(body, "address"), "gstin": common.trimmed(body, "gstin"),
        "licenseNumber": common.trimmed(body, "licenseNumber"),
        "paymentTerms": common.trimmed(body, "paymentTerms"),
    }


def check_body(body) -> dict:
    """class-validator checks phone and email only when they hold text."""
    body = body if isinstance(body, dict) else {}
    filled = {k: v for k, v in body.items()
              if k not in ("phone", "email") or (isinstance(v, str) and v.strip())}
    dto.check(filled, dtos.SUPPLIER)
    return body


def create(engine: Engine, request, user, body: dict) -> dict:
    values = _fields(body)
    with engine.begin() as conn:
        _assert_email_free(conn, user.tenant_id, values["email"])
        code = (body.get("code") or "").strip().upper()
        new_id = common_repo.insert(conn, TABLE, {
            "tenantId": user.tenant_id,
            "code": code or common_repo.next_code(conn, user.tenant_id, "PSUP"),
            **values, **_status(body), "rating": body.get("rating")})
        result = response(find(conn, user.tenant_id, new_id))
        # NestJS answers with the number as sent, before the column rounds it.
        result["rating"] = body.get("rating")
        common.log(conn, request, user, "CREATE", ENTITY, new_id, None, result)
    return result


def update(engine: Engine, request, user, supplier_id: str, body: dict) -> dict:
    with engine.begin() as conn:
        row = find(conn, user.tenant_id, supplier_id)
        values = _fields(body)
        _assert_email_free(conn, user.tenant_id, values["email"], row["id"])
        rating = body.get("rating")
        values.update(_status(body, row["status"]))
        values["code"] = (body.get("code") or "").strip().upper() or row["code"]
        if rating is not None:
            values["rating"] = rating
        common_repo.save(conn, TABLE, row, values)
        result = response(find(conn, user.tenant_id, supplier_id))
        if rating is not None:
            result["rating"] = rating
        common.log(conn, request, user, "UPDATE", ENTITY, row["id"], response(row), result)
    return result


def delete(engine: Engine, request, user, supplier_id: str) -> dict:
    with engine.begin() as conn:
        row = find(conn, user.tenant_id, supplier_id)
        old = response(row)
        common_repo.save(conn, TABLE, row, {"isActive": False, "status": "Inactive"})
        common_repo.soft_delete(conn, TABLE, row["id"])
        common.log(conn, request, user, "DELETE", ENTITY, row["id"], old, None)
    return old


def add_order(conn, supplier_id: str) -> None:
    repo.add_order(conn, supplier_id, common.today_utc())


def export(engine: Engine, tenant_id: str, query: dict) -> dict:
    rows, _, _ = list_suppliers(engine, tenant_id, query)
    keys = ("code", "name", "contactPerson", "phone", "email", "gstin", "licenseNumber",
            "status", "paymentTerms")
    header = ["Code", "Name", "Contact Person", "Phone", "Email", "GSTIN", "License Number",
              "Status", "Payment Terms"]
    return common.csv_export("procedure-suppliers", header,
                             [[r[k] or "" for k in keys] for r in rows])


def import_template(file_format: str | None) -> dict:
    return tabular.build_template(
        file_format, "procedure-supplier-import-template", "Suppliers", {
            "name": "Acme Surgical Supplies", "code": "PSUP-001", "contactPerson": "Rahul Mehta",
            "phone": "+919876543210", "email": "supplier@example.com",
            "address": "Industrial Area", "gstin": "29ABCDE1234F1Z5",
            "licenseNumber": "LIC-1001", "status": "Active", "rating": 4.5,
            "paymentTerms": "Net 30", "isActive": True,
        })


def import_rows(engine: Engine, request, user, filename: str, data: bytes) -> dict:
    def one(row):
        body = {"name": common.cell(row, "name")}
        for key in ("code", "contactPerson", "phone", "email", "address", "gstin",
                    "licenseNumber", "status"):
            body[key] = common.optional_string(row, key)
        body["rating"] = common.optional_number(row, "rating")
        body["paymentTerms"] = common.optional_string(row, "paymentTerms")
        body["isActive"] = common.optional_boolean(row, "isActive")
        faults = dto.faults(body, dtos.SUPPLIER)
        if faults:
            raise bad_request(faults[0])
        code = (body["code"] or "").strip()
        with engine.connect() as conn:
            existing = common_repo.find_existing_id(
                conn, TABLE, user.tenant_id, bool(code), (code or body["name"].strip()).lower())
        if existing:
            update(engine, request, user, existing, body)
            return "updatedCount"
        create(engine, request, user, body)
        return "createdCount"

    return common.run_import(filename, data, ("name",), one)
