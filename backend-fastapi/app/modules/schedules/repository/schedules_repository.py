"""All SQL for schedules and leave. Receives an open connection; owns no transactions."""

from sqlalchemy import bindparam, text
from sqlalchemy.engine import Connection

from app.common.pipes.pagination import paginate
from app.modules.schedules.entity.schedules_entity import LEAVE_SELECT, PAGINATION, SELECT, SOURCE


def sessions_of(conn: Connection, schedule_ids: list[str]) -> list:
    return conn.execute(
        text('SELECT * FROM schedule_sessions WHERE "scheduleId" IN :ids AND "deletedAt" IS NULL')
        .bindparams(bindparam("ids", expanding=True)), {"ids": schedule_ids},
    ).mappings().all()


def breaks_of(conn: Connection, session_ids: list[str]) -> list:
    return list(conn.execute(
        text('SELECT "sessionId", "startTime", "endTime" FROM schedule_session_breaks'
             ' WHERE "sessionId" IN :ids AND "deletedAt" IS NULL')
        .bindparams(bindparam("ids", expanding=True)), {"ids": session_ids},
    ).mappings())


def departed_user(conn: Connection, user_id):
    return conn.execute(
        text('SELECT u.email, p."firstName", p."lastName", p.specialization FROM users u'
             ' LEFT JOIN user_profiles p ON p."userId" = u.id WHERE u.id = :id'),
        {"id": str(user_id)},
    ).mappings().first()


def paginate_schedules(conn: Connection, query: dict, tenant_id: str, allowed: list,
                       include_archived: bool):
    where = ['s."tenantId" = :tenant', 's."deletedAt" IS NULL']
    params = {"tenant": tenant_id}
    if not allowed:
        where.append("1 = 0")
    else:
        keys = {f"allowed{i}": v for i, v in enumerate(allowed)}
        params |= keys
        where.append(f's."branchId" IN ({", ".join(":" + k for k in keys)})')
    if not include_archived:
        where.append('s."isArchived" = false')
    return paginate(conn, query, PAGINATION, select=SELECT, source=SOURCE,
                    where=where, params=params)


def find_schedule(conn: Connection, tenant_id: str, schedule_id: str):
    return conn.execute(
        text(f'SELECT {SELECT} FROM {SOURCE} WHERE s.id = :id AND s."tenantId" = :tenant'
             ' AND s."deletedAt" IS NULL'),
        {"id": schedule_id, "tenant": tenant_id},
    ).mappings().first()


def find_staff(conn: Connection, tenant_id: str, user_id: str, active_tenant_user: bool = False):
    extra = ' AND u."userType" = \'TENANT\' AND u."isActive" = true' if active_tenant_user else ""
    return conn.execute(
        text('SELECT u.id, r.name AS "roleName", p."departmentId", p.specialization,'
             ' p."licenseNo", p."consultationFee", p."branchId" FROM users u'
             ' LEFT JOIN roles r ON r.id = u."roleId" AND r."deletedAt" IS NULL'
             ' LEFT JOIN user_profiles p ON p."userId" = u.id AND p."deletedAt" IS NULL'
             ' WHERE u.id = :id AND u."tenantId" = :tenant AND u."deletedAt" IS NULL' + extra),
        {"id": user_id, "tenant": tenant_id},
    ).mappings().first()


def branch_assignment(conn: Connection, tenant_id: str, user_id: str, branch_id: str):
    return conn.execute(
        text('SELECT 1 FROM user_branch_assignments WHERE "tenantId" = :tenant AND "userId" = :user'
             ' AND "branchId" = :branch AND "deletedAt" IS NULL'),
        {"tenant": tenant_id, "user": user_id, "branch": branch_id},
    ).first()


def active_row(conn: Connection, table: str, tenant_id: str, row_id: str):
    return conn.execute(
        text(f'SELECT 1 FROM {table} WHERE id = :id AND "tenantId" = :tenant'
             ' AND "isActive" = true AND "deletedAt" IS NULL'),
        {"id": row_id, "tenant": tenant_id},
    ).first()


def active_schedule_id(conn: Connection, tenant_id: str, doctor_id: str, branch_id: str):
    return conn.execute(
        text('SELECT id FROM schedules WHERE "tenantId" = :tenant AND "doctorId" = :doctor'
             ' AND "branchId" = :branch AND "isArchived" = false AND "deletedAt" IS NULL LIMIT 1'),
        {"tenant": tenant_id, "doctor": doctor_id, "branch": branch_id},
    ).scalar()


def delete_sessions(conn: Connection, schedule_id: str) -> None:
    conn.execute(text('DELETE FROM schedule_sessions WHERE "scheduleId" = :id'),
                 {"id": schedule_id})


def insert_session(conn: Connection, schedule_id: str, session: dict) -> None:
    conn.execute(
        text('INSERT INTO schedule_sessions ("scheduleId", day, "startTime", "endTime", type,'
             ' "slotDuration", "maxPatientsPerSlot", status) VALUES (:id, :day, :startTime,'
             " :endTime, :type, :slotDuration, :maxPatientsPerSlot, :status)"),
        {**session, "slotDuration": int(session["slotDuration"]),
         "maxPatientsPerSlot": int(session["maxPatientsPerSlot"]), "id": schedule_id},
    )


def insert_schedule(conn: Connection, tenant_id: str, body: dict):
    return conn.execute(
        text('INSERT INTO schedules ("tenantId", "doctorId", "departmentId", "branchId",'
             ' "isArchived") VALUES (:tenant, :doctor, :department, :branch, false)'
             " RETURNING id"),
        {"tenant": tenant_id, "doctor": body["doctorId"],
         "department": body["departmentId"], "branch": body["branchId"]},
    ).scalar_one()


def archive_schedule(conn: Connection, tenant_id: str, schedule_id: str) -> None:
    conn.execute(
        text('UPDATE schedules SET "isArchived" = true, "updatedAt" = now() WHERE id = :id'
             ' AND "tenantId" = :tenant AND "isArchived" = false'),
        {"id": schedule_id, "tenant": tenant_id},
    )


# ── Leave ────────────────────────────────────────────────────────────────────

def list_leaves(conn: Connection, tenant_id: str, doctor_id: str | None, status: str | None):
    sql, params = LEAVE_SELECT, {"tenant": tenant_id}
    if doctor_id:
        sql, params["doctor"] = sql + ' AND l."doctorId" = :doctor', doctor_id
    if status:
        sql, params["status"] = sql + " AND l.status = :status", status
    return conn.execute(
        text(sql + ' ORDER BY l."startDate" DESC, l."createdAt" DESC'), params).mappings().all()


def find_leave(conn: Connection, tenant_id: str, leave_id: str):
    return conn.execute(text(LEAVE_SELECT + " AND l.id = :id"),
                        {"tenant": tenant_id, "id": leave_id}).mappings().first()


def insert_leave(conn: Connection, values: dict):
    return conn.execute(
        text('INSERT INTO schedule_leave_requests ("tenantId", "doctorId", "startDate",'
             ' "endDate", "leaveType", reason, status, "coveringDoctorId", "notifyPatients",'
             ' notes, "appliedOn") VALUES (:tenant, :doctor, :start, :end, :kind, :reason,'
             " 'Pending', :covering, :notify, :notes, :now) RETURNING id"),
        values,
    ).scalar_one()


def update_leave(conn: Connection, values: dict) -> None:
    conn.execute(
        text('UPDATE schedule_leave_requests SET "doctorId" = :doctor, "startDate" = :start,'
             ' "endDate" = :end, "leaveType" = :kind, reason = :reason,'
             ' "coveringDoctorId" = :covering, "notifyPatients" = :notify, notes = :notes,'
             ' status = :status, "reviewedById" = :reviewer, "reviewedOn" = :reviewed,'
             ' "updatedAt" = now() WHERE id = :id AND "tenantId" = :tenant'),
        values,
    )


def soft_delete_leave(conn: Connection, tenant_id: str, leave_id: str) -> None:
    conn.execute(
        text('UPDATE schedule_leave_requests SET "deletedAt" = now(), "updatedAt" = now()'
             ' WHERE id = :id AND "tenantId" = :tenant'),
        {"id": leave_id, "tenant": tenant_id},
    )


# ── Pickers ──────────────────────────────────────────────────────────────────

def list_doctors(conn: Connection, tenant_id: str, branch_ids: list | None) -> list:
    """`branch_ids` is None for a tenant-wide scope, else the branches the caller may see."""
    where, params = "", {"tenant": tenant_id}
    if branch_ids is not None:
        if not branch_ids:
            where = " AND 1 = 0"
        else:
            keys = {f"b{i}": v for i, v in enumerate(branch_ids)}
            params |= keys
            listed = ", ".join(":" + k for k in keys)
            where = (f' AND (p."branchId" IN ({listed}) OR EXISTS (SELECT 1 FROM'
                     ' user_branch_assignments a WHERE a."userId" = u.id AND'
                     f' a."deletedAt" IS NULL AND a."branchId" IN ({listed})))')
    return conn.execute(
        text(
            'SELECT u.id, u.email, p."firstName", p."lastName", p.specialization,'
            ' p."departmentId", p."branchId", d.name AS "departmentName",'
            ' b.name AS "branchName" FROM users u'
            ' LEFT JOIN roles r ON r.id = u."roleId" AND r."deletedAt" IS NULL'
            ' LEFT JOIN user_profiles p ON p."userId" = u.id AND p."deletedAt" IS NULL'
            ' LEFT JOIN departments d ON d.id = p."departmentId" AND d."deletedAt" IS NULL'
            ' LEFT JOIN branches b ON b.id = p."branchId" AND b."deletedAt" IS NULL'
            ' WHERE u."tenantId" = :tenant AND u."userType" = \'TENANT\' AND u."isActive" = true'
            ' AND u."deletedAt" IS NULL AND (LOWER(COALESCE(r.name, \'\')) LIKE \'%doctor%\''
            " OR LOWER(COALESCE(r.name, '')) LIKE '%dermatolog%'"
            " OR LOWER(COALESCE(r.name, '')) LIKE '%aesthetic consultant%')" + where +
            ' ORDER BY p."firstName" ASC, p."lastName" ASC'
        ),
        params,
    ).mappings().all()


def branch_schedules(conn: Connection, tenant_id: str, branch_id: str) -> list:
    return list(conn.execute(
        text('SELECT id, "doctorId" FROM schedules WHERE "tenantId" = :tenant'
             ' AND "branchId" = :branch AND "isArchived" = false AND "deletedAt" IS NULL'),
        {"tenant": tenant_id, "branch": branch_id},
    ).mappings())


def list_departments(conn: Connection, tenant_id: str) -> list:
    return conn.execute(
        text('SELECT id, name, code FROM departments WHERE "tenantId" = :tenant'
             ' AND "isActive" = true AND "deletedAt" IS NULL ORDER BY name ASC'),
        {"tenant": tenant_id},
    ).mappings().all()


def list_branches(conn: Connection, tenant_id: str, branch_ids) -> list:
    return conn.execute(
        text('SELECT id, name, code, "isPrimary" FROM branches WHERE "tenantId" = :tenant'
             ' AND id IN :ids AND "isActive" = true AND "deletedAt" IS NULL'
             ' ORDER BY "isPrimary" DESC, name ASC')
        .bindparams(bindparam("ids", expanding=True)),
        {"tenant": tenant_id, "ids": branch_ids},
    ).mappings().all()
