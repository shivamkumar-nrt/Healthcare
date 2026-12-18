"""Equipment and its maintenance logs."""

from sqlalchemy.engine import Engine

from app.core import dto, tabular
from app.common.filters.errors import bad_request, not_found
from app.common.interceptors.response import iso_utc
from app.modules.procedure_inventory.dto import procedure_inventory_dto as dtos
from app.modules.procedure_inventory.repository import procedure_inventory_common_repository as common_repo
from app.modules.procedure_inventory.repository import procedure_inventory_equipment_repository as repo
from app.modules.procedure_inventory.service import procedure_inventory_common_service as common
from app.modules.procedure_inventory.service import procedure_inventory_suppliers_service as suppliers
from app.modules.procedure_inventory.entity.procedure_inventory_equipment_entity import (  # noqa: F401
    ENTITY, LOG_TABLE, RELATIONS, TABLE)


def response(row) -> dict:
    return {
        "id": row["id"], "code": row["code"], "name": row["name"], "category": row["category"],
        "departmentId": row["departmentId"], "departmentName": row["departmentName"],
        "branchId": row["branchId"], "branchName": row["branchName"],
        "locationLabel": row["locationLabel"], "manufacturer": row["manufacturer"],
        "modelNumber": row["modelNumber"], "serialNumber": row["serialNumber"],
        "supplierId": row["supplierId"], "supplierName": row["supplierName"],
        "purchaseDate": row["purchaseDate"], "warrantyExpiryDate": row["warrantyExpiryDate"],
        "status": row["status"], "maintenanceNotes": row["maintenanceNotes"],
        "isActive": row["isActive"], "createdAt": iso_utc(row["createdAt"]),
        "updatedAt": iso_utc(row["updatedAt"]),
    }


def find(conn, tenant_id: str, equipment_id: str):
    row = repo.find(conn, tenant_id, equipment_id)
    if not row:
        raise not_found("Equipment not found")
    return row


def list_equipment(engine: Engine, tenant_id: str, query: dict):
    with engine.connect() as conn:
        rows, meta, links = repo.paginate_all(conn, query, tenant_id)
    return [response(r) for r in rows], meta, links


def get(engine: Engine, tenant_id: str, equipment_id: str) -> dict:
    with engine.connect() as conn:
        return response(find(conn, tenant_id, equipment_id))


def summary(engine: Engine, tenant_id: str) -> dict:
    with engine.connect() as conn:
        statuses = repo.statuses(conn, tenant_id)
    return {"total": len(statuses), "available": statuses.count("Available"),
            "inUse": statuses.count("In Use"),
            "underMaintenance": statuses.count("Under Maintenance"),
            "retired": statuses.count("Retired")}


def lookup(engine: Engine, tenant_id: str, search: str | None, limit: int) -> list:
    search = (search or "").strip().lower()
    with engine.connect() as conn:
        rows = repo.lookup(conn, tenant_id, search, limit)
    return [{"equipmentId": r[0], "label": r[1]} for r in rows]


def _assert_scope(conn, tenant_id, body: dict):
    for key, table, label in (("branchId", "branches", "branch"),
                              ("departmentId", "departments", "department")):
        if body.get(key) and not repo.in_tenant(conn, table, body[key], tenant_id):
            raise bad_request(
                f"Selected {label} does not belong to the authenticated tenant.")
    suppliers.assert_scope(conn, tenant_id, body.get("supplierId"))


def _fields(body: dict) -> dict:
    return {
        "name": body["name"].strip(), "category": body["category"].strip(),
        "departmentId": body.get("departmentId"), "branchId": body.get("branchId"),
        "locationLabel": common.trimmed(body, "locationLabel"),
        "manufacturer": common.trimmed(body, "manufacturer"),
        "modelNumber": common.trimmed(body, "modelNumber"),
        "serialNumber": common.trimmed(body, "serialNumber"),
        "supplierId": body.get("supplierId"), "purchaseDate": body.get("purchaseDate"),
        "warrantyExpiryDate": body.get("warrantyExpiryDate"),
        "maintenanceNotes": common.trimmed(body, "maintenanceNotes"),
    }


def create(engine: Engine, request, user, body: dict) -> dict:
    with engine.begin() as conn:
        _assert_scope(conn, user.tenant_id, body)
        code = (body.get("code") or "").strip().upper()
        new_id = common_repo.insert(conn, TABLE, {
            "tenantId": user.tenant_id,
            "code": code or common_repo.next_code(conn, user.tenant_id, "PEQ"),
            **_fields(body), "status": common.coalesce(body, "status", "Available"),
            "isActive": common.coalesce(body, "isActive", True),
        })
        result = response(find(conn, user.tenant_id, new_id))
        common.log(conn, request, user, "CREATE", ENTITY, new_id, None, result)
    return result


def _save_and_log(conn, request, user, row, values: dict, action: str) -> dict:
    common_repo.save(conn, TABLE, row, values)
    result = response(find(conn, user.tenant_id, row["id"]))
    common.log(conn, request, user, action, ENTITY, row["id"], response(row), result)
    return result


def update(engine: Engine, request, user, equipment_id: str, body: dict) -> dict:
    with engine.begin() as conn:
        row = find(conn, user.tenant_id, equipment_id)
        _assert_scope(conn, user.tenant_id, body)
        values = {
            **_fields(body),
            "code": (body.get("code") or "").strip().upper() or row["code"],
            "status": common.coalesce(body, "status", row["status"]),
            "isActive": common.coalesce(body, "isActive", row["isActive"]),
        }
        # NestJS saves the loaded relation over the new id: a set link cannot be changed.
        for key, loaded in zip(RELATIONS, ("hasDepartment", "hasBranch", "hasSupplier")):
            if row[loaded]:
                del values[key]
        return _save_and_log(conn, request, user, row, values, "UPDATE")


def update_status(engine: Engine, request, user, equipment_id: str, status: str) -> dict:
    with engine.begin() as conn:
        row = find(conn, user.tenant_id, equipment_id)
        values = {"status": status}
        if status == "Retired":
            values["isActive"] = False
        return _save_and_log(conn, request, user, row, values, "STATUS_CHANGE")


def delete(engine: Engine, request, user, equipment_id: str) -> dict:
    with engine.begin() as conn:
        row = find(conn, user.tenant_id, equipment_id)
        old = response(row)
        common_repo.save(conn, TABLE, row, {"isActive": False, "status": "Retired"})
        common_repo.soft_delete(conn, TABLE, row["id"])
        common.log(conn, request, user, "DELETE", ENTITY, row["id"], old, None)
    return old


# ── Maintenance logs ─────────────────────────────────────────────────────────


def _log_response(row) -> dict:
    return {
        "id": row["id"], "serviceDate": row["serviceDate"], "vendorName": row["vendorName"],
        "engineerName": row["engineerName"], "notes": row["notes"],
        "nextDueDate": row["nextDueDate"], "statusBefore": row["statusBefore"],
        "statusAfter": row["statusAfter"], "createdAt": iso_utc(row["createdAt"]),
    }


def list_logs(engine: Engine, tenant_id: str, equipment_id: str) -> list:
    with engine.connect() as conn:
        find(conn, tenant_id, equipment_id)
        rows = repo.logs(conn, tenant_id, equipment_id)
    return [_log_response(r) for r in rows]


def add_log(engine: Engine, request, user, equipment_id: str, body: dict) -> dict:
    with engine.begin() as conn:
        row = find(conn, user.tenant_id, equipment_id)
        values = {
            "serviceDate": body["serviceDate"],
            "vendorName": common.trimmed(body, "vendorName"),
            "engineerName": common.trimmed(body, "engineerName"),
            "notes": common.trimmed(body, "notes"), "nextDueDate": body.get("nextDueDate"),
            "statusBefore": body["statusBefore"], "statusAfter": body["statusAfter"],
        }
        log_id = common_repo.insert(conn, LOG_TABLE, {
            "tenantId": user.tenant_id, "equipmentId": equipment_id, "createdBy": user.id,
            **values})
        common_repo.save(conn, TABLE, row, {
            "status": body["statusAfter"],
            "maintenanceNotes": values["notes"] or row["maintenanceNotes"]})
        created = repo.log_created_at(conn, log_id)
        # NestJS answers with the entity it built, so the dates are echoed as sent.
        result = _log_response({"id": log_id, **values, "createdAt": created})
        common.log(conn, request, user, "UPDATE", "procedure_equipment_maintenance", log_id,
                   None, result)
    return result


# ── Export and import ────────────────────────────────────────────────────────

def export(engine: Engine, tenant_id: str, query: dict) -> dict:
    rows, _, _ = list_equipment(engine, tenant_id, query)
    keys = ("code", "name", "category", "departmentName", "branchName", "locationLabel",
            "manufacturer", "modelNumber", "serialNumber", "status")
    header = ["Code", "Name", "Category", "Department", "Branch", "Location", "Manufacturer",
              "Model", "Serial", "Status"]
    return common.csv_export("procedure-equipment", header,
                             [[r[k] or "" for k in keys] for r in rows])


def import_template(file_format: str | None) -> dict:
    return tabular.build_template(
        file_format, "procedure-equipment-import-template", "Equipment", {
            "name": "Portable C-Arm", "category": "Imaging", "code": "PEQ-001",
            "departmentId": "", "branchId": "", "locationLabel": "OT-1",
            "manufacturer": "Acme Medical", "modelNumber": "CARM-200", "serialNumber": "SN-1001",
            "supplierId": "", "purchaseDate": "2026-01-01", "warrantyExpiryDate": "2027-01-01",
            "status": "Available", "maintenanceNotes": "Annual service required",
            "isActive": True,
        })


def _import_body(row: dict) -> dict:
    body = {"name": common.cell(row, "name"), "category": common.cell(row, "category")}
    for key in ("code", "departmentId", "branchId", "locationLabel", "manufacturer",
                "modelNumber", "serialNumber", "supplierId"):
        body[key] = common.optional_string(row, key)
    for key in ("purchaseDate", "warrantyExpiryDate"):
        body[key] = common.optional_date(row, key)
    body["status"] = common.optional_string(row, "status")
    body["maintenanceNotes"] = common.optional_string(row, "maintenanceNotes")
    body["isActive"] = common.optional_boolean(row, "isActive")
    return body


def import_rows(engine: Engine, request, user, filename: str, data: bytes) -> dict:
    def one(row):
        body = _import_body(row)
        faults = dto.faults(body, dtos.EQUIPMENT)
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

    return common.run_import(filename, data, ("name", "category"), one)
