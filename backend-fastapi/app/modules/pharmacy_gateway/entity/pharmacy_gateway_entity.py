"""Pharmacy payment gateway entity: tables, constants and list-query configs."""

from datetime import timedelta

from app.common.pipes.pagination import Config

LINKS = "pharmacy_payment_links"
EVENTS = "pharmacy_gateway_events"
SALE_LINK_TTL_DAYS = 7
STALE_CLAIM = timedelta(minutes=5)
REFUND_REASON = "reservation_closed_review_refund"
WEBHOOK_EVENTS = ("payment_link.paid", "payment_link.expired", "payment_link.cancelled")
PAYMENT_PERMISSION = "tenant:pharmacy.billing:payment"
LINK_STATUSES = ("created", "paid", "expired", "cancelled", "superseded")
EVENT_STATUSES = ("received", "processed", "ignored", "failed")

LINK_PAGE = Config(
    columns={k: f'l."{k}"' for k in ("createdAt", "amount", "status", "paidAt", "updatedAt",
                                     "subjectLabel")},
    sortable=("createdAt", "amount", "status", "paidAt", "updatedAt"),
    searchable=("subjectLabel",), default_sort=(("createdAt", "DESC"),), default_limit=10)
EVENT_PAGE = Config(
    columns={k: f'e."{k}"' for k in ("receivedAt", "status", "eventType")},
    sortable=("receivedAt", "status", "eventType"), searchable=(),
    default_sort=(("receivedAt", "DESC"),), default_limit=10)
