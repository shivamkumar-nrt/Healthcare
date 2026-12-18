"""Request validation schemas for the biomedical equipment register and contracts."""

from app.core import biomedical as bme
from app.core.biomedical_rules import (
    CONTRACT_FILTERS, CONTRACT_TYPES, CRITICALITIES, EQUIPMENT_STATUSES, MANUAL_STATUSES)
from app.core.dto import Field, integer, number, one_of, string, uuid_value
from app.core.jsnum import to_number


def _text(key: str, maximum: int) -> Field:
    return Field(*string(key, maximum), optional=True)


def _id(key: str) -> Field:
    return Field(*uuid_value(key), optional=True)


def _day(key: str) -> Field:
    return Field(*bme.date_strict(key), optional=True)


def _cost(key: str) -> Field:
    return Field(*number(key, 0, 999_999_999_999), optional=True)


# The page and limit the list queries inherit; they report after a query's own fields.
PAGING = {
    "page": Field(*integer("page", 1), optional=True),
    "limit": Field(*integer("limit", 1, 100), optional=True),
}
PAGING_CHANGES = {"page": to_number, "limit": to_number}
LIST_QUERY = {
    "branchId": _id("branchId"), "categoryId": _id("categoryId"), "wardId": _id("wardId"),
    "status": Field(*one_of("status", EQUIPMENT_STATUSES), optional=True),
    "criticality": Field(*one_of("criticality", CRITICALITIES), optional=True),
    "search": Field(*string("search", 100), optional=True), **PAGING,
}
LIST_CHANGES = {"branchId": bme.empty_to_undefined, "categoryId": bme.empty_to_undefined,
                "wardId": bme.empty_to_undefined, "status": bme.empty_to_undefined,
                "criticality": bme.empty_to_undefined, "search": bme.trim, **PAGING_CHANGES}
LOCATION_QUERY = {"branchId": Field(*uuid_value("branchId"))}
EQUIPMENT = {
    "branchId": Field(*uuid_value("branchId")),
    "name": Field(*string("name", 200, 2)),
    "categoryId": Field(*uuid_value("categoryId")),
    "make": _text("make", 120), "model": _text("model", 120),
    "serialNumber": _text("serialNumber", 120),
    "departmentId": _id("departmentId"), "wardId": _id("wardId"), "roomId": _id("roomId"),
    "locationNote": _text("locationNote", 200),
    "criticality": Field(*one_of("criticality", CRITICALITIES)),
    "purchaseDate": _day("purchaseDate"), "purchaseCost": _cost("purchaseCost"),
    "installationDate": _day("installationDate"),
    "supplierVendorId": _id("supplierVendorId"), "notes": _text("notes", 1000),
}
NULLABLE = ("make", "model", "serialNumber", "departmentId", "wardId", "roomId", "locationNote",
            "purchaseDate", "installationDate", "supplierVendorId", "notes")
EQUIPMENT_CHANGES = {"name": bme.trim, **{key: bme.empty_to_null for key in NULLABLE}}
STATUS_BODY = {"status": Field(*one_of("status", MANUAL_STATUSES))}
REASON = {"reason": Field(*string("reason", 500, 3))}
REASON_CHANGES = {"reason": bme.trim}
IMPORT = {
    "assetIds": Field(*bme.uuids_each("assetIds", 1, 200)),
    "branchId": Field(*uuid_value("branchId")),
    "categoryId": Field(*uuid_value("categoryId")),
}
CONTRACT_QUERY = {
    "equipmentId": _id("equipmentId"), "branchId": _id("branchId"),
    "state": Field(*one_of("state", CONTRACT_FILTERS), optional=True), **PAGING,
}
CONTRACT_QUERY_CHANGES = {"equipmentId": bme.empty_to_undefined, "branchId": bme.empty_to_undefined,
                          "state": bme.empty_to_undefined, **PAGING_CHANGES}
UPDATE_CONTRACT = {
    "vendorId": _id("vendorId"),
    "contractType": Field(*one_of("contractType", CONTRACT_TYPES)),
    "contractNumber": _text("contractNumber", 80),
    "startDate": Field(*bme.date_strict("startDate")),
    "endDate": Field(*bme.date_strict("endDate")),
    "contractValue": _cost("contractValue"),
    "visitsPerYear": Field(*integer("visitsPerYear", 0, 52), optional=True),
    "terms": _text("terms", 2000), "documentFileId": _id("documentFileId"),
}
CREATE_CONTRACT = {"equipmentId": Field(*uuid_value("equipmentId")), **UPDATE_CONTRACT}
CONTRACT_CHANGES = {key: bme.empty_to_null for key in (
    "vendorId", "contractNumber", "terms", "documentFileId")}
