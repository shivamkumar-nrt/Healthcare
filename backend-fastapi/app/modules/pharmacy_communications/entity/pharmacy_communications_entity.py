"""Pharmacy communications entity: message log table, list config and channel constants."""

from datetime import timedelta

from app.common.pipes.pagination import Config

LOG_TABLE = "pharmacy_message_log"

CHANNELS = ("whatsapp", "sms", "email", "push", "webhook")
STATUS_CHANNELS = ("whatsapp", "sms", "email", "in_app")
EVENTS = ("pharmacy_low_stock", "pharmacy_out_of_stock", "pharmacy_near_expiry",
          "pharmacy_expired", "pharmacy_invoice_sent", "pharmacy_refill_reminder",
          "pharmacy_order_ready", "pharmacy_owner_digest", "pharmacy_batch_recall",
          "pharmacy_course_review", "pharmacy_dues_outstanding", "pharmacy_transfer_overdue",
          "pharmacy_scheduled_report", "pharmacy_shipment_update", "pharmacy_rfq_sent")
SENDS = {"whatsapp": True, "sms": False, "email": True, "in_app": True}
PROVIDERS = {"whatsapp": ("meta",), "sms": ("twilio", "msg91", "textlocal"), "email": ("smtp",),
             "in_app": ("klinivate",)}
IST = timedelta(minutes=330)

LOG_STATUSES = ("SENT", "SKIPPED", "FAILED")
PRESENT_KEYS = ("id", "createdAt", "eventId", "templateKey", "channel", "status", "reason",
                "recipientMasked", "entityType", "entityId", "triggeredBy", "branchId",
                "staffUserId")

PAGE = Config(
    columns={k: f'l."{k}"' for k in ("createdAt", "channel", "status", "eventId")},
    sortable=("createdAt", "channel", "status", "eventId"), searchable=(),
    default_sort=(("createdAt", "DESC"),), default_limit=10)

READ_PERMISSIONS = ("tenant:settings.notifications:read", "tenant:pharmacy.dispensing:issue")
