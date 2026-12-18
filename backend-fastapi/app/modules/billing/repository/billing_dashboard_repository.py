"""All SQL for the billing dashboard's cards and charts."""

from sqlalchemy import text

from app.modules.billing.entity.billing_entity import PAID, PARTIAL, PENDING, overdue_sql


def dashboard_rows(conn, scoped: str, params: dict) -> dict:
    """Every query behind getDashboard, answered for the clinic's scope."""

    def query(select: str, tail: str = "", join: str = "", table: str = "patient_invoices i"):
        return conn.execute(text(
            f"SELECT {select} FROM {table} {join} WHERE {scoped} {tail}"), params).mappings()

    overdue = overdue_sql("i")
    kept = "CASE WHEN i.status = 'refunded' THEN 0 ELSE i.total END"

    def counted(condition: str) -> str:
        return f"COALESCE(SUM(CASE WHEN {condition} THEN 1 ELSE 0 END), 0)"

    totals = query(
        f"COALESCE(SUM({kept}), 0) AS revenue,"
        ' COALESCE(SUM(CASE WHEN i.status = \'refunded\' THEN 0 ELSE i."amountPaid" END), 0)'
        ' AS collected, COALESCE(SUM(CASE WHEN i."amountDue" > 0 THEN i."amountDue" ELSE 0'
        " END), 0) AS outstanding, COUNT(i.id) AS invoices,"
        f" {counted(PAID)} AS paid,"
        f" {counted(f'{PENDING} AND NOT {overdue}')} AS pending,"
        f" {counted(f'{PARTIAL} AND NOT {overdue}')} AS partial,"
        f" {counted(overdue)} AS overdue,"
        f' COALESCE(SUM(CASE WHEN {overdue} THEN i."amountDue" ELSE 0 END), 0) AS late').one()

    def between(low: str, high: str) -> str:
        return (f"COALESCE(SUM(CASE WHEN i.status = 'refunded' THEN 0 WHEN"
                f' i."invoiceDate" >= :{low} AND i."invoiceDate" < :{high} THEN i.total'
                " ELSE 0 END), 0)")

    months = query(f"{between('month', 'following')} AS current,"
                   f" {between('previous', 'month')} AS before").one()
    day = "TO_CHAR(DATE(i.\"invoiceDate\"), 'YYYY-MM-DD')"
    revenue = [dict(r) for r in query(
        f"{day} AS day, COALESCE(SUM({kept}), 0) AS amount",
        'AND i."invoiceDate" >= :first AND i."invoiceDate" < :end'
        ' GROUP BY DATE(i."invoiceDate")')]

    payments = {"table": "patient_payments p",
                "join": 'JOIN patient_invoices i ON i.id = p."invoiceId"'}
    live = ('AND p."tenantId" = :tenant AND p."deletedAt" IS NULL AND p.status = \'success\'')
    collections = [dict(r) for r in query(
        "TO_CHAR(DATE(p.\"paidAt\"), 'YYYY-MM-DD') AS day,"
        " COALESCE(SUM(p.amount), 0) AS amount",
        f'{live} AND p."paidAt" >= :first AND p."paidAt" < :end GROUP BY DATE(p."paidAt")',
        **payments)]
    modes = [dict(r) for r in query(
        "p.method AS name, COALESCE(SUM(p.amount), 0) AS amount",
        f"{live} GROUP BY p.method ORDER BY amount DESC", **payments)]
    departments = [dict(r) for r in query(
        f"COALESCE(d.name, 'General') AS dept, COALESCE(SUM({kept}), 0) AS revenue",
        "GROUP BY COALESCE(d.name, 'General') ORDER BY revenue DESC LIMIT 6",
        'LEFT JOIN appointments a ON a.id = i."appointmentId" AND a."deletedAt" IS NULL'
        ' LEFT JOIN departments d ON d.id = a."departmentId" AND d."deletedAt" IS NULL')]
    recent = [dict(r) for r in query(
        'i.*, p."fullName" AS patient,'
        ' COALESCE(i."paidAt", i."updatedAt", i."createdAt") AS activity',
        "ORDER BY activity DESC LIMIT 6",
        'LEFT JOIN patients p ON p.id = i."patientId" AND p."deletedAt" IS NULL')]
    return {"totals": totals, "months": months, "revenue": revenue, "collections": collections,
            "modes": modes, "departments": departments, "recent": recent}
