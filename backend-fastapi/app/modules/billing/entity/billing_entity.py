"""Billing entity: tables, SQL fragments, pagination config and constants."""

import re

from app.common.pipes.pagination import Config

NIL_ACTOR = "00000000-0000-0000-0000-000000000000"
LIVE = '"deletedAt" IS NULL'
OUTSTANDING = ("pending", "partial")
SOURCE_PREFIX = re.compile(r"^(Lab Order|Pharmacy POS|Procedure) \([^)]+\) - ")

EXPORT_MAX = 10_000
DEFAULT_SAC = "9993"
STORED_BY_LABEL = {"Paid": "paid", "Partial": "partial", "Cancelled": "cancelled",
                   "Refund Pending": "refunded_pending", "Refunded": "refunded"}

# The payment methods a bill accepts.
METHODS = ("Cash", "Card", "UPI", "Bank Transfer", "Insurance")

# The clinic's own subscription payment methods table.
SUBSCRIPTION_METHODS = "tenant_subscription_payment_methods"

# Status predicates shared by the dashboard and the list filters.
PAID, PENDING, PARTIAL = (f"i.status = '{status}'" for status in ("paid", "pending", "partial"))
OUTSTANDING_FILTER = "i.status IN ('pending', 'partial')"
STORED_FILTER = "(i.status = :stored AND NOT {overdue})"

# (table, price column) of what a bill can be raised for.
CATALOG_TABLES = (("consultation_services", "price"), ("procedure_catalog", "baseCost"))

LIST = Config(
    columns={"tenantId": 'i."tenantId"', "invoiceNumber": 'i."invoiceNumber"',
             "invoiceDate": 'i."invoiceDate"', "dueDate": 'i."dueDate"', "status": "i.status",
             "total": "i.total", "createdAt": 'i."createdAt"',
             "appointmentId": 'i."appointmentId"', "patientId": 'i."patientId"'},
    sortable=("invoiceNumber", "invoiceDate", "dueDate", "status", "total", "createdAt"),
    searchable=("invoiceNumber",),
    default_sort=(("invoiceNumber", "DESC"), ("invoiceDate", "DESC"), ("createdAt", "DESC")),
    filterable={"tenantId": ("$eq",), "status": ("$eq", "$in"),
                "invoiceDate": ("$gte", "$lte", "$eq"), "dueDate": ("$gte", "$lte", "$eq"),
                "appointmentId": ("$eq",), "patientId": ("$eq",)},
)


def overdue_sql(alias: str) -> str:
    return (f"({alias}.status IN ('pending', 'partial') AND COALESCE({alias}.\"amountDue\", 0) > 0"
            f' AND {alias}."dueDate" IS NOT NULL AND {alias}."dueDate" <'
            " CAST(:clinic_today AS date))")
