"""Lab entities: tables, list-query configs and constants."""

from app.common.pipes.pagination import Config

ORDERS_PERMISSION = "tenant:diagnostics.laboratory:orders"
RESULTS_PERMISSION = "tenant:diagnostics.laboratory:results"
# The report has been issued, or is ready to be.
FINALISED = ("Completed", "Report Ready", "Report Sent", "Delivered")
RESULT_ENTRY_URL = "/lab/result-entry"
AFTER_COLLECTION = ("In Transit", "Received at Lab", "Processing", "Completed", "Report Ready",
                    "Report Sent", "Delivered")

ALL_OPERATORS = ("$eq", "$gt", "$gte", "$in", "$null", "$lt", "$lte", "$btw", "$ilike", "$sw",
                 "$contains", "$not")
TESTS_CONFIG = dict(
    columns={
        "id": "t.id", "name": "t.name", "shortName": 't."shortName"', "category": "t.category",
        "department": "t.department", "price": "t.price", "createdDate": 't."createdDate"',
        "isActive": 't."isActive"', "isPanel": 't."isPanel"', "sampleType": 't."sampleType"'},
    sortable=("createdDate", "name", "shortName", "category", "price"),
    searchable=("id", "name", "shortName", "category", "department"),
    default_sort=(("createdDate", "DESC"),),
    filterable={c: ALL_OPERATORS for c in ("category", "isActive", "isPanel", "sampleType")},
    default_limit=50)

ORDERS_CONFIG = Config(
    columns={c: f'o."{c}"' for c in (
        "id", "patientId", "doctorId", "consultationId", "orderDate", "createdAt", "status",
        "priority", "totalAmount", "paymentStatus")},
    sortable=("orderDate", "createdAt", "status", "priority", "totalAmount"),
    searchable=("id", "patientId", "doctorId", "consultationId"),
    default_sort=(("orderDate", "DESC"), ("createdAt", "DESC")),
    filterable={c: ALL_OPERATORS for c in (
        "status", "priority", "consultationId", "patientId", "paymentStatus", "orderDate")},
    default_limit=50)
SAMPLES_CONFIG = Config(
    columns={c: f's."{c}"' for c in (
        "id", "labOrderId", "patientName", "barcode", "collectionDate", "status", "priority",
        "sampleType", "collectionSite")},
    sortable=("collectionDate", "status", "priority"),
    searchable=("id", "labOrderId", "patientName", "barcode"),
    default_sort=(("collectionDate", "DESC"),),
    filterable={c: ALL_OPERATORS for c in (
        "status", "priority", "sampleType", "collectionSite")},
    default_limit=50)

ORDER_TRANSITIONS = {
    "Pending": ("Sample Collected", "Cancelled"),
    "Sample Collected": ("Processing", "Cancelled"),
    "Processing": ("Completed", "Cancelled"),
    "Completed": ("Report Ready", "Delivered"),
    "Report Ready": ("Report Sent", "Delivered"),
    "Report Sent": ("Delivered",),
    "Delivered": (),
    "Cancelled": (),
}

# Report delivery (sending the lab report).
REPORT_EVENT = "lab_results_ready"
REPORT_TEMPLATES = {
    "email": ("Lab report ready",
              "Hello {{patientName}},\n\nYour lab report (order {{orderReference}}) is now"
              " available. The report is attached.\n\nRegards,\nTeam {{clinicName}}"),
    "sms": ("Lab report ready",
            "Your lab report (order {{orderReference}}) is now available. - {{clinicName}}"),
    "whatsapp": ("Lab report ready",
                 "Your lab report (order {{orderReference}}) is now available."),
}

# Uploads.
REPORT_MIME = {"application/pdf": "pdf", "image/png": "png", "image/jpeg": "jpg"}
EXTERNAL_UPLOAD_MIME = ("application/pdf", "image/jpeg", "image/png", "image/webp")

# AI reading of reports.
AI_SCOPES = ("overview", "revenue", "patients", "appointments", "lab", "pharmacy", "procedures",
             "communications", "audit")
AI_FEATURES = ("ai_prescription", "lab_extraction", "report_chat", "clinical_summary",
               "patient_journey", "patient_intake", "rx_quantity", "ipd_scribe")
