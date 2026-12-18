"""Import-row rules for the stock register a pharmacy brings with it (pharmacy.stock-register-import.ts).

One batch per line, priced per pack. Pure: the service resolves the supplier and posts.
"""

import math
import re
from calendar import monthrange

from app.core.pharmacy_importers import (HEADER_SCAN_LIMIT, build_alias_index, cell_text, js_number,
                                         normalise_header, parse_imported_amount, parse_imported_date,
                                         parse_imported_expiry, read_aliased_row)
from app.core.pharmacy_values import js_round

ALIASES = {
    "name": ["Product Name (without pack)", "Product Name", "Item Name"],
    "hsnCode": ["HSN", "HSN Code"],
    "gstRate": ["GST", "GST Rate", "GST %"],
    "packSize": ["Pack Size", "Pack", "Packing"],
    "unit": ["Unit"],
    "currentStock": ["Current Stock", "Closing Stock"],
    "mrp": ["M.R.P.", "MRP"],
    "purchasePrice": ["Purchase Price", "Purchase Rate"],
    "salesPrice": ["Sales Price", "Sale Price", "Selling Price"],
    "company": ["Company"],
    "manufacturer": ["Manufacturer"],
    "batch": ["Batch", "Batch No"],
    "mfgDate": ["MFG", "Mfg Date"],
    "expiry": ["EXP", "Expiry", "Expiry Date"],
    "supplier": ["Supplier"],
    "invoiceNo": ["Inv.No", "Invoice No"],
    "invoiceDate": ["Inv.Date", "Invoice Date"],
}
REQUIRED = ("name", "packSize", "unit", "currentStock", "mrp", "purchasePrice", "batch", "expiry")
INDEX = build_alias_index(ALIASES)

STRIP_UNITS = {"STRI", "STRIP", "STRIPS", "TAB", "TABS", "TABLET", "CAP", "CAPS", "CAPSULE"}
WHOLE_PACK_LABELS = {"PCS": "Piece", "PC": "Piece", "UNIT": "Unit", "BOTT": "Bottle",
                     "BOTTLE": "Bottle", "BOX": "Box", "TUBE": "Tube"}


class RegisterSpec:
    """STOCK_REGISTER_HEADER_SPEC."""

    def resolve_header(self, raw: str) -> str:
        normalised = normalise_header(raw)
        return INDEX.get(normalised, normalised)

    def missing_required(self, resolved: list) -> list:
        return [key for key in REQUIRED if key not in resolved]

    def find_header_row(self, rows: list) -> int:
        """Every required column on one row, or it is not this format."""
        for index in range(min(len(rows), HEADER_SCAN_LIMIT)):
            found = {INDEX.get(normalise_header(cell)) for cell in rows[index]}
            if all(key in found for key in REQUIRED):
                return index
        return -1


REGISTER_SPEC = RegisterSpec()


def _clean(value) -> str:
    return re.sub(r"\s+", " ", cell_text(value)).strip()


def _round2(value: float) -> float:
    return js_round(value * 100) / 100


def units_in_strip(pack_size: str) -> int | None:
    match = re.fullmatch(r"1\s*[*xX]\s*([0-9]+)", pack_size) \
        or re.fullmatch(r"(?i:PCK)-([0-9]+)", pack_size) \
        or re.fullmatch(r"([0-9]+)\s*(?i:TAB|TABS|CAP|CAPS)\.?", pack_size)
    units = int(match[1]) if match else 0
    return units if units > 0 else None


def stock_in_sales_units(raw, units_per_pack) -> dict:
    """`strips.loose` as sales units: `{"qty": n}` or `{"error": text}`."""
    if isinstance(raw, (int, float)) and not isinstance(raw, bool):
        text = js_number(float(f"{raw:.4f}")) if math.isfinite(raw) else str(raw)
    else:
        text = cell_text(raw).strip()
    match = re.fullmatch(r"([0-9]+)(?:\.([0-9]+))?", text)
    if not match:
        return {"error": f'Current stock "{text}" is not a quantity.'}
    packs = int(match[1])
    loose = int(match[2]) if match[2] else 0
    if units_per_pack == 1:
        if loose:
            return {"error": f"Current stock {text} has a fraction, but this item is sold whole."}
        return {"qty": packs}
    if loose >= units_per_pack:
        return {"error": f"Current stock {text} reads as {packs} strips + {loose} loose, but a strip"
                         f" holds {units_per_pack}."}
    return {"qty": int(packs * units_per_pack + loose)}


def expiry_at_month_end(raw) -> str | None:
    parsed = parse_imported_expiry(raw)
    if not parsed:
        return None
    year, month = (int(p) for p in parsed.split("-")[:2])
    return f"{year}-{month:02d}-{monthrange(year, month)[1]:02d}"


def classify_by_hsn(hsn_code: str) -> tuple[str, str]:
    if re.match(r"^(3005|3006|9018|9019|9021|4014|4015)", hsn_code):
        return "Surgical & Consumables", "Consumable"
    if hsn_code.startswith("30"):
        return "Allopathic Medicine", "Rx medicine"
    if hsn_code.startswith(("33", "34")):
        return "Cosmeceutical", "Cosmeceutical"
    return "General", "OTC"


def _gst_percent(raw) -> float | None:
    value = parse_imported_amount(raw)
    if value is None or value < 0:
        return None
    return _round2(value * 100 if 0 < value < 1 else value)


def row_to_medicine(row: dict) -> dict:
    """stockRegisterRowToMedicine: `{"kind": ignore | skip | error | medicine, ...}`."""
    cells = read_aliased_row(row, INDEX)
    name = _clean(cells.get("name"))
    batch_no = _clean(cells.get("batch"))
    if not name and not batch_no:
        return {"kind": "ignore"}
    if not name:
        return {"kind": "error", "message": f"Batch {batch_no} has no product name."}
    hsn_code = _clean(cells.get("hsnCode"))
    if hsn_code.startswith("99"):
        return {"kind": "skip", "reason": f"{name}: HSN {hsn_code} is a service code (SAC), not stock."}
    raw_stock = parse_imported_amount(cells.get("currentStock"))
    if raw_stock is not None and raw_stock < 0:
        return {"kind": "skip", "reason": (
            f"{name} batch {batch_no}: stock {js_number(raw_stock)} is negative — a batch cannot open"
            " below zero. Correct it with a stock adjustment if the shelf really holds it.")}
    if not batch_no:
        return {"kind": "error", "message": f"{name} has no batch number."}

    pack_size = _clean(cells.get("packSize"))
    unit_code = re.sub(r"\.$", "", _clean(cells.get("unit")).upper())
    strip_units = units_in_strip(pack_size) if unit_code in STRIP_UNITS else None
    per_pack = strip_units or 1
    current = cells.get("currentStock")
    stock = stock_in_sales_units(0 if current in ("", None) else current, per_pack)
    if "error" in stock:
        return {"kind": "error", "message": stock["error"]}

    expiry_text = _clean(cells.get("expiry"))
    expiry = expiry_at_month_end(expiry_text)
    if not expiry:
        return {"kind": "error", "message":
                f'Expiry "{expiry_text}" is not a date — use 01-Oct-27, 10/27 or 2027-10-31.'}
    mfg_text = _clean(cells.get("mfgDate"))
    mfg = None
    if re.sub(r"[-\s/]", "", mfg_text):
        mfg = parse_imported_date(mfg_text)
        if not mfg:
            return {"kind": "error", "message": f'MFG "{mfg_text}" is not a date.'}

    mrp_pack = parse_imported_amount(cells.get("mrp"))
    purchase_pack = parse_imported_amount(cells.get("purchasePrice"))
    if mrp_pack is None or mrp_pack <= 0:
        return {"kind": "error", "message": f"{name}: MRP is missing."}
    if purchase_pack is None or purchase_pack < 0:
        return {"kind": "error", "message": f"{name}: purchase price is missing."}
    gst = _gst_percent(cells.get("gstRate"))
    if gst is None:
        return {"kind": "error", "message": f"{name}: GST rate is missing."}
    manufacturer = _clean(cells.get("manufacturer")) or _clean(cells.get("company"))
    if not manufacturer:
        return {"kind": "error", "message": f"{name}: company is missing."}

    def per_unit(pack_price):
        return _round2(pack_price / per_pack)

    capsule = bool(re.match(r"^CAP", unit_code)) or bool(
        re.search(r"\b(CAP|CAPS|CAPSULES?|SOFTGEL)\b", name))
    sales_unit = ("Capsule" if capsule else "Tablet") if strip_units else \
        WHOLE_PACK_LABELS.get(unit_code, "Unit")
    category, item_category = classify_by_hsn(hsn_code)
    dto = {
        "name": name, "genericName": name, "category": category, "itemCategory": item_category,
        "manufacturer": manufacturer, "batchNo": batch_no, "packSize": pack_size,
        "purchaseUnitLabel": "Strip" if strip_units else sales_unit, "salesUnitLabel": sales_unit,
        "unitsPerPurchaseUnit": per_pack, "looseSaleAllowed": per_pack > 1,
        "mrp": per_unit(mrp_pack), "purchasePrice": per_unit(purchase_pack),
        "sellingPrice": per_unit(mrp_pack), "gstPercent": gst, "stockQty": stock["qty"],
        "expiryDate": expiry, "isActive": True,
    }
    if hsn_code:
        dto["hsnCode"] = hsn_code
    if strip_units:
        dto["dosageForm"] = sales_unit
    if mfg:
        dto["mfgDate"] = mfg
    supplier = _clean(cells.get("supplier")) or None
    invoice_no, invoice_date = _clean(cells.get("invoiceNo")), _clean(cells.get("invoiceDate"))
    provenance = " · ".join(p for p in (supplier, invoice_no and f"inv {invoice_no}",
                                        invoice_date and f"dt {invoice_date}") if p)
    return {"kind": "medicine", "dto": dto, "supplierName": supplier, "provenance": provenance}
