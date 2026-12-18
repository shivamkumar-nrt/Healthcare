"""All SQL for the prescription queue and dispensing. Receives an open connection."""

from app.core.pharmacy_common import fetch_all, fetch_one
from app.modules.pharmacy_pos_rx.entity.pharmacy_pos_rx_entity import ROW


def open_reorders(conn, tenant: str, branch_id) -> list:
    sql = ('SELECT r.* FROM prescription_reorder_requests r WHERE r."tenantId" = :t AND'
           ' r.status = \'Pending\' AND r."deletedAt" IS NULL')
    params = {"t": tenant}
    if branch_id:
        sql = sql.replace("FROM prescription_reorder_requests r", "FROM"
                          " prescription_reorder_requests r LEFT JOIN appointments ra ON"
                          ' ra.id = r."appointmentId" AND ra."deletedAt" IS NULL')
        sql += ' AND (ra."branchId" = :b OR r."appointmentId" IS NULL)'
        params["b"] = branch_id
    return fetch_all(conn, sql + ' ORDER BY r."requestedAt" DESC LIMIT 100', **params)


def user_branch(conn, user_id, tenant: str) -> dict | None:
    return fetch_one(conn, 'SELECT p."branchId" FROM user_profiles p JOIN users u ON u.id ='
                           ' p."userId" WHERE p."userId" = :u AND p."deletedAt" IS NULL'
                           ' AND u."tenantId" = :t', u=user_id, t=tenant)


def pending_rows(conn, source: dict, branch, start: str, day: str, search: str, column: str,
                 direction: str) -> list:
    where = ['p."tenantId" = :rx', 'p."deletedAt" IS NULL',
             'a."prescriptionStatus" = \'prescribed\'',
             'a."appointmentDate" BETWEEN CAST(:start AS date) AND CAST(:day AS date)']
    params = {"rx": source["tenantId"], "start": start, "day": day}
    if source["hostBranchIds"] is not None:
        where.append('a."branchId" = ANY(CAST(:hosts AS uuid[]))' if source["hostBranchIds"]
                     else "1 = 0")
        if source["hostBranchIds"]:
            params["hosts"] = source["hostBranchIds"]
    else:
        if branch:
            where.append('a."branchId" = :branch')
            params["branch"] = branch
        if source["closedBranchIds"]:
            where.append('a."branchId" <> ALL(CAST(:closed AS uuid[]))')
            params["closed"] = source["closedBranchIds"]
    if search:
        where.append("(LOWER(pt.\"fullName\") LIKE :search OR LOWER(COALESCE(pt.\"patientNumber\","
                     " '')) LIKE :search OR LOWER(COALESCE(up.\"firstName\", '') || ' ' ||"
                     " COALESCE(up.\"lastName\", '')) LIKE :search OR"
                     " LOWER(COALESCE(a.\"tokenNumber\", '')) LIKE :search)")
        params["search"] = f"%{search}%"
    return fetch_all(conn, f'{ROW} WHERE {" AND ".join(where)} ORDER BY {column} {direction},'
                           ' a."startTime" ASC, p."createdAt" DESC', **params)


def prescriptions_by_ids(conn, tenant: str, ids: list) -> list:
    return fetch_all(conn, f'{ROW} WHERE p."tenantId" = :t AND p."deletedAt" IS NULL AND'
                           ' p.id = ANY(CAST(:ids AS uuid[]))', t=tenant, ids=ids)


def dispense_prescription(conn, source_tenant: str, consultation_id: str) -> dict | None:
    return fetch_one(
        conn, 'SELECT p.*, a."patientId" AS "visitPatientId", a."branchId" AS "visitBranchId",'
              ' a."prescriptionStatus" AS "signed" FROM appointment_prescriptions p JOIN'
              ' appointments a ON a.id = p."appointmentId" AND a."deletedAt" IS NULL WHERE'
              ' p."tenantId" = :t AND p."appointmentId" = :c AND p."deletedAt" IS NULL LIMIT 1',
        t=source_tenant, c=consultation_id)
