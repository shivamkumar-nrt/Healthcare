"""Import-row rules for the medicine template as a file: header spec and row-to-item mapping.

Port of medicine-import.constants.ts, `MEDICINE_IMPORT_HEADER_SPEC` and the `mapImportRowToMedicineDto`
family of PharmacyService.
"""

import math
import re
from datetime import date, datetime, timedelta

from app.common.filters.errors import bad_request
from app.core.pharmacy_importers import (HEADER_SCAN_LIMIT, parse_imported_date,
                                         scalar_text, spreadsheet_date_to_iso)
from app.core.pharmacy_values import round2
from app.modules.pharmacy_medicine_import.dto.pharmacy_medicine_import_register_dto import stock_in_sales_units

CANONICAL = (
    "name", "genericName", "category", "manufacturer", "batchNo", "hsnCode", "schedule", "composition",
    "strength", "packSize", "purchaseUnitLabel", "salesUnitLabel", "unitsPerPurchaseUnit", "mrp",
    "purchasePrice", "sellingPrice", "gstPercent", "stockQty", "warehouseId", "minStockLevel",
    "maxStockLevel", "reorderLevel", "expiryDate", "mfgDate", "rackLocation", "supplierId", "isActive",
    "barcode", "prescriptionRequired", "storageCondition", "sideEffects", "contraindications")
REQUIRED = ("name", "genericName", "category", "manufacturer", "batchNo", "mrp", "purchasePrice",
            "expiryDate")
ALIASES = {
    "name": ["medicineName", "itemName", "item", "productName", "product"],
    "genericName": ["generic", "genericMedicineName"],
    "category": ["type", "medicineType", "itemCategory"],
    "manufacturer": ["company", "manufacturerName", "mfgCompany"],
    "batchNo": ["batch", "batchNumber", "batchCode"],
    "hsnCode": ["hsn", "hsnCode", "hsnCodeNo"],
    "schedule": ["drugSchedule"],
    "composition": ["salt", "saltComposition"],
    "strength": ["power", "doseStrength"],
    "packSize": ["pack", "packing", "packaging"],
    "purchaseUnitLabel": ["purchaseUnit", "purchaseUnitName"],
    "salesUnitLabel": ["salesUnit", "saleUnit", "salesUnitName"],
    "unitsPerPurchaseUnit": ["units", "unit", "unitsPerPack", "packUnits"],
    "mrp": ["maximumRetailPrice"],
    "purchasePrice": ["rate", "purchaseRate", "purRate", "costPrice"],
    "sellingPrice": ["sRate", "saleRate", "salesRate", "sellingRate"],
    "gstPercent": ["gst", "gstRate", "tax", "taxPercent"],
    "stockQty": ["qty", "qtyInStock", "quantity", "stock", "stockQuantity"],
    "warehouseId": ["receivingWarehouseId", "warehouseUuid"],
    "minStockLevel": ["minimumStock", "minimumStockLevel"],
    "maxStockLevel": ["maximumStock", "maximumStockLevel"],
    "reorderLevel": ["reorderQty", "reorderQuantity"],
    "expiryDate": ["expiry", "exp", "expDate", "expiryMonth"],
    "mfgDate": ["date", "mfg", "manufacturingDate", "mfgDate"],
    "rackLocation": ["godown", "rack", "location", "storageLocation"],
    "supplierId": ["supplierUuid", "vendorId", "vendorUuid"],
    "isActive": ["active", "enabled"],
    "barcode": ["code", "itemCode", "productCode"],
    "prescriptionRequired": ["rxRequired", "prescription"],
    "storageCondition": ["storage", "storageConditions"],
    "sideEffects": ["sideEffect"],
    "contraindications": ["contraIndications"],
}


def header_key(value: str) -> str:
    return re.sub(r"[^a-z0-9]", "", value.lower())


_ALIAS_MAP: dict = {}
for _canonical, _values in ALIASES.items():
    _ALIAS_MAP[header_key(_canonical)] = header_key(_canonical)
    for _value in _values:
        _ALIAS_MAP[header_key(_value)] = header_key(_canonical)


def resolve_key(value: str) -> str:
    key = header_key(value)
    return _ALIAS_MAP.get(key, key)


_NAME = resolve_key("name")
_GENERIC = resolve_key("genericName")


class MedicineSpec:
    """MEDICINE_IMPORT_HEADER_SPEC."""

    def resolve_header(self, raw: str) -> str:
        return resolve_key(raw)

    def missing_required(self, resolved: list) -> list:
        missing = []
        for header in REQUIRED:
            key = resolve_key(header)
            if key in resolved or (key == _GENERIC and _NAME in resolved):
                continue
            missing.append(header)
        return missing

    def find_header_row(self, rows: list) -> int:
        canonical = {resolve_key(h) for h in CANONICAL}
        required = {resolve_key(h) for h in REQUIRED}
        best_index, best_score = -1, 0
        for index in range(min(len(rows), HEADER_SCAN_LIMIT)):
            unique = {k for k in (resolve_key(scalar_text(v)) for v in rows[index]) if k}
            recognised = len(unique & canonical)
            required_count = len(unique & required)
            fallback = _NAME in unique
            satisfied = _GENERIC in unique or fallback
            score = recognised * 2 + required_count + (2 if fallback else 0) + (1 if satisfied else 0)
            if score > best_score:
                best_index, best_score = index, score
        return best_index if best_score >= 8 else -1


MEDICINE_SPEC = MedicineSpec()


# ------------------------------------------------------------------ JavaScript's reading of a cell

def truthy(value) -> bool:
    """`value || fallback`: empty text, zero, false and NaN all fall through."""
    if value is None or value is False:
        return False
    if isinstance(value, str):
        return value != ""
    if isinstance(value, (int, float)):
        return value == value and value != 0
    return True


def js_to_number(value) -> float:
    """Number(value) for what a cell can hold."""
    if isinstance(value, bool):
        return 1.0 if value else 0.0
    if isinstance(value, (int, float)):
        return float(value)
    if isinstance(value, str):
        text = value.strip()
        if text == "":
            return 0.0
        if re.fullmatch(r"[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?", text):
            return float(text)
        if re.fullmatch(r"0[xX][0-9a-fA-F]+", text):
            return float(int(text, 16))
        if re.fullmatch(r"0[bB][01]+", text):
            return float(int(text, 2))
        if re.fullmatch(r"0[oO][0-7]+", text):
            return float(int(text, 8))
        if text in ("Infinity", "+Infinity"):
            return math.inf
        if text == "-Infinity":
            return -math.inf
    return math.nan


def _per_unit(pack_price, per_pack) -> float:
    return round2(js_to_number(pack_price) / per_pack)


def to_boolean(value) -> bool:
    return scalar_text(value).strip().lower() in ("true", "1", "yes", "y")


# ------------------------------------------------------------------ dates

def _excel_date(serial: float) -> str | None:
    """SSF.parse_date_code, as `YYYY-MM-DD`."""
    if serial < 0:
        return None
    whole = math.floor(serial)
    if whole == 0:
        return "1900-01-00"
    if whole == 60:
        return "1900-02-29"
    day = date(1899, 12, 31) + timedelta(days=whole) if whole < 60 else \
        date(1899, 12, 30) + timedelta(days=whole)
    return f"{day.year:04d}-{day.month:02d}-{day.day:02d}"


def _loose_date(text: str) -> str | None:
    """The tail of `new Date(text)` for the spellings people type."""
    for pattern in ("%Y/%m/%d", "%b %d, %Y", "%B %d, %Y", "%b %d %Y", "%B %d %Y", "%a %b %d %Y",
                    "%d %B %Y", "%d %b %Y"):
        try:
            parsed = datetime.strptime(text, pattern)
        except ValueError:
            continue
        return f"{parsed.year:04d}-{parsed.month:02d}-{parsed.day:02d}"
    return None


def normalise_date(value) -> str:
    """normalizeImportDateValue."""
    if value is None or value == "":
        return ""
    if isinstance(value, (datetime, date)):
        return spreadsheet_date_to_iso(value)
    if isinstance(value, (int, float)) and not isinstance(value, bool):
        parsed = _excel_date(float(value))
        if parsed:
            return parsed
    text = scalar_text(value).strip()
    if not text:
        return ""
    iso = re.match(r"^(\d{4})-(\d{2})-(\d{2})", text)
    if iso:
        return f"{iso[1]}-{iso[2]}-{iso[3]}"
    if re.fullmatch(r"\d{1,2}[/.-]\d{1,2}[/.-](\d{2}|\d{4})", text) \
            or re.fullmatch(r"\d{1,2}[\s/-]+[A-Za-z]{3,9}[\s,/-]+\d{2,4}", text):
        parsed = parse_imported_date(text)
        if not parsed:
            raise bad_request(f'Date "{text}" is not a valid date — use DD/MM/YYYY or YYYY-MM-DD.')
        return parsed
    month_year = re.fullmatch(r"(\d{1,2})/(\d{2}|\d{4})", text)
    if month_year:
        month, raw_year = int(month_year[1]), int(month_year[2])
        year = 2000 + raw_year if raw_year < 100 else raw_year
        # new Date(year, month, 0): day 0 of the month after `month - 1`, rolling over.
        carried = year + month // 12
        first = date(carried, month % 12 + 1, 1)
        last = first - timedelta(days=1)
        return f"{last.year:04d}-{last.month:02d}-{last.day:02d}"
    return _loose_date(text) or text


# ------------------------------------------------------------------ the row

def row_to_medicine(row: dict) -> dict:
    """mapImportRowToMedicineDto; a field JavaScript would leave undefined is left out."""
    values = {}
    for key, value in row.items():
        values[resolve_key(key)] = value

    def get(key):
        return values.get(resolve_key(key), "")

    name = scalar_text(get("name"))
    units = js_to_number(get("unitsPerPurchaseUnit") if truthy(get("unitsPerPurchaseUnit")) else 1)
    is_active = get("isActive")
    truncated = math.trunc(units) if math.isfinite(units) else units
    per_pack = max(1, truncated if truthy(truncated) else 1)
    stock = stock_in_sales_units(get("stockQty") if truthy(get("stockQty")) else 0, per_pack)
    if "error" in stock:
        raise bad_request(f"{name}: {stock['error']}")

    def cell_str(key, fallback=""):
        value = get(key)
        return scalar_text(value if truthy(value) else fallback)

    def number(key):
        value = get(key)
        return js_to_number(value if truthy(value) else 0)

    purchase_label = get("purchaseUnitLabel")
    dto = {
        "name": name,
        "genericName": scalar_text(get("genericName") if truthy(get("genericName")) else name),
        "category": scalar_text(get("category")),
        "manufacturer": scalar_text(get("manufacturer")),
        "batchNo": scalar_text(get("batchNo")),
        "hsnCode": cell_str("hsnCode", "3004"),
        "schedule": cell_str("schedule", "OTC"),
        "composition": cell_str("composition"),
        "strength": cell_str("strength"),
        "packSize": cell_str("packSize"),
        "purchaseUnitLabel": scalar_text(purchase_label if truthy(purchase_label)
                                         else ("strip" if units > 1 else "unit")),
        "salesUnitLabel": cell_str("salesUnitLabel", "unit"),
        "unitsPerPurchaseUnit": units,
        "mrp": _per_unit(get("mrp"), per_pack),
        "purchasePrice": _per_unit(get("purchasePrice"), per_pack),
        "sellingPrice": _per_unit(get("mrp"), per_pack),
        "gstPercent": number("gstPercent"),
        "stockQty": stock["qty"],
        "minStockLevel": number("minStockLevel"),
        "maxStockLevel": number("maxStockLevel"),
        "reorderLevel": number("reorderLevel"),
        "expiryDate": normalise_date(get("expiryDate")),
        "rackLocation": cell_str("rackLocation"),
        "isActive": True if is_active == "" else to_boolean(is_active),
        "barcode": cell_str("barcode"),
        "prescriptionRequired": to_boolean(get("prescriptionRequired")),
        "storageCondition": cell_str("storageCondition"),
        "sideEffects": cell_str("sideEffects"),
        "contraindications": cell_str("contraindications"),
    }
    optional = {
        "warehouseId": cell_str("warehouseId").strip(),
        "mfgDate": normalise_date(get("mfgDate")),
        "supplierId": cell_str("supplierId").strip(),
    }
    return dto | {k: v for k, v in optional.items() if v}
