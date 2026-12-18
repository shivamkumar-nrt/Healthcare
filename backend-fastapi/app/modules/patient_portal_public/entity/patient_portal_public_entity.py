"""Public portal entity: the visit types, weekdays and the SQL column lists they share."""

VISIT_TYPES = ("OPD", "Surgery", "Teleconsultation", "Procedure")
DAYS = ("Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday")
NOBODY = "00000000-0000-0000-0000-000000000000"
SLOT_KEYS = ("scheduleId", "scheduleSessionId", "appointmentDate", "startTime", "endTime",
             "visitType", "bookedCount", "maxPatientsPerSlot", "availableCount", "isAvailable")

DOCTORS = (
    'SELECT u.id::text AS id, u.email, p."firstName", p."lastName", p.specialization,'
    ' p.department, p.designation, p.qualification, p.experience, p."consultationFee",'
    ' p."workingDays", p."workingHours", p."licenseNo", p.bio, b.name AS branch,'
    ' r.name AS role'
    ' FROM users u LEFT JOIN user_profiles p ON p."userId" = u.id AND p."deletedAt" IS NULL'
    ' LEFT JOIN branches b ON b.id = p."branchId" AND b."deletedAt" IS NULL'
    ' LEFT JOIN roles r ON r.id = u."roleId" AND r."deletedAt" IS NULL'
    ' WHERE u."tenantId" = :t AND u."userType" = \'TENANT\' AND u."isActive" = true'
    ' AND u."deletedAt" IS NULL'
    " AND (LOWER(COALESCE(r.name, '')) LIKE '%doctor%'"
    " OR LOWER(COALESCE(p.designation, '')) LIKE '%doctor%'"
    " OR COALESCE(p.specialization, '') <> '')")

PROCEDURE = ('p.id::text AS id, p.code, p.name, p.description, p."departmentId"::text AS'
             ' "departmentId", p.category::text AS category, p."estimatedDurationMinutes",'
             ' p."baseCost", p."gstPercent", p."taxTreatment"::text AS "taxTreatment",'
             ' p."priceIncludesGst", p."materialsRequired", d.name AS "departmentName"')
PROCEDURES = ('procedure_catalog p LEFT JOIN departments d ON d.id = p."departmentId"'
              ' AND d."deletedAt" IS NULL')
