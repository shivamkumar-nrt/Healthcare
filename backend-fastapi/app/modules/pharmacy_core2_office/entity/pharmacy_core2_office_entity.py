"""Office entity: table names, export kinds, message template catalogue and DPDP retention."""

import json
import re
from pathlib import Path

PIN_TABLE = "pharmacy_approval_pins"
EXPORT_TABLE = "pharmacy_export_logs"
TEMPLATE_TABLE = "communication_templates"
SALE_TABLE = "pharmacy_pos_sales"

DEFAULTS = json.loads((Path(__file__).parents[1] / "templates.json").read_text(encoding="utf-8"))

COMMON_PINS = {"0000", "1111", "1234", "4321", "1122", "2580", "000000", "123456", "654321",
               "111111"}

EXPORT_KINDS = ("tally", "gstr1", "gstr3b")
EXPORT_FORMATS = ("xml", "csv")

_PERSON = ("patientName", "clinicName")
TEMPLATES = {
    "invoice": ("Invoice covering message", "pharmacy_invoice_sent",
                (*_PERSON, "invoiceNumber", "totalAmount")),
    "refill_reminder": ("Refill reminder", "pharmacy_refill_reminder",
                        (*_PERSON, "medicineName", "runOutDate")),
    "batch_recall": ("Batch recall notice", "pharmacy_batch_recall",
                     (*_PERSON, "medicineName", "batchNo")),
    "course_review": ("Course review nudge", "pharmacy_course_review",
                      (*_PERSON, "medicineName")),
    "shipment_update": ("Courier shipment update", "pharmacy_shipment_update",
                        (*_PERSON, "deliveryCode", "courierName", "awbNumber", "trackingUrl",
                         "shipmentStatus", "expectedBy")),
}
LANGUAGES = ("en", "hi")
PLACEHOLDER = re.compile(r"\{\{\s*([a-zA-Z][a-zA-Z0-9_]*)\s*\}\}")

RETENTION = [
    {"record": "Schedule H1 register entries",
     "basis": "Drugs and Cosmetics Rules, 1945 — Schedule H1 register, retained 3 years",
     "years": 3},
    {"record": "GST tax invoices and credit notes",
     "basis": "CGST Act, 2017 s.36 — books and invoices retained 6 years", "years": 6},
    {"record": "Stock ledger entries naming a dispensed batch",
     "basis": "Drugs and Cosmetics Rules, 1945 — batch traceability for recall, retained 3 years",
     "years": 3},
]
