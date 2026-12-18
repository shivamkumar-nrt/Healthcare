"""Request validation schema for medicines."""

from app.core.dto import Field, boolean, integer, number, one_of, string, uuid_value
from app.core.iso8601 import date_string


def _text(key: str, maximum: int | None = None, optional: bool = True, minimum: int = 0) -> Field:
    rules = string(key, maximum, minimum) if maximum else (
        (lambda v: isinstance(v, str), f"{key} must be a string"),)
    return Field(*rules, optional=optional)


def _number(key: str, high=None, decimals=None) -> Field:
    return Field(*number(key, 0, high, decimals), optional=True)


def _whole(key: str, low: int | None = None) -> Field:
    if low is None:
        rules = ((lambda v: isinstance(v, (int, float)) and not isinstance(v, bool)
                  and float(v).is_integer(), f"{key} must be an integer number"),)
    else:
        rules = integer(key, low)
    return Field(*rules, optional=True)


def _flag(key: str) -> Field:
    return Field(*boolean(key), optional=True)


def id_field(key: str) -> Field:
    return Field(*uuid_value(key), optional=True)


MEDICINE = {
    "name": Field(*string("name", 255, 2)),
    "genericName": _text("genericName", 255),
    "category": _text("category", 80),
    "manufacturer": _text("manufacturer", 255, optional=False),
    "batchNo": _text("batchNo", 120),
    "hsnCode": _text("hsnCode", 20),
    "schedule": _text("schedule", 20),
    "composition": _text("composition"),
    "strength": _text("strength", 80),
    "packSize": _text("packSize", 120),
    "caseUnitLabel": _text("caseUnitLabel", 40),
    "purchaseUnitsPerCase": _whole("purchaseUnitsPerCase", 1),
    "purchaseUnitLabel": _text("purchaseUnitLabel", 40),
    "salesUnitLabel": _text("salesUnitLabel", 40),
    "unitsPerPurchaseUnit": _whole("unitsPerPurchaseUnit", 1),
    **{k: _number(k) for k in ("mrp", "purchasePrice", "sellingPrice", "gstPercent")},
    "stockQty": _whole("stockQty"),
    "warehouseId": id_field("warehouseId"),
    "pharmacyId": id_field("pharmacyId"),
    **{k: _whole(k) for k in ("minStockLevel", "maxStockLevel", "reorderLevel")},
    "dosageForm": _text("dosageForm", 60),
    "therapeuticClass": _text("therapeuticClass", 255),
    "marketer": _text("marketer", 255),
    **{k: id_field(k) for k in ("brandId", "subCategoryId", "saltGroupId", "substituteGroupId")},
    "isAntibiotic": _flag("isAntibiotic"),
    "isHighRisk": _flag("isHighRisk"),
    "ptr": _number("ptr", decimals=2),
    "pts": _number("pts", decimals=2),
    "taxType": Field(*one_of("taxType", ("Inclusive", "Exclusive")), optional=True),
    "reorderQuantity": _whole("reorderQuantity", 0),
    "isNarcotic": _flag("isNarcotic"),
    "isRefrigerated": _flag("isRefrigerated"),
    "looseSaleAllowed": _flag("looseSaleAllowed"),
    "discountCapPercent": _number("discountCapPercent", 100, 2),
    "itemCategory": _text("itemCategory", 30),
    "expiryDate": Field(*date_string("expiryDate"), optional=True),
    "mfgDate": Field(*date_string("mfgDate"), optional=True),
    "rackLocation": _text("rackLocation", 80),
    "supplierId": id_field("supplierId"),
    "isActive": _flag("isActive"),
    "barcode": _text("barcode", 120),
    "prescriptionRequired": _flag("prescriptionRequired"),
    "storageCondition": _text("storageCondition", 255),
    "sideEffects": _text("sideEffects"),
    "contraindications": _text("contraindications"),
}
