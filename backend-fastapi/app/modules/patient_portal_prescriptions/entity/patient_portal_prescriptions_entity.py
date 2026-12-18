"""Patient portal prescription entities: the signed-prescription select and constants."""

import re

from app.modules.patient_portal_records.entity import patient_portal_records_entity as emr

SELECT = (
    'SELECT r.id::text AS id, r."tenantId"::text AS tenant, r."appointmentId"::text AS appointment,'
    ' r."doctorId"::text AS "doctorId", r.diagnosis, r."additionalNotes", r.advice,'
    ' r."generalInstructions", r."followUpDate"::text AS "followUp", r."prescribedAt",'
    ' r."createdAt", a."appointmentDate"::text AS day, a."startTime",'
    ' a."doctorId"::text AS "visitDoctorId", a."branchId"::text AS "branchId",'
    ' a."departmentId"::text AS "departmentId", t.name AS clinic, t.slug, d.name AS department,'
    ' b.name AS branch, up.specialization,' + emr.columns("u") + ',' + emr.columns("au") +
    ' FROM appointment_prescriptions r'
    ' JOIN appointments a ON a.id = r."appointmentId" AND a."deletedAt" IS NULL'
    ' LEFT JOIN tenants t ON t.id = a."tenantId" AND t."deletedAt" IS NULL'
    ' LEFT JOIN departments d ON d.id = a."departmentId" AND d."deletedAt" IS NULL'
    ' LEFT JOIN branches b ON b.id = a."branchId" AND b."deletedAt" IS NULL'
    + emr.DOCTOR.format("au", 'a."doctorId"') + emr.DOCTOR.format("u", 'r."doctorId"'))
SIGNED = "a.\"prescriptionStatus\"::text IN ('prescribed', 'dispensed')"

PHONE = r"^(\+?91)?[6-9]\d{9}$"
FINAL_LAB_STATUSES = ("Report Ready", "Report Sent", "Delivered")
LEGACY_VITAL = re.compile(r"\d{4}-\d{2}-\d{2}-.+")
