"""Request validation schemas for credit notes and bill cancellation."""

from app.core.pharmacy_http import choice, list_of, text_field, uuid_field, whole
from app.modules.pharmacy_pos_returns.entity.pharmacy_pos_returns_entity import CONDITIONS, REMAINDER

LINE = {"saleItemId": uuid_field("saleItemId"), "qty": whole("qty", 1, optional=False),
        "condition": choice("condition", CONDITIONS, True)}
CREDIT_NOTE = {"saleId": uuid_field("saleId"), "items": list_of("items", LINE, 1),
               "reason": text_field("reason", 500), "refundMethod": text_field("refundMethod", 20),
               "remainderRefundMethod": choice("remainderRefundMethod", REMAINDER, True),
               "notes": text_field("notes", 2000)}
CANCEL_LINE = {"saleItemId": uuid_field("saleItemId"),
               "condition": choice("condition", CONDITIONS)}
CANCEL = {"reason": text_field("reason", 500, optional=False, minimum=3),
          "refundMethod": choice("refundMethod", ("Cash", "Card", "UPI", "Online", "Wallet"), True),
          "conditions": list_of("conditions", CANCEL_LINE, optional=True)}
