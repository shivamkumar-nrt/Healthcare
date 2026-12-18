"""What the pos_* parity tests share: the billing seed, database look-ups and result queries."""

import json
import re

from sqlalchemy import text

from tests import pharmacy_support as support
from tests.test_pharmacy_pos_billing import (
    BATCHES,
    H1,
    LOYALTY,
    STOCK,
    TENDERS,
    VOUCHERS,
    WALLET,
    bill,
    execute,
    one,
    ordered,
    query,
    seed,
)

__all__ = ["BATCHES", "H1", "LOYALTY", "STOCK", "TENDERS", "VOUCHERS", "WALLET", "bill", "execute",
           "one", "ordered", "query", "seed", "support", "text", "json", "re", "JOURNAL", "SALES",
           "NOTES", "NOTE_ITEMS", "REFUNDS", "finish", "sale_id"]

JOURNAL = ('SELECT action::text, "entityType", "oldData", "newData" - \'cancelledAt\' FROM'
           ' activity_logs WHERE "tenantId" = :t ORDER BY "createdAt", id')
SALES = ('SELECT code, "invoiceNumber", "totalAmount", "paidAmount", "dueAmount",'
         ' "creditAdjustedAmount", "paymentStatus"::text, "cancelledAt" IS NULL, "cancelReason",'
         ' "cancelCreditNoteId" IS NULL, "editCount", "itemCount", subtotal, "gstAmount",'
         ' "discountAmount", "roundOffAmount", notes FROM pharmacy_pos_sales WHERE "tenantId" = :t'
         ' ORDER BY code')
NOTES = ('SELECT "noteNumber", "financialYear", "noteDate", "originalInvoiceNumber",'
         ' "customerName", reason, "refundMethod", "taxableValue", "cgstAmount", "sgstAmount",'
         ' "igstAmount", "cessAmount", "roundOffAmount", "totalAmount", "refundedAmount",'
         ' "adjustedAgainstDueAmount", notes FROM pharmacy_credit_notes WHERE "tenantId" = :t'
         ' ORDER BY "noteNumber"')
NOTE_ITEMS = ('SELECT n."noteNumber", i."medicineName", i."batchNo", i.qty, i."unitPrice",'
              ' i."taxableValue", i."totalAmount", i.condition, i."heldBatchId" IS NULL'
              ' FROM pharmacy_credit_note_items i JOIN pharmacy_credit_notes n ON'
              ' n.id = i."creditNoteId" WHERE i."tenantId" = :t ORDER BY n."noteNumber",'
              ' i."medicineName", i.qty')
REFUNDS = ('SELECT n."noteNumber", r.amount, r.method, r."refundedOn" FROM'
           ' pharmacy_credit_note_refunds r JOIN pharmacy_credit_notes n ON n.id ='
           ' r."creditNoteId" WHERE r."tenantId" = :t ORDER BY n."noteNumber", r.amount')


def sale_id(body) -> str:
    return (body.get("data") or {}).get("id")


def finish(call, engine, *statements):
    for name, statement in statements:
        query(engine, call, name, statement)
    call.raw = [(step, status, ordered(body)) for step, status, body in call.raw]
    return re.sub(r"P-[0-9a-f]{10}", "P-x", json.dumps(call.log))
