"""Admission clearance SQL: what blocks a discharge and what a discharge closes."""

from sqlalchemy.engine import Connection

from app.modules.ipd_beds.service import ipd_beds_common_service as common

_IN_ADMISSION = '"tenantId" = :t AND "admissionId" = :a'
_LIVE = _IN_ADMISSION + ' AND "deletedAt" IS NULL'


def discharge_facts(conn: Connection, tenant_id: str, admission_id: str, now) -> dict:
    """The raw counts and sums the clearance rules are evaluated on."""
    ids = {"t": tenant_id, "a": admission_id}

    def number(sql: str, **more) -> float:
        row = common.one(conn, sql, **ids, **more)
        return float(row["n"] or 0) if row else 0.0

    summary = common.one(conn, f"SELECT status FROM ipd_discharge_summaries WHERE {_LIVE} LIMIT 1",
                         **ids)
    billed = number(f'SELECT coalesce(sum("patientShare"), 0) AS n FROM ipd_bills WHERE {_LIVE}'
                    " AND status = 'Issued'")
    paid = ('SELECT coalesce(sum(p.amount), 0) AS n FROM ipd_payments p JOIN ipd_bills b'
            ' ON b.id = p."billId" WHERE p."tenantId" = :t AND p."admissionId" = :a'
            " AND b.status = 'Issued' AND p.payer = ")
    count = f"SELECT count(*) AS n FROM ipd_ot_cases WHERE {_IN_ADMISSION} AND status = "
    return {
        "summary": summary["status"] if summary else "None",
        "doses": int(number(
            f"SELECT count(*) AS n FROM ipd_medication_administrations WHERE {_LIVE}"
            " AND status = 'Pending' AND \"isPrn\" = false AND \"scheduledAt\" < :now",
            now=now)),
        "lab": int(number(
            'SELECT count(*) AS n FROM lab_orders WHERE "admissionId" = :a AND status NOT IN'
            " ('Completed','Report Ready','Report Sent','Delivered','Cancelled')")),
        "alerts": int(number(
            f"SELECT count(*) AS n FROM ipd_nursing_notes WHERE {_LIVE} AND priority = 'High'"
            ' AND "acknowledgedByUserId" IS NULL')),
        "plans": int(number(
            f"SELECT count(*) AS n FROM ipd_care_plans WHERE {_LIVE} AND status = 'Active'")),
        "unbilled": number(
            f'SELECT coalesce(sum(amount + "taxAmount"), 0) AS n FROM ipd_charges WHERE {_LIVE}'
            " AND status = 'Posted'"),
        "billed": billed,
        "paidByPatient": number(paid + "'Patient'"),
        "corporateBilled": number(
            f'SELECT coalesce(sum("corporateShare"), 0) AS n FROM ipd_bills WHERE {_LIVE}'
            " AND status = 'Issued'"),
        "paidByCorporate": number(paid + "'Corporate'"),
        "deposited": number(
            "SELECT coalesce(sum(CASE WHEN kind = 'Deposit' THEN amount ELSE -amount END), 0) AS n"
            f" FROM ipd_deposits WHERE {_IN_ADMISSION}"),
        "paidByDeposit": number(
            f"SELECT coalesce(sum(amount), 0) AS n FROM ipd_payments WHERE {_IN_ADMISSION}"
            " AND method = 'Deposit'"),
        "theatre": int(number(count + "'InProgress'")),
        "booked": int(number(count + "'Scheduled'")),
        "recovery": int(number(
            f"SELECT count(*) AS n FROM ipd_ot_recoveries WHERE {_LIVE}"
            " AND status = 'InRecovery'")),
    }


def open_orders(conn: Connection, tenant_id, admission_id) -> list[dict]:
    return common.rows(
        conn, f"SELECT * FROM ipd_orders WHERE {_LIVE} AND status IN ('Active', 'Held')",
        t=tenant_id, a=admission_id)


def update_order(conn: Connection, order: dict, changes: dict) -> None:
    common.update(conn, "ipd_orders", order, changes)


def cancel_pending_doses(conn: Connection, order_ids: list) -> None:
    common.rows(
        conn, "UPDATE ipd_medication_administrations SET status = 'Cancelled',"
        ' "updatedAt" = now() WHERE "orderId" = ANY(CAST(:ids AS uuid[]))'
        " AND status = 'Pending' RETURNING id", ids=order_ids)


def _run(conn: Connection, sql: str, params: dict) -> int:
    return len(common.rows(conn, sql + " RETURNING id", **params))


def end_doctor_visits(conn: Connection, params: dict) -> int:
    return _run(conn, 'UPDATE ipd_doctor_visits SET "endedAt" = GREATEST(CAST(:at AS timestamp),'
                      ' "startedAt"), "updatedAt" = now() WHERE "admissionId" = :a'
                      ' AND "endedAt" IS NULL AND "deletedAt" IS NULL', params)


def resolve_care_plans(conn: Connection, params: dict) -> int:
    return _run(conn, "UPDATE ipd_care_plans SET status = 'Resolved', \"resolvedByUserId\" = :u,"
                      " \"resolvedAt\" = CAST(:at AS timestamp),"
                      " \"resolutionNote\" = 'Closed at discharge',"
                      ' "updatedAt" = now() WHERE "admissionId" = :a AND status = \'Active\''
                      ' AND "deletedAt" IS NULL', params)


def cancel_booked_surgery(conn: Connection, params: dict) -> int:
    return _run(conn, "UPDATE ipd_ot_cases SET status = 'Cancelled',"
                      " \"cancelReason\" = 'Cancelled at discharge',"
                      ' "cancelledByUserId" = :u, "updatedAt" = now() WHERE "admissionId" = :a'
                      " AND status = 'Scheduled'", params)


def withdraw_consults(conn: Connection, params: dict) -> int:
    return _run(conn, "UPDATE ipd_consult_requests SET status = 'Cancelled',"
                      " \"responseNote\" = 'Withdrawn: the patient left the hospital',"
                      " \"updatedAt\" = now()"
                      " WHERE \"admissionId\" = :a AND status IN ('Pending','Accepted')"
                      ' AND "deletedAt" IS NULL', params)


def stop_diet_orders(conn: Connection, params: dict) -> int:
    return _run(conn, "UPDATE ipd_diet_orders SET status = 'Stopped', \"endedByUserId\" = :u,"
                      ' "endedAt" = GREATEST(CAST(:at AS timestamp), "orderedAt"),'
                      " \"endReason\" = 'The patient left the hospital', \"updatedAt\" = now()"
                      " WHERE \"admissionId\" = :a AND status = 'Active'"
                      ' AND "deletedAt" IS NULL', params)


def end_isolation(conn: Connection, params: dict) -> int:
    return _run(conn, 'UPDATE ipd_isolation_precautions SET "endedByUserId" = :u,'
                      ' "endedAt" = GREATEST(CAST(:at AS timestamp), "startedAt"),'
                      " \"endReason\" = 'The patient left the hospital', \"updatedAt\" = now()"
                      ' WHERE "admissionId" = :a AND "endedAt" IS NULL'
                      ' AND "deletedAt" IS NULL', params)
