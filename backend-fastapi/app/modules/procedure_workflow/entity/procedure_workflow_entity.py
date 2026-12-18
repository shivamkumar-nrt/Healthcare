"""Procedure sittings entity: table joins, column lists, state tables and list-query config."""

import re

from app.common.pipes.pagination import Config

LIVE = '"deletedAt" IS NULL'
ACTIVE = ("Scheduled", "Pre-Op", "Engaged")
TERMINAL = ("Cancelled", "Not Available", "Checked Out")
STAMP = re.compile(r"(\d{4}-\d{2}-\d{2})T(([01]\d|2[0-3]):[0-5]\d|24:00)\Z")
DROPPED = ("Cancelled", "Not Available")
TRANSITIONS = {
    "Scheduled": ("Pre-Op", "Engaged", "Cancelled", "Not Available"),
    "Pre-Op": ("Engaged", "Cancelled", "Not Available"),
    "Engaged": ("Checked Out", "Cancelled"),
}
ACTIVE_APPOINTMENTS = ("scheduled", "confirmed", "checked_in", "in_consultation")
DAY = re.compile(r"\d{4}-\d{2}-\d{2}\Z")
DOCTOR_ROLES = ("doctors", "aesthetic consultant", "therapist", "dermatologist",
                "aesthetic consultant / counsellor")

SELECT = (
    'c.*, pt."fullName" AS "patientName", pt."patientNumber" AS "patientNumber",'
    ' pt.phone AS "patientPhone", pt.id AS "patientJoin",'
    ' du.id AS "doctorJoin", du.email AS "doctorEmail", dp.id AS "doctorProfile",'
    ' dp."firstName" AS "doctorFirst", dp."lastName" AS "doctorLast",'
    ' cu.email AS "consultantEmail", cp.id AS "consultantProfile",'
    ' cp."firstName" AS "consultantFirst", cp."lastName" AS "consultantLast",'
    ' b.id AS "branchJoin", b.name AS "branchName",'
    ' p.id AS "procedureJoin", p.code AS "procedureCode", p.name AS "procedureName",'
    ' p.category AS "procedureCategory", p."estimatedDurationMinutes" AS "catalogMinutes",'
    ' p."baseCost" AS "baseCost", p."gstPercent" AS "gstPercent",'
    ' p."taxTreatment" AS "taxTreatment", p."priceIncludesGst" AS "priceIncludesGst",'
    ' p."taxRateId" AS "taxRateId", p."calendarColor" AS "calendarColor",'
    ' p."systemKey" AS "systemKey", d.name AS "departmentName",'
    ' r.id AS "roomJoin", r.name AS "roomName",'
    ' pb."bookingType" AS "bookingType", pb."packageId" AS "packageId",'
    ' pb."appointmentId" AS "bookingAppointmentId", pk.name AS "packageName",'
    ' sa.id AS "sourceId", sa."visitType" AS "sourceType", sa.status AS "sourceStatus",'
    ' ba.id AS "bookedId", ba."visitType" AS "bookedType", ba.status AS "bookedStatus"'
)
SOURCE = (
    'procedure_scheduled_cases c'
    ' LEFT JOIN patients pt ON pt.id = c."patientId" AND pt."deletedAt" IS NULL'
    ' LEFT JOIN users du ON du.id = c."doctorId" AND du."deletedAt" IS NULL'
    ' LEFT JOIN user_profiles dp ON dp."userId" = du.id AND dp."deletedAt" IS NULL'
    ' LEFT JOIN users cu ON cu.id = c."consultantId" AND cu."deletedAt" IS NULL'
    ' LEFT JOIN user_profiles cp ON cp."userId" = cu.id AND cp."deletedAt" IS NULL'
    ' LEFT JOIN branches b ON b.id = c."branchId" AND b."deletedAt" IS NULL'
    ' LEFT JOIN procedure_catalog p ON p.id = c."procedureId" AND p."deletedAt" IS NULL'
    ' LEFT JOIN departments d ON d.id = p."departmentId" AND d."deletedAt" IS NULL'
    ' LEFT JOIN procedure_rooms r ON r.id = c."roomId" AND r."deletedAt" IS NULL'
    ' LEFT JOIN procedure_bookings pb ON pb.id = c."procedureBookingId" AND pb."deletedAt" IS NULL'
    ' LEFT JOIN procedure_packages pk ON pk.id = pb."packageId" AND pk."deletedAt" IS NULL'
    ' LEFT JOIN appointments sa ON sa.id = c."sourceAppointmentId" AND sa."deletedAt" IS NULL'
    ' LEFT JOIN appointments ba ON ba.id = pb."appointmentId" AND ba."deletedAt" IS NULL'
)
JSON = ("plannedEquipment", "assignedEquipment", "plannedConsumables", "actualConsumables",
         "additionalServices")
IDS = ("id", "tenantId", "patientId", "doctorId", "branchId", "procedureId", "roomId",
        "sourceAppointmentId", "procedureBookingId", "bookingGroupId", "patientPackageId",
        "consultantId")

CONFIG = Config(
    columns={
        "scheduledDate": 'c."scheduledDate"', "scheduledTime": 'c."scheduledTime"',
        "status": "c.status", "createdAt": 'c."createdAt"', "procedure.name": "p.name",
        "patient.fullName": 'pt."fullName"', "procedure.code": "p.code",
        "patient.patientNumber": 'pt."patientNumber"', "doctor.profile.firstName": 'dp."firstName"',
        "doctor.profile.lastName": 'dp."lastName"', "roomLabel": 'c."roomLabel"',
        "branch.name": "b.name", "procedureId": 'c."procedureId"',
        "procedureBookingId": 'c."procedureBookingId"', "doctorId": 'c."doctorId"',
        "branchId": 'c."branchId"', "procedure.departmentId": 'p."departmentId"',
    },
    sortable=("scheduledDate", "scheduledTime", "status", "createdAt", "procedure.name",
              "patient.fullName"),
    searchable=("procedure.name", "procedure.code", "patient.fullName", "patient.patientNumber",
                "doctor.profile.firstName", "doctor.profile.lastName", "roomLabel",
                "branch.name"),
    default_sort=(("createdAt", "DESC"),),
    filterable={
        "status": ("$eq", "$in"), "procedureId": ("$eq", "$in"), "procedureBookingId": ("$eq",),
        "doctorId": ("$eq", "$in"), "branchId": ("$eq", "$in"),
        "scheduledDate": ("$eq", "$gte", "$lte", "$btw"),
        "procedure.departmentId": ("$eq", "$in"),
    },
)

CASE_COLUMNS = (
    "patientId", "doctorId", "branchId", "procedureId", "roomId", "roomLabel", "scheduledDate",
    "scheduledTime", "status", "consentStatus", "anesthesiaType", "anesthesiologist",
    "specialInstructions", "procedureNotes", "complications", "outcome", "postOpNotes",
    "actualDurationMinutes", "totalCost", *JSON)

TAX_KEYS = ("taxTreatment", "gstPercent", "taxableAmount", "cgstAmount", "sgstAmount")
