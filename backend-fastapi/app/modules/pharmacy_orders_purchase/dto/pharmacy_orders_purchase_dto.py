"""Purchase order request validation schemas."""

from app.core.dto import Field, uuid_list
from app.core.pharmacy_http import (
    date_field,
    flag,
    list_of,
    money,
    text_field,
    uuid_field,
    whole,
)

CHARGED = ("Rate must be more than zero for a charged quantity. Goods supplied free go in the free"
           " quantity, not at rate 0.")


def _is_number(value) -> bool:
    return isinstance(value, (int, float)) and not isinstance(value, bool)


# @IsNumber() @IsPositive({ message }), reported bottom-up.
_RATE = (
    (lambda v: _is_number(v) and v > 0, CHARGED),
    (_is_number, "unitPrice must be a number conforming to the specified constraints"),
)

ORDER_ITEM = {
    "medicineId": uuid_field("medicineId"), "qty": whole("qty", 1, optional=False),
    "unitPrice": money("unitPrice", optional=False, decimals=None),
    "gstPercent": money("gstPercent", decimals=None), "freeQty": whole("freeQty", 0),
}
ORDER = {
    "supplierId": uuid_field("supplierId"), "orderDate": date_field("orderDate"),
    "expectedDelivery": date_field("expectedDelivery", True),
    "items": list_of("items", ORDER_ITEM), "notes": text_field("notes", 3000),
}
RECEIVE_ITEM = {
    "itemId": uuid_field("itemId"), "receivedQty": whole("receivedQty", 1, optional=False),
    "unitPrice": Field(*_RATE, optional=True), "batchNo": text_field("batchNo", 120),
    "expiryDate": date_field("expiryDate", True), "mfgDate": date_field("mfgDate", True),
    "mrp": money("mrp", decimals=None), "sellingPrice": money("sellingPrice", decimals=None),
    "freeQty": whole("freeQty", 0),
}
RECEIVE = {
    "items": list_of("items", RECEIVE_ITEM), "receivedDate": date_field("receivedDate", True),
    "warehouseId": uuid_field("warehouseId", True), "pharmacyId": uuid_field("pharmacyId", True),
    "supplierInvoiceNo": text_field("supplierInvoiceNo", 120),
    "supplierInvoiceDate": date_field("supplierInvoiceDate", True),
    "notes": text_field("notes", 3000),
}
DIRECT_LINE = {
    "medicineId": uuid_field("medicineId"), "batchNo": text_field("batchNo", 120, False),
    "expiryDate": date_field("expiryDate"), "mfgDate": date_field("mfgDate", True),
    "qty": whole("qty", 0, optional=False), "freeQty": whole("freeQty", 0),
    "unitPrice": Field(*_RATE),
    "mrp": money("mrp", decimals=None), "amount": money("amount", decimals=None),
    "billRate": money("billRate", decimals=None),
    "discountPercent": money("discountPercent", high=100, decimals=None),
    "schemePercent": money("schemePercent", high=100, decimals=None),
    "sellingPrice": money("sellingPrice", decimals=None),
}
DIRECT = {
    "supplierId": uuid_field("supplierId", True),
    "supplierInvoiceNo": text_field("supplierInvoiceNo", 120),
    "supplierInvoiceDate": date_field("supplierInvoiceDate", True),
    "cashDiscountPercent": money("cashDiscountPercent", high=100, decimals=None),
    "receivedDate": date_field("receivedDate", True),
    "warehouseId": uuid_field("warehouseId", True), "pharmacyId": uuid_field("pharmacyId", True),
    "items": list_of("items", DIRECT_LINE, minimum=1), "notes": text_field("notes", 2000),
}
REORDER = {
    "windowDays": whole("windowDays", 1, 365), "leadTimeDays": whole("leadTimeDays", 0, 120),
    "coverDays": whole("coverDays", 0, 365), "asOf": date_field("asOf", True),
    "groupBySupplier": flag("groupBySupplier"),
}
DRAFT = {
    "medicineIds": Field(*uuid_list("medicineIds", 500), optional=True),
    "orderDate": date_field("orderDate", True), "windowDays": whole("windowDays", 1, 365),
    "leadTimeDays": whole("leadTimeDays", 0, 180), "coverDays": whole("coverDays", 1, 365),
    "notes": text_field("notes", 500),
}
