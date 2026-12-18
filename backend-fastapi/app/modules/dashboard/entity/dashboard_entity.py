"""Dashboard entity: palette, status labels, setup-guide counts and steps."""

COLORS = ("var(--brand-primary)", "#10b981", "#f59e0b", "#8b5cf6", "#ef4444", "#6b7280")
CANCELLED = ("cancelled", "no_show")
ACTIVITY = {
    "completed": ("Appointment completed", "completed"),
    "cancelled": ("Appointment cancelled", "cancelled"),
    "in_consultation": ("Consultation in progress", "progress"),
    "no_show": ("Marked as no-show", "cancelled"),
}
SCHEDULE_STATUS = {"completed": "Completed", "in_consultation": "In Progress",
                   "checked_in": "Waiting"}

COUNTS = {
    "activeBranches": 'SELECT count(*) FROM branches WHERE "tenantId" = :tenant'
                      ' AND "deletedAt" IS NULL AND "isActive" = true',
    "activeDepartments": 'SELECT count(*) FROM departments WHERE "tenantId" = :tenant'
                         ' AND "deletedAt" IS NULL AND "isActive" = true',
    "customRoles": 'SELECT count(*) FROM roles WHERE "tenantId" = :tenant'
                   ' AND "deletedAt" IS NULL AND "isPrimary" = 0',
    "bookingReadyStaff": (
        'SELECT count(DISTINCT u.id) FROM users u LEFT JOIN user_profiles p ON p."userId" = u.id'
        ' AND p."deletedAt" IS NULL LEFT JOIN roles r ON r.id = u."roleId"'
        ' AND r."deletedAt" IS NULL WHERE u."tenantId" = :tenant AND u."deletedAt" IS NULL'
        ' AND u."isActive" = true AND (u."userType" = \'ADMIN\' OR (u."userType" = \'TENANT\''
        " AND (LOWER(COALESCE(r.name, '')) LIKE '%admin%'"
        " OR LOWER(COALESCE(r.name, '')) LIKE '%doctor%'"
        " OR LOWER(COALESCE(p.designation, '')) LIKE '%doctor%'"
        " OR LOWER(COALESCE(p.\"jobRole\", '')) LIKE '%doctor%'"
        " OR p.specialization IS NOT NULL)))"),
    "activeSchedules": (
        'SELECT count(DISTINCT s.id) FROM schedules s JOIN schedule_sessions ss'
        ' ON ss."scheduleId" = s.id AND ss."deletedAt" IS NULL JOIN users u ON u.id = s."doctorId"'
        ' AND u."deletedAt" IS NULL WHERE s."tenantId" = :tenant AND s."deletedAt" IS NULL'
        ' AND s."isArchived" = false AND u."userType" = \'TENANT\' AND u."isActive" = true'),
    "patients": (
        'SELECT count(DISTINCT l."patientId") FROM patient_tenant_links l JOIN patients p'
        ' ON p.id = l."patientId" AND p."deletedAt" IS NULL WHERE l."tenantId" = :tenant'
        ' AND l."deletedAt" IS NULL'),
    "appointments": 'SELECT count(*) FROM appointments WHERE "tenantId" = :tenant'
                    ' AND "deletedAt" IS NULL',
}
# (id, title, description, count it reads, optional, path)
STEPS = (
    ("basic_setup", "Basic setup",
     "Configure payment gateway settings so billing and checkout can be used for this tenant.",
     "gateway", False, "/settings/payment-gateway"),
    ("branch", "Create your first branch",
     "Add at least one active branch where bookings can be managed.",
     "activeBranches", False, "/administration/branches/new"),
    ("department", "Set up departments",
     "Create at least one active department for doctor and booking assignment.",
     "activeDepartments", False, "/administration/departments"),
    ("roles", "Review custom roles",
     "Optional: create a custom role if your clinic needs tailored permissions.",
     "customRoles", True, "/administration/roles"),
    ("staff", "Add booking-ready staff",
     "Create at least one active doctor or consultation-capable provider.",
     "bookingReadyStaff", False, "/administration/staff/create"),
    ("schedule", "Publish a schedule",
     "Set a doctor's weekly timings in their staff record (Booking setup) so they have bookable"
     " slots.", "activeSchedules", False, "/administration/staff"),
    ("patient", "Register your first patient",
     "Add at least one patient before creating the first OPD booking.",
     "patients", False, "/patients/all-patients/create"),
    ("booking", "Create the first booking",
     "Book the first appointment after patient registration to confirm your OPD setup is ready.",
     "appointments", False, "/opd/appointments?book=1"),
)
