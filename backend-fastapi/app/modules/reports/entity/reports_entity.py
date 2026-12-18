"""Report entity: report types, periods, palette and the catalog definitions."""

REPORT_TYPES = ("overview", "revenue", "patients", "appointments", "lab", "pharmacy",
                "procedures", "communications", "audit")
PERIODS = ("daily", "weekly", "monthly", "custom")
COLORS = ("var(--brand-primary)", "#10b981", "#f59e0b", "#8b5cf6", "#ef4444", "#6b7280")
_PERMISSION = "tenant:analytics.reports:"
DEFINITIONS = [
    {"id": key, "label": label, "description": description, "permission": _PERMISSION + group}
    for key, label, description, group in (
        ("overview", "Overview",
         "Consolidated operational, clinical, billing, and audit KPIs.", "operations"),
        ("revenue", "Revenue & Billing",
         "Invoices, collections, refunds, outstanding, and methods.", "revenue"),
        ("patients", "Patients",
         "Registrations, demographics, active status, and visit volume.", "patients"),
        ("appointments", "Appointments",
         "Booked, completed, cancelled, no-show, and doctor performance.", "operations"),
        ("lab", "Lab Analytics",
         "Lab orders, test volume, priority, status, and revenue.", "operations"),
        ("pharmacy", "Pharmacy",
         "POS sales, payment status, branch, and pharmacy location.", "operations"),
        ("procedures", "Procedures",
         "Scheduled procedures, workflow status, resources, and cost.", "operations"),
        ("communications", "Communications",
         "Call-center logs and support ticket activity.", "operations"),
        ("audit", "Audit", "Tenant activity and data-change events.", "operations"),
    )
]

