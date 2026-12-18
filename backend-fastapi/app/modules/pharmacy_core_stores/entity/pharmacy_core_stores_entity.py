"""Department-store entity: table names, constants and request limits."""

STORES = "pharmacy_department_stores"
INDENTS = "pharmacy_indents"
INDENT_ITEMS = "pharmacy_indent_items"
CONSUMPTIONS = "pharmacy_consumptions"
DISPENSE = "tenant:pharmacy.dispensing:issue"
INDENTS_URL = "/pharmacy/indents"

FEFO_REASONS = ("Patient course length", "Physical stock location", "Damaged pack",
                "Batch recall hold", "Customer request", "Reserved for collection", "Other")
INDENT_STATUSES = ("Draft", "Submitted", "Approved", "Partially Issued", "Issued", "Cancelled")
CONSUMPTION_REASONS = ("Procedure", "Wastage", "Breakage", "Expired", "Sample", "Other")
