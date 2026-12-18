"""Batch request validation schemas."""

from app.core.dto import Field, boolean, integer, number, one_of, string, uuid_value
from app.core.iso8601 import date_string
from app.modules.pharmacy_core_batches.entity.pharmacy_core_batches_entity import BUCKETS, STATUSES


def _opt(rules) -> Field:
    return Field(*rules, optional=True)


def _text(key: str, maximum: int) -> Field:
    return _opt(string(key, maximum))


def _id(key: str) -> Field:
    return _opt(uuid_value(key))


def _money(key: str) -> Field:
    return _opt(number(key, 0, decimals=None))


LIST_QUERY = {"pharmacyId": _id("pharmacyId"), "warehouseId": _id("warehouseId"),
              "status": _opt(one_of("status", STATUSES)),
              "sellableOnly": _opt(boolean("sellableOnly"))}
REGISTER_NUMBERS = ("gstPercent", "conversionMin", "conversionMax", "dumpDays", "limit", "page")
REGISTER_FLAGS = ("negativeStock", "narcotic", "withStockOnly")
REGISTER_QUERY = {
    "search": _text("search", 120), "medicineId": _id("medicineId"),
    "category": _text("category", 120), "supplierId": _id("supplierId"),
    "branchId": _id("branchId"), "manufacturer": _text("manufacturer", 160),
    "gstPercent": _money("gstPercent"), "unit": _text("unit", 60),
    "conversionMin": _money("conversionMin"), "conversionMax": _money("conversionMax"),
    "negativeStock": _opt(boolean("negativeStock")), "dumpDays": _opt(integer("dumpDays", 1)),
    "schedule": _text("schedule", 20), "rack": _text("rack", 120),
    "itemCategory": _text("itemCategory", 80), "narcotic": _opt(boolean("narcotic")),
    "pharmacyId": _id("pharmacyId"), "warehouseId": _id("warehouseId"),
    "status": _opt(one_of("status", STATUSES)), "bucket": _opt(one_of("bucket", BUCKETS)),
    "withStockOnly": _opt(boolean("withStockOnly")), "limit": _opt(integer("limit", 1)),
    "page": _opt(integer("page", 1)),
}
CREATE = {
    "batchNo": Field(*string("batchNo", 120)),
    "expiryDate": Field(*date_string("expiryDate")),
    "mfgDate": _opt(date_string("mfgDate")),
    "openingQty": _opt(integer("openingQty", 0)),
    "mrp": _money("mrp"), "purchasePrice": _money("purchasePrice"),
    "sellingPrice": _money("sellingPrice"), "supplierId": _id("supplierId"),
    "supplierInvoiceNo": _text("supplierInvoiceNo", 120), "warehouseId": _id("warehouseId"),
    "pharmacyId": _id("pharmacyId"), "notes": _text("notes", 500),
}
UPDATE = {
    "expiryDate": _opt(date_string("expiryDate")), "mfgDate": _opt(date_string("mfgDate")),
    "mrp": _money("mrp"), "purchasePrice": _money("purchasePrice"),
    "sellingPrice": _money("sellingPrice"), "status": _opt(one_of("status", STATUSES)),
    "notes": _text("notes", 500),
}
FEFO = {"qty": Field(*integer("qty", 1)), "courseDuration": _text("courseDuration", 60),
        "pharmacyId": _id("pharmacyId"), "warehouseId": _id("warehouseId")}
INSIGHT = {"patientId": _id("patientId")}
PICKING = {"pharmacyId": _id("pharmacyId"), "branchId": _id("branchId"),
           "warehouseId": _id("warehouseId"), "withinDays": _opt(integer("withinDays", 1, 730))}
