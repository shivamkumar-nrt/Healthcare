"""All SQL for a patient's procedure booking. Receives an open connection."""

from sqlalchemy import text
from sqlalchemy.engine import Connection


def is_online_bookable(conn: Connection, tenant: str, procedure_id) -> bool:
    return conn.execute(text(
        'SELECT 1 FROM procedure_catalog WHERE id = :id AND "tenantId" = :t AND "isActive" ='
        ' true AND "isOnlineBookable" = true AND "bookingPath" = \'direct\' AND'
        ' "deletedAt" IS NULL'), {"id": procedure_id, "t": tenant}).first() is not None


def find_deferred_booking(conn: Connection, tenant: str, patient: str, dto: dict, item):
    catalog = dto["bookingType"] == "catalog"
    return conn.execute(text(
        'SELECT k.id::text AS id, a.status::text AS status FROM procedure_bookings k'
        ' LEFT JOIN appointments a ON a.id = k."appointmentId" AND a."deletedAt" IS NULL'
        ' WHERE k."tenantId" = :t AND k."patientId" = :p AND k."doctorId" = :d AND'
        ' k."branchId" = :b AND k."bookingType" = :type AND k."scheduledDate" = :day AND'
        ' k."scheduledTime" = :time AND k."deletedAt" IS NULL AND '
        + ('k."procedureId" = :item AND k."packageId" IS NULL' if catalog
           else 'k."packageId" = :item AND k."procedureId" IS NULL')
        + ' ORDER BY k."createdAt" DESC LIMIT 1'),
        {"t": tenant, "p": patient, "d": dto["doctorId"], "b": dto["branchId"],
         "type": dto["bookingType"], "day": dto["appointmentDate"],
         "time": dto["startTime"].strip(), "item": item}).mappings().first()


def invoice_by_appointment(conn: Connection, patient: str, tenant: str, appointment: str):
    return conn.execute(text(
        'SELECT id::text FROM patient_invoices WHERE "appointmentId" = :a AND "patientId" = :p AND'
        ' "tenantId" = :t AND "deletedAt" IS NULL LIMIT 1'),
        {"a": appointment, "p": patient, "t": tenant}).scalar()


def invoice_by_marker(conn: Connection, patient: str, tenant: str, booking: str):
    return conn.execute(text(
        'SELECT id::text FROM patient_invoices WHERE "tenantId" = :t AND "patientId" = :p AND'
        ' "appointmentId" IS NULL AND notes LIKE :marker AND "deletedAt" IS NULL LIMIT 1'),
        {"t": tenant, "p": patient, "marker": f"%[source:procedure:{booking}]%"}).scalar()
