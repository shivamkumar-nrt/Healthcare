"""Reading files somebody else's software wrote (pharmacy.importers.ts, pharmacy.import-specs.ts).

Each importer carries an alias table so `Party Name`, `Supplier` and `Vendor Name` all mean one
column. These are the pure parts; the services do the database work.
"""

import calendar
import csv
import io
import re
from datetime import date, datetime

import openpyxl

from app.common.filters.errors import bad_request

SUPPORTED_EXTENSIONS = ("csv", "xlsx", "xls")
HEADER_SCAN_LIMIT = 25


class ImportRow(dict):
    """A record keyed by the file's own headers; `number` is its 1-based spreadsheet row."""

    number: int = 0


# ------------------------------------------------------------------ cells and dates

def cell_text(value) -> str:
    """A cell as text: anything that is not a scalar reads as empty."""
    if isinstance(value, bool):
        return "true" if value else "false"
    if isinstance(value, str):
        return value
    if isinstance(value, (int, float)):
        return js_number(value)
    if isinstance(value, (datetime, date)):
        return spreadsheet_date_to_iso(value)
    return ""


def js_number(value) -> str:
    if isinstance(value, float) and value.is_integer() and abs(value) < 1e21:
        return str(int(value))
    return str(value)


def spreadsheet_date_to_iso(value) -> str:
    """The calendar day of a date cell; a time within half an hour before midnight is the next day."""
    if isinstance(value, datetime):
        day = value.date()
        if value.hour == 23 and value.minute >= 30:
            day = date.fromordinal(day.toordinal() + 1)
    else:
        day = value
    return f"{day.year:04d}-{day.month:02d}-{day.day:02d}"


def scalar_text(value) -> str:
    """scalarToString: strings, numbers and booleans only."""
    if isinstance(value, (datetime, date)):
        return ""
    return cell_text(value)


def normalise_header(value) -> str:
    return re.sub(r"[^a-z0-9]", "", cell_text(value).lower())


def build_alias_index(aliases: dict) -> dict:
    index = {}
    for canonical, variants in aliases.items():
        index[normalise_header(canonical)] = canonical
        for variant in variants:
            index[normalise_header(variant)] = canonical
    return index


def read_aliased_row(row: dict, index: dict) -> dict:
    mapped = {}
    for header, value in row.items():
        canonical = index.get(normalise_header(header))
        if canonical is not None and mapped.get(canonical) is None:
            mapped[canonical] = value
    return mapped


def parse_imported_amount(value):
    """`1,240.50`, `₹1240.50`, `(120)`; None when it cannot be read."""
    if value is None or value == "":
        return None
    if isinstance(value, bool):
        return None
    if isinstance(value, (int, float)):
        return float(value) if abs(float(value)) != float("inf") else None
    text = cell_text(value).strip()
    negative = bool(re.fullmatch(r"\(.*\)", text)) or text.startswith("-")
    digits = re.sub(r"[^0-9.]", "", text)
    if not digits:
        return None
    try:
        amount = float(digits)
    except ValueError:
        return None
    return -amount if negative else amount


_MONTHS = ("jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec")


def _month_from_name(raw: str):
    prefix = raw[:3].lower()
    return _MONTHS.index(prefix) + 1 if prefix in _MONTHS else None


def _expand_year(raw: str) -> int:
    return 2000 + int(raw) if len(raw) == 2 else int(raw)


def _calendar_date(year: int, month: int, day: int):
    if year < 1900 or year > 2999 or month < 1 or month > 12:
        return None
    if day < 1 or day > calendar.monthrange(year, month)[1]:
        return None
    return f"{year}-{month:02d}-{day:02d}"


def parse_imported_expiry(value):
    """`10/2027`, `10-27`, `Oct 2027` read as the last day of the month; else a full date."""
    text = cell_text(value).strip()
    if not text:
        return None
    match = re.fullmatch(r"(\d{1,2})[/-](\d{2}|\d{4})", text) \
        or re.fullmatch(r"([A-Za-z]{3,9})[\s/-]+(\d{2}|\d{4})", text)
    if match:
        month = int(match[1]) if match[1].isdigit() else _month_from_name(match[1])
        if month is None or month < 1 or month > 12:
            return None
        year = _expand_year(match[2])
        # JS Date.UTC wraps years below 100; a year this small cannot reach here (2 digits -> 20xx).
        return f"{year}-{month:02d}-{calendar.monthrange(year, month)[1]}"
    return parse_imported_date(text)


def parse_imported_date(value):
    """A full date read day-first (the Indian way); None for anything that is not a real day."""
    text = cell_text(value).strip()
    if not text:
        return None
    m = re.fullmatch(r"(\d{4})-(\d{1,2})-(\d{1,2})(?:[T\s].*)?", text, re.S)
    if m:
        return _calendar_date(int(m[1]), int(m[2]), int(m[3]))
    m = re.fullmatch(r"(\d{4})[/.](\d{1,2})[/.](\d{1,2})", text)
    if m:
        return _calendar_date(int(m[1]), int(m[2]), int(m[3]))
    m = re.fullmatch(r"(\d{1,2})[/.-](\d{1,2})[/.-](\d{2}|\d{4})", text)
    if m:
        return _calendar_date(_expand_year(m[3]), int(m[2]), int(m[1]))
    m = re.fullmatch(r"(\d{1,2})[\s/-]+([A-Za-z]{3,9})[\s,/-]+(\d{2}|\d{4})", text)
    if m:
        month = _month_from_name(m[2])
        return None if month is None else _calendar_date(_expand_year(m[3]), month, int(m[1]))
    return None


def imported_optional_date(value, label: str, parse=parse_imported_date):
    """Blank is None; a value that cannot be read refuses the row."""
    text = cell_text(value).strip()
    if not text:
        return None
    parsed = parse(value)
    if not parsed:
        raise bad_request(f'{label} "{text}" is not a valid date — use DD/MM/YYYY or YYYY-MM-DD.')
    return parsed


def nullable_trimmed(value):
    return scalar_text(value).strip() or None


# ------------------------------------------------------------------ alias tables

SUPPLIER_ALIASES = {
    "name": ["supplier", "supplierName", "party", "partyName", "vendor", "vendorName"],
    "contactPerson": ["contact", "contactName", "personName"],
    "phone": ["mobile", "phoneNo", "contactNo", "mobileNo", "telephone"],
    "email": ["emailId", "mailId"],
    "address": ["addr", "billingAddress", "partyAddress"],
    "gstin": ["gst", "gstNo", "gstinNo", "gstNumber"],
    "drugLicense20": ["dl20", "licence20", "license20", "dlNo20"],
    "drugLicense20B": ["dl20b", "licence20b", "license20b", "dlNo20b"],
    "drugLicense21": ["dl21", "licence21", "license21", "dlNo21"],
    "drugLicense21B": ["dl21b", "licence21b", "license21b", "dlNo21b"],
    "drugLicense": ["dl", "dlNo", "drugLicence", "licenseNo", "licenceNo"],
    "drugLicenseValidUpto": ["dlValidUpto", "dlExpiry", "licenceValidUpto", "licenseValidUpto",
                             "licenceExpiry", "licenseExpiry", "validUpto"],
    "stateCode": ["state", "stateNo"],
    "paymentTerms": ["terms", "creditTerms", "paymentTerm"],
    "creditDays": ["credit", "creditPeriod", "days"],
    "creditLimit": ["limit", "creditAmount"],
    "defaultDiscountPercent": ["discount", "discountPercent", "tradeDiscount"],
}
SUPPLIER_REQUIRED = ("name",)

PATIENT_BALANCE_ALIASES = {
    "patientNumber": ["uhid", "patientId", "patientCode", "regNo", "mrn"],
    "patientName": ["name", "patient"],
    "phone": ["mobile", "mobileNo", "contactNo"],
    "amount": ["balance", "creditBalance", "advance", "openingBalance", "amountDue"],
    "notes": ["remark", "remarks", "narration"],
}
PATIENT_BALANCE_REQUIRED = ("amount",)

SUPPLIER_BILL_ALIASES = {
    "supplierName": ["supplier", "vendor", "vendorName", "partyName", "party"],
    "supplierCode": ["supplierCode", "vendorCode", "partyCode", "code"],
    "supplierBillNo": ["billNo", "invoiceNo", "billNumber", "invoiceNumber", "refNo",
                       "documentNo"],
    "billDate": ["date", "invoiceDate", "billDt", "invDate"],
    "dueDate": ["due", "dueDt", "payBy"],
    "totalAmount": ["amount", "billAmount", "invoiceAmount", "netAmount", "total"],
    "paidAmount": ["paid", "paidAmt", "received", "adjusted"],
    "notes": ["remark", "remarks", "narration"],
}
SUPPLIER_BILL_REQUIRED = ("supplierBillNo", "billDate", "totalAmount")

SUPPLIER_INVOICE_ALIASES = {
    "supplierInvoiceNo": ["invoiceNo", "billNo", "invoice", "bill", "purchaseBillNo"],
    "supplierInvoiceDate": ["invoiceDate", "billDate", "date", "purchaseDate"],
    "supplierName": ["supplier", "party", "partyName", "vendor"],
    "supplierGstin": ["gstin", "partyGst", "partyGstin", "supplierGstNo"],
    "medicineName": ["item", "itemName", "product", "productName", "medicine"],
    "batchNo": ["batch", "batchNumber", "bNo"],
    "expiryDate": ["expiry", "exp", "expDate", "expiryDt"],
    "mrp": ["mrpRate", "maxRetailPrice"],
    "purchaseRate": ["rate", "purchasePrice", "ptr", "netRate"],
    "qty": ["quantity", "chargedQty", "billedQty"],
    "freeQty": ["free", "schemeQty", "bonus", "freeQuantity"],
    "discountPercent": ["dis", "disc", "discount", "discPercent", "dis1", "tradeDiscount"],
    "schemePercent": ["sch", "scm", "schPercent", "scmPercent", "schemeDiscount", "vdis"],
    "gstPercent": ["gstRate", "gstPercentage", "taxPercent", "taxRate", "vat"],
    "hsnCode": ["hsn", "hsnNo"],
}
SUPPLIER_INVOICE_REQUIRED = ("medicineName", "batchNo", "expiryDate", "qty")

_AMBIGUOUS_GST_HEADERS = {"gst", "gstno", "gstnumber"}
_GSTIN_SHAPE = re.compile(r"\d{2}[A-Z]{5}\d{4}[A-Z][A-Z\d]Z[A-Z\d]")
MAX_GST_PERCENT = 28


def read_supplier_invoice_row(row: dict, index: dict) -> dict:
    """One invoice row, with a bare "GST" column settled by what it holds."""
    mapped = read_aliased_row(row, index)
    for header, value in row.items():
        if normalise_header(header) not in _AMBIGUOUS_GST_HEADERS:
            continue
        text = cell_text(value).strip()
        if not text:
            continue
        if _GSTIN_SHAPE.fullmatch(text.upper()):
            if mapped.get("supplierGstin") is None:
                mapped["supplierGstin"] = text
            continue
        rate = _js_number(re.sub(r"%$", "", text).strip())
        if rate is not None and 0 <= rate <= MAX_GST_PERCENT:
            if mapped.get("gstPercent") is None:
                mapped["gstPercent"] = rate
            continue
        raise ValueError(
            f'Column "{header}" holds "{text}", which is neither a GSTIN nor a GST rate '
            f'(0–{MAX_GST_PERCENT}%). Name the column "GSTIN" or "GST Rate".')
    return mapped


def _js_number(text: str):
    """Number(text): finite value, or None (an empty string is 0 in JS)."""
    if text.strip() == "":
        return 0.0
    try:
        value = float(text)
    except ValueError:
        return None
    return value if value == value and abs(value) != float("inf") else None


# ------------------------------------------------------------------ header specs

class AliasSpec:
    def __init__(self, aliases: dict, required: tuple):
        self.index = build_alias_index(aliases)
        self.required = required

    def resolve_header(self, raw: str) -> str:
        normalised = normalise_header(raw)
        return self.index.get(normalised, normalised)

    def missing_required(self, resolved: list) -> list:
        return [key for key in self.required if key not in resolved]

    def find_header_row(self, rows: list) -> int:
        best_index, best_score = -1, 0
        for row_index in range(min(len(rows), HEADER_SCAN_LIMIT)):
            recognised = set()
            for cell in rows[row_index]:
                text = cell if isinstance(cell, str) else (
                    cell_text(cell) if isinstance(cell, (int, float)) else "")
                canonical = self.index.get(normalise_header(text))
                if canonical is not None:
                    recognised.add(canonical)
            score = len(recognised) * 2 + len([k for k in recognised if k in self.required])
            if score > best_score:
                best_index, best_score = row_index, score
        return best_index


SUPPLIER_SPEC = AliasSpec(SUPPLIER_ALIASES, SUPPLIER_REQUIRED)
SUPPLIER_INVOICE_SPEC = AliasSpec(SUPPLIER_INVOICE_ALIASES, SUPPLIER_INVOICE_REQUIRED)
SUPPLIER_BILL_SPEC = AliasSpec(SUPPLIER_BILL_ALIASES, SUPPLIER_BILL_REQUIRED)
PATIENT_BALANCE_SPEC = AliasSpec(PATIENT_BALANCE_ALIASES, PATIENT_BALANCE_REQUIRED)


# ------------------------------------------------------------------ the file

def _csv_value(value: str):
    """SheetJS reads numbers and booleans out of CSV text; dates go back to their text."""
    stripped = value.strip()
    if stripped.upper() in ("TRUE", "FALSE"):
        return stripped.upper() == "TRUE"
    if re.fullmatch(r"-?(\d+(\.\d*)?|\.\d+)([eE][+-]?\d+)?", stripped):
        number = float(stripped)
        return int(number) if number.is_integer() and abs(number) < 1e15 else number
    return value


def sheet_rows(filename: str, data: bytes) -> tuple[list, int]:
    """Every row of the first sheet and the sheet row number of the first one."""
    extension = filename.lower().rsplit(".", 1)[-1] if "." in filename else ""
    if extension not in SUPPORTED_EXTENSIONS:
        raise bad_request("Unsupported import format. Only CSV/XLSX/XLS is allowed.")
    if extension == "csv":
        content = data.decode("utf-8-sig", errors="replace")
        rows = [[_csv_value(c) for c in row] for row in csv.reader(io.StringIO(content))]
        return rows or [[]], 1
    if data[:8] == b"\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1":
        from app.core.tabular import _xls_rows
        return _xls_rows(data) or [[]], 1
    try:
        book = openpyxl.load_workbook(io.BytesIO(data), data_only=True)
    except Exception:
        raise bad_request("Import file is empty.") from None
    sheet = book.worksheets[0]
    rows = []
    for row in sheet.iter_rows(min_row=sheet.min_row, max_row=sheet.max_row,
                               min_col=sheet.min_column, max_col=sheet.max_column,
                               values_only=True):
        rows.append(["" if v is None else (int(v) if isinstance(v, float) and v.is_integer()
                                           and abs(v) < 1e15 else v) for v in row])
    return rows, sheet.min_row if sheet.max_row else 1


def has_cell_value(value) -> bool:
    if isinstance(value, (datetime, date, int, float, bool)):
        return True
    return isinstance(value, str) and bool(value.strip())


def parse_import_rows(filename: str, data: bytes, spec) -> list:
    """parseImportRows for an alias-table spec: records keyed by header, stamped with row number."""
    rows, first_row = sheet_rows(filename, data)
    if not rows:
        raise bad_request("Import file is empty.")
    header_index = spec.find_header_row(rows)
    if header_index < 0:
        raise bad_request("Import file is missing a header row.")
    header_row = [scalar_text(v).strip() for v in rows[header_index]]
    resolved = [r for r in (spec.resolve_header(h) for h in header_row) if r]
    if not resolved:
        raise bad_request("Import file is missing a header row.")
    missing = spec.missing_required(resolved)
    if missing:
        raise bad_request(f"Import file is missing required columns: {', '.join(missing)}.")
    records = []
    for offset, row in enumerate(rows[header_index + 1:], start=header_index + 1):
        if not any(has_cell_value(v) for v in row):
            continue
        record = ImportRow()
        record.number = first_row + offset
        for position, header in enumerate(header_row):
            if header.strip():
                record[header] = row[position] if position < len(row) else ""
        records.append(record)
    if not records:
        raise bad_request("Import file does not contain any data rows.")
    return records


async def read_upload_fields(request) -> tuple[str, bytes, dict]:
    """readUploadedImportFile: the file plus every text field, trimmed (blank is absent)."""
    if not request.headers.get("content-type", "").startswith("multipart/"):
        raise bad_request("Request is not multipart")
    form = await request.form()
    name, content, fields = None, None, {}
    for key, part in form.multi_items():
        if getattr(part, "filename", None):
            name, content = part.filename, await part.read()
        elif isinstance(part, str):
            fields[key] = part.strip() or None
    if not name or content is None:
        raise bad_request("No file uploaded")
    return name, content, fields


def import_result(**extra) -> dict:
    return {"createdCount": 0, "updatedCount": 0, "successCount": 0, "failureCount": 0,
            "rowErrors": [], **extra}
