"""Purchase indent entity: tables, constants and list-query config."""

from app.common.pipes.pagination import Config

INDENT = "pharmacy_purchase_indent"
QUOTATION = "pharmacy_purchase_quotation"
INDENTS = "pharmacy_purchase_indents"
ITEMS = "pharmacy_purchase_indent_items"
QUOTES = "pharmacy_purchase_quotations"
QUOTE_ITEMS = "pharmacy_purchase_quotation_items"
MAX_SUPPLIERS = 20
MAX_LINES = 200
STATUSES = ("Draft", "Sent", "Quoted", "Ordered", "Closed", "Cancelled")
QUOTE_STATUSES = ("Requested", "Received", "Declined")
CHANNELS = ("whatsapp", "email", "manual")

INDENT_PAGE = Config(
    columns={k: f'i."{k}"' for k in ("createdAt", "updatedAt", "code", "requiredBy", "status",
                                     "notes")},
    sortable=("createdAt", "updatedAt", "code", "requiredBy", "status"),
    searchable=("code", "notes"), default_sort=(("createdAt", "DESC"),), default_limit=25)
QUOTE_PAGE = Config(
    columns={**{k: f'q."{k}"' for k in ("createdAt", "updatedAt", "code", "receivedAt",
                                        "validUntil", "status", "supplierRef")},
             "supplier.name": "s.name", "indent.code": "i.code"},
    sortable=("createdAt", "updatedAt", "code", "receivedAt", "validUntil", "status"),
    searchable=("code", "supplierRef", "supplier.name", "indent.code"),
    default_sort=(("createdAt", "DESC"),), default_limit=25)
