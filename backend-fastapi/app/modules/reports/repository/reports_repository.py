"""All SQL for reports: the rows one report range loads, shaped like the TypeORM relations
NestJS reads, the filter checks and the catalog lookups."""

from datetime import UTC, datetime

from sqlalchemy import text

from app.core.iso_dates import local_naive


def _join(table: str, alias: str, key: str) -> str:
    """A relation join: TypeORM leaves a soft-deleted related row out."""
    return f' LEFT JOIN {table} {alias} ON {alias}.id = {key} AND {alias}."deletedAt" IS NULL'


def _person(alias: str, key: str, prefix: str) -> tuple[str, str]:
    profile = f"{alias}p"
    columns = (f', {alias}.email AS "{prefix}Email", {profile}."firstName" AS "{prefix}First",'
               f' {profile}."lastName" AS "{prefix}Last"')
    joins = (_join("users", alias, key)
             + f' LEFT JOIN user_profiles {profile} ON {profile}."userId" = {alias}.id'
               f' AND {profile}."deletedAt" IS NULL')
    return columns, joins


_PATIENT = (', p."fullName" AS "patientName", p."patientNumber" AS "patientNumber"')


def _queries() -> dict[str, str]:
    doctor, doctor_join = _person("u", 'a."doctorId"', "doctor")
    invoices = (
        'SELECT i.id, i."invoiceNumber", i."invoiceDate", i."patientId", i."appointmentId",'
        ' i.status, i."paymentMethod", i.total, i."amountPaid", i."amountDue",'
        ' a."departmentId" AS "departmentId", a."doctorId" AS "doctorId",'
        f' d.name AS "departmentName"{_PATIENT}{doctor} FROM patient_invoices i'
        + _join("patients", "p", 'i."patientId"') + _join("appointments", "a", 'i."appointmentId"')
        + _join("departments", "d", 'a."departmentId"') + doctor_join
        + ' WHERE i."tenantId" = :tenant AND i."deletedAt" IS NULL'
          ' AND i."invoiceDate" >= :from_at AND i."invoiceDate" < :to_at')

    def between(alias: str, column: str) -> str:
        return (f' WHERE {alias}."tenantId" = :tenant AND {alias}."{column}" >= :from_wall'
                f' AND {alias}."{column}" < :to_wall')

    def dated(alias: str, column: str) -> str:
        return (f' WHERE {alias}."tenantId" = :tenant AND {alias}."{column}" >='
                f' CAST(:from_day AS date) AND {alias}."{column}" < CAST(:to_day AS date)')

    doctor, doctor_join = _person("u", 'a."doctorId"', "doctor")
    appointments = (
        'SELECT a.id, a."appointmentDate", a."startTime", a."endTime", a."tokenNumber",'
        ' a."visitType", a.status, a."patientId", a."doctorId", a."departmentId",'
        f' a."branchId", d.name AS "departmentName", b.name AS "branchName"{_PATIENT}{doctor}'
        ' FROM appointments a' + _join("patients", "p", 'a."patientId"')
        + _join("departments", "d", 'a."departmentId"') + _join("branches", "b", 'a."branchId"')
        + doctor_join + dated("a", "appointmentDate") + ' AND a."deletedAt" IS NULL')

    doctor, doctor_join = _person("u", 'o."doctorId"', "doctor")
    lab_orders = (
        'SELECT o.id, o."orderDate", o."patientId", o."doctorId", o.priority, o.status,'
        f' o."paymentStatus", o."totalAmount"{_PATIENT}{doctor} FROM lab_orders o'
        + _join("patients", "p", 'o."patientId"') + doctor_join + dated("o", "orderDate"))

    doctor, doctor_join = _person("u", 's."doctorId"', "doctor")
    procedures = (
        'SELECT s.id, s."scheduledDate", s."scheduledTime", s."patientId", s."doctorId",'
        ' s."branchId", s."procedureId", s."roomId", s."roomLabel", s.status, s."totalCost",'
        ' s."actualDurationMinutes", c.name AS "procedureName", c.code AS "procedureCode",'
        ' k."sourceSnapshot" AS "snapshot", r.name AS "roomName", b.name AS "branchName"'
        f'{_PATIENT}{doctor} FROM procedure_scheduled_cases s'
        + _join("patients", "p", 's."patientId"') + _join("branches", "b", 's."branchId"')
        + _join("procedure_catalog", "c", 's."procedureId"')
        + _join("procedure_bookings", "k", 's."procedureBookingId"')
        + _join("procedure_rooms", "r", 's."roomId"') + doctor_join
        + dated("s", "scheduledDate") + ' AND s."deletedAt" IS NULL')

    agent, agent_join = _person("u", 'l."agentUserId"', "agent")
    assignee, assignee_join = _person("u", 't."assignedToUserId"', "assignee")
    return {
        "invoices": invoices,
        "refunds": 'SELECT r.amount FROM patient_refunds r' + between("r", "createdAt")
                   + ' AND r."deletedAt" IS NULL',
        "patientLinks": (
            'SELECT l."patientId", l.status, l."createdAt", p.gender, p."dateOfBirth",'
            f' p."totalVisits", p."lastVisit", p."insuranceProvider"{_PATIENT}'
            ' FROM patient_tenant_links l' + _join("patients", "p", 'l."patientId"')
            + between("l", "createdAt") + ' AND l."deletedAt" IS NULL'),
        "appointments": appointments,
        "labOrders": lab_orders,
        "labItems": (
            'SELECT i."orderId", i."testName", t.category FROM lab_order_items i'
            ' JOIN lab_orders o ON o.id = i."orderId" AND o."tenantId" = :tenant'
            ' LEFT JOIN lab_tests t ON t.id = i."testId"'
            ' WHERE o."orderDate" >= CAST(:from_day AS date)'
            ' AND o."orderDate" < CAST(:to_day AS date)'),
        "pharmacySales": (
            'SELECT s.code, s."customerName", s."createdAt", s."patientId", s."branchId", s.kind,'
            ' s."paymentMethod", s."paymentStatus", s."totalAmount", s."dueAmount",'
            f' s."itemCount", b.name AS "branchName"{_PATIENT} FROM pharmacy_pos_sales s'
            + _join("patients", "p", 's."patientId"') + _join("branches", "b", 's."branchId"')
            + between("s", "createdAt") + ' AND s."deletedAt" IS NULL'),
        "procedureCases": procedures,
        "callLogs": (
            'SELECT l."callNumber", l.direction, l.status, l."contactName", l."patientId",'
            f' l."agentName", l."startedAt", l."durationSeconds", l.outcome{agent}'
            ' FROM call_center_call_logs l' + agent_join + between("l", "startedAt")
            + ' AND l."deletedAt" IS NULL'),
        "supportTickets": (
            'SELECT t."ticketNumber", t.subject, t."requesterName", t.status, t.category,'
            f' t."createdAt"{assignee} FROM support_tickets t' + assignee_join
            + between("t", "createdAt") + ' AND t."deletedAt" IS NULL'),
        "activityLogs": (
            'SELECT g.action, g."entityType", g."entityId", g."actorUserId", g.ip, g."createdAt"'
            ' FROM activity_logs g' + between("g", "createdAt")),
    }


QUERIES = _queries()
# Columns the database fills in as UTC wall-clock; the others read as they are.
_UTC_WALL = {"patientLinks": "createdAt", "pharmacySales": "createdAt",
             "supportTickets": "createdAt", "activityLogs": "createdAt"}
_IDS = ("id", "patientId", "appointmentId", "departmentId", "doctorId", "branchId",
        "procedureId", "roomId", "actorUserId", "orderId")


def _row(name: str, found) -> dict:
    row = dict(found)
    for key in _IDS:
        if row.get(key) is not None:
            row[key] = str(row[key])
    column = _UTC_WALL.get(name)
    if column:
        row[column] = row[column].replace(tzinfo=UTC)
    elif name == "callLogs":
        row["startedAt"] = row["startedAt"].astimezone()  # written as local wall-clock
    return row


def load(engine, tenant_id: str, start: datetime, end: datetime) -> dict:
    """NestJS bounds every UTC wall-clock column by the server's local wall-clock of the range,
    because its column transformer does not reach inside an And() condition."""
    params = {"tenant": tenant_id, "from_at": start, "to_at": end,
              "from_wall": local_naive(start), "to_wall": local_naive(end),
              "from_day": start.date().isoformat(), "to_day": end.date().isoformat()}
    with engine.connect() as conn:
        return {name: [_row(name, found) for found in conn.execute(text(sql), params).mappings()]
                for name, sql in QUERIES.items()}


FILTER_CHECKS = (
    ("branchId", 'SELECT count(*) FROM branches WHERE id = :id AND "tenantId" = :t'
                 ' AND "deletedAt" IS NULL'),
    ("departmentId", 'SELECT count(*) FROM departments WHERE id = :id AND "tenantId" = :t'
                     ' AND "deletedAt" IS NULL'),
    ("doctorId", 'SELECT count(*) FROM users WHERE id = :id AND "tenantId" = :t'
                 ' AND "deletedAt" IS NULL'),
    ("patientId", 'SELECT count(*) FROM patient_tenant_links WHERE "patientId" = :id'
                  ' AND "tenantId" = :t AND "deletedAt" IS NULL'),
)
FILTER_KEYS = tuple(key for key, _ in FILTER_CHECKS)
_CHECK_SQL = dict(FILTER_CHECKS)


def filter_exists(conn, key: str, value, tenant_id: str):
    return conn.execute(text(_CHECK_SQL[key]), {"id": value, "t": tenant_id}).scalar_one()


def named_rows(conn, table: str, tenant_id: str) -> list:
    return conn.execute(text(
        f'SELECT id, name FROM {table} WHERE "tenantId" = :t AND "deletedAt" IS NULL'
        ' ORDER BY name'), {"t": tenant_id}).mappings().all()


def catalog_doctors(conn, tenant_id: str) -> list:
    return conn.execute(text(
        'SELECT u.id, u.email AS "email", p."firstName" AS "First",'
        ' p."lastName" AS "Last" FROM users u LEFT JOIN user_profiles p'
        ' ON p."userId" = u.id AND p."deletedAt" IS NULL'
        ' WHERE u."tenantId" = :t AND u."deletedAt" IS NULL ORDER BY u.email'),
        {"t": tenant_id}).mappings().all()


def catalog_patients(conn, tenant_id: str) -> list:
    return conn.execute(text(
        'SELECT l."patientId", p."fullName", p."patientNumber"'
        ' FROM patient_tenant_links l LEFT JOIN patients p'
        ' ON p.id = l."patientId" AND p."deletedAt" IS NULL'
        ' WHERE l."tenantId" = :t AND l."deletedAt" IS NULL'),
        {"t": tenant_id}).mappings().all()
