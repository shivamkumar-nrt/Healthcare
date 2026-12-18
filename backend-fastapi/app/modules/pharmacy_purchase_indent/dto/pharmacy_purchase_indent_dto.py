"""Purchase indent request validation schemas."""

from app.core import dto as core_dto
from app.core.dto import Field
from app.core.nest_rules import is_uuid4122
from app.core.pharmacy_http import (choice, date_field, flag, list_of, money, text_field,
                                    uuid_field, whole)
from app.modules.pharmacy_purchase_indent.entity.pharmacy_purchase_indent_entity import (CHANNELS, MAX_LINES, QUOTE_STATUSES,
                                                         STATUSES)

def nonempty_list(key: str, message: str, items: dict) -> Field:
    field = list_of(key, items, 1, MAX_LINES)
    field.rules = tuple((test, message if " at least " in said else said)
                        for test, said in field.rules)
    return field


def _each(value):
    return value if isinstance(value, list) else [value]


def _unique(value) -> bool:
    return isinstance(value, list) and len({repr(v) for v in value}) == len(value)


def ids_field(key: str, message: str | None = None, optional: bool = False) -> Field:
    rules = [(lambda v: all(is_uuid4122(x) for x in _each(v)),
              f"each value in {key} must be a UUID"),
             (_unique, f"All {key}'s elements must be unique"),
             (lambda v: isinstance(v, list) and len(v) <= 20,
              f"{key} must contain no more than 20 elements")]
    if message:
        rules.append((lambda v: isinstance(v, list) and len(v) >= 1, message))
    rules.append((lambda v: isinstance(v, list), f"{key} must be an array"))
    return Field(*rules, optional=optional)


ITEM = {"medicineId": uuid_field("medicineId"), "qty": whole("qty", 1, 1_000_000, False),
        "notes": text_field("notes", 255)}
UPDATE = {"requiredBy": date_field("requiredBy", True), "notes": text_field("notes", 3000),
          "items": nonempty_list("items", "Add at least one item to the indent.", ITEM)}
CREATE = {"source": choice("source", ("Manual", "Reorder"), True),
          "supplierIds": ids_field("supplierIds", optional=True), **UPDATE}
PAGED = {"page": whole("page", 1), "limit": whole("limit", 1, 100),
         "sortBy": text_field("sortBy", 60), "search": text_field("search", 120)}
INDENT_QUERY = {"status": choice("status", STATUSES, True), "from": date_field("from", True),
                "to": date_field("to", True), **PAGED}
QUOTE_QUERY = {"status": choice("status", QUOTE_STATUSES, True),
               "supplierId": uuid_field("supplierId", True), **PAGED}
ADD = {"supplierIds": ids_field("supplierIds", "Pick at least one supplier.")}
SEND = {"channels": Field(
    (lambda v: all(x in CHANNELS for x in _each(v)),
     "each value in channels must be one of the following values: whatsapp, email, manual"),
    (_unique, "All channels's elements must be unique"),
    (lambda v: isinstance(v, list) and len(v) >= 1,
     "Pick how the request goes to the supplier."),
    (lambda v: isinstance(v, list), "channels must be an array"))}
LINE = {"indentItemId": uuid_field("indentItemId"), "available": flag("available", False),
        "qty": whole("qty", 0, 1_000_000, False), "freeQty": whole("freeQty", 0, 1_000_000),
        "rate": money("rate", False, 0, 10_000_000),
        "discountPercent": money("discountPercent", True, 0, 100),
        "gstPercent": money("gstPercent", True, 0, 100), "remarks": text_field("remarks", 255)}
RECORD = {"supplierRef": text_field("supplierRef", 80), "quotedOn": date_field("quotedOn", True),
          "validUntil": date_field("validUntil", True),
          "deliveryDays": whole("deliveryDays", 0, 365),
          "paymentTerms": text_field("paymentTerms", 120), "notes": text_field("notes", 3000),
          "lines": nonempty_list("lines", "Enter the supplier’s rate for at least one item.",
                                 LINE)}
DECLINE = {"reason": text_field("reason", 500)}
AWARD = {"indentItemId": uuid_field("indentItemId"),
         "quotationItemId": uuid_field("quotationItemId"), "reason": text_field("reason", 255)}
ORDERS = {"orderDate": date_field("orderDate"),
          "expectedDelivery": date_field("expectedDelivery", True),
          "awards": nonempty_list("awards", "Choose a supplier for at least one item.", AWARD)}
_PRICE = money("unitPrice", False, 0, 10_000_000)
_PRICE.rules = (
    _PRICE.rules[0],
    (lambda v: core_dto.is_number(v) and v > 0,
     "Enter the rate agreed with the supplier; a paid line cannot be at 0."),
    _PRICE.rules[-1])
DIRECT_LINE = {"indentItemId": uuid_field("indentItemId"),
               "qty": whole("qty", 1, 1_000_000, False), "unitPrice": _PRICE,
               "gstPercent": money("gstPercent", True, 0, 100)}
DIRECT = {"supplierId": uuid_field("supplierId"), "orderDate": date_field("orderDate"),
          "expectedDelivery": date_field("expectedDelivery", True),
          "notes": text_field("notes", 2000),
          "lines": nonempty_list("lines", "Pick at least one item to order.", DIRECT_LINE)}
CLOSE = {"reason": text_field("reason", 500)}
CANCEL = {"reason": text_field("reason", 500, False)}
