"""The procedure-inventory DTOs."""

from app.core import dto
from app.core.iso8601 import date_string
from app.common.pipes.validation import is_email, is_india_phone

CATEGORIES = ("Medicine", "Consumable", "Disposable", "Implant", "Instrument", "Suture",
              "Anesthesia")
UNITS = ("pcs", "ml", "mg", "strips", "vials", "sets", "pairs", "rolls", "sachets", "ampoules",
         "units", "g", "kg", "L", "cylinders")
CONSUMABLE_STATUSES = ("In Stock", "Low Stock", "Out of Stock", "Expired", "Near Expiry")
USAGE_TYPES = ("Single Use", "Reusable")
TRANSACTION_TYPES = ("Stock In", "Stock Out", "Adjustment", "Returned", "Procedure Consumption",
                     "Expired Removal")
REFERENCE_TYPES = ("Purchase Order", "Procedure", "Manual", "Audit", "Return")
ORDER_STATUSES = ("Draft", "Ordered", "Partially Received", "Received", "Cancelled")
EQUIPMENT_STATUSES = ("Available", "In Use", "Under Maintenance", "Retired")
SUPPLIER_STATUSES = ("Active", "Inactive")


def _text(key, maximum=None, minimum=0, optional=True):
    if maximum is None:
        rules = ((lambda v: isinstance(v, str), f"{key} must be a string"),)
    else:
        rules = dto.string(key, maximum, minimum)
    return dto.Field(*rules, optional=optional)


def _uuid(key, optional=True):
    return dto.Field(*dto.uuid_value(key), optional=optional)


def _date(key, optional=True):
    return dto.Field(*date_string(key), optional=optional)


def _choice(key, values, optional=True):
    return dto.Field(*dto.one_of(key, values), optional=optional)


def _count(key, minimum=0, optional=True):
    return dto.Field(*dto.integer(key, minimum), optional=optional)


def _amount(key, optional=True):
    return dto.Field(*dto.number(key, 0, None, None), optional=optional)


_ACTIVE = dto.Field(*dto.boolean("isActive"), optional=True)

EQUIPMENT = {
    "name": _text("name", 255, 2, False),
    "category": _text("category", 120, 2, False),
    "code": _text("code", 160),
    "departmentId": _uuid("departmentId"),
    "branchId": _uuid("branchId"),
    "locationLabel": _text("locationLabel", 120),
    "manufacturer": _text("manufacturer", 255),
    "modelNumber": _text("modelNumber", 120),
    "serialNumber": _text("serialNumber", 120),
    "supplierId": _uuid("supplierId"),
    "purchaseDate": _date("purchaseDate"),
    "warrantyExpiryDate": _date("warrantyExpiryDate"),
    "status": _choice("status", EQUIPMENT_STATUSES),
    "maintenanceNotes": _text("maintenanceNotes"),
    "isActive": _ACTIVE,
}
EQUIPMENT_STATUS = {"status": _choice("status", EQUIPMENT_STATUSES, False)}
MAINTENANCE_LOG = {
    "serviceDate": _date("serviceDate", False),
    "vendorName": _text("vendorName", 255),
    "engineerName": _text("engineerName", 255),
    "notes": _text("notes"),
    "nextDueDate": _date("nextDueDate"),
    "statusBefore": _choice("statusBefore", EQUIPMENT_STATUSES, False),
    "statusAfter": _choice("statusAfter", EQUIPMENT_STATUSES, False),
}
CONSUMABLE = {
    "name": _text("name", 255, 2, False),
    "category": _choice("category", CATEGORIES, False),
    "unit": _choice("unit", UNITS, False),
    "code": _text("code", 160),
    "manufacturer": _text("manufacturer", 255),
    "batchNo": _text("batchNo", 120),
    "stockQty": _count("stockQty"),
    "minStockLevel": _count("minStockLevel"),
    "maxStockLevel": _count("maxStockLevel"),
    "reorderLevel": _count("reorderLevel"),
    "purchasePrice": _amount("purchasePrice"),
    "issuePrice": _amount("issuePrice"),
    "expiryDate": _date("expiryDate"),
    "locationLabel": _text("locationLabel", 120),
    "supplierId": _uuid("supplierId"),
    "status": _choice("status", CONSUMABLE_STATUSES),
    "usageType": _choice("usageType", USAGE_TYPES),
    "isActive": _ACTIVE,
}
ADJUSTMENT = {
    "type": _choice("type", TRANSACTION_TYPES, False),
    "quantity": dto.Field((lambda v: dto.is_number(v) and float(v).is_integer(),
                           "quantity must be an integer number")),
    "unitPrice": _amount("unitPrice"),
    "referenceType": _choice("referenceType", REFERENCE_TYPES),
    "referenceId": _text("referenceId", 120),
    "referenceCode": _text("referenceCode", 120),
    "reason": _text("reason", 500),
    "notes": _text("notes"),
}
SUPPLIER = {
    "name": _text("name", 255, 2, False),
    "code": _text("code", 160),
    "contactPerson": _text("contactPerson", 255),
    "phone": dto.Field(
        (is_india_phone, "phone must be a valid 10-digit phone number."),
        (lambda v: isinstance(v, str) and all(c in "+-0123456789" or c.isspace() for c in v),
         "phone must contain digits only."),
        *dto.string("phone", 40), optional=True),
    "email": dto.Field((is_email, "email must be a valid email address."),
                       *dto.string("email", 255), optional=True),
    "address": _text("address"),
    "gstin": _text("gstin", 30),
    "licenseNumber": _text("licenseNumber", 120),
    "status": _choice("status", SUPPLIER_STATUSES),
    "rating": _amount("rating"),
    "paymentTerms": _text("paymentTerms", 120),
    "isActive": _ACTIVE,
}


def _list_of(key, items):
    return dto.Field(
        (lambda v: isinstance(v, list), f"{key} must be an array"),
        (lambda v: v is None or isinstance(v, (list, dict)),
         f"each value in nested property {key} must be either object or array"),
        items=items)


ORDER = {
    "supplierId": _uuid("supplierId", False),
    "orderDate": _date("orderDate", False),
    "expectedDelivery": _date("expectedDelivery"),
    "notes": _text("notes"),
    "items": _list_of("items", {
        "consumableId": _uuid("consumableId", False),
        "qty": _count("qty", 1, False),
        "unitPrice": _amount("unitPrice", False),
        "gstPercent": _amount("gstPercent"),
    }),
}
ORDER_STATUS = {"status": _choice("status", ORDER_STATUSES, False)}
RECEIVE = {
    "receivedDate": _date("receivedDate"),
    "items": _list_of("items", {
        "itemId": _uuid("itemId", False),
        "receivedQty": _count("receivedQty", 0, False),
    }),
}
