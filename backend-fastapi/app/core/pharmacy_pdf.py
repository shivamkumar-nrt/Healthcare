"""Pharmacy PDFs, ported statement for statement from pharmacy-invoice-pdf.ts,
pharmacy-rfq-pdf.ts, pharmacy-dispatch-note-pdf.ts and pharmacy-transfer-challan-pdf.ts (with
common/pdf/pdf-kit.util.ts) onto `pdfkit_port`, which reproduces pdfkit's AFM metrics, kerning,
line breaking and operators. Input dicts use the NestJS interfaces' camelCase keys.

`rows_document` stays for the plain listings (lab report, reports).
"""

import math
import re
from datetime import datetime
from decimal import ROUND_HALF_UP, Decimal

from app.core import pdf
from app.core.pdfkit_port import A4, PdfKit, _js

A4_W, A4_H = A4


def rows_document(rows: list[list[tuple[float, int, str]]], line_height: float = 14,
                  per_page: int = 52) -> bytes:
    """`rows` are lines of (x, font size, text); a new page starts every `per_page` lines."""
    pages = [rows[i:i + per_page] for i in range(0, len(rows), per_page)] or [[]]
    streams = [
        "".join(f"BT /F1 {size} Tf {x} {802 - n * line_height - size} Td ({pdf._escape(value)}) Tj ET\n"
                for n, cells in enumerate(page) for x, size, value in cells
                ).encode("cp1252", "replace")
        for page in pages]
    kids = " ".join(f"{4 + 2 * i} 0 R" for i in range(len(pages)))
    objects = [
        b"<< /Type /Catalog /Pages 2 0 R >>",
        b"<< /Type /Pages /Kids [%s] /Count %d >>" % (kids.encode(), len(pages)),
        b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>",
    ]
    for i, stream in enumerate(streams):
        objects.append(b"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents %d 0 R"
                       b" /Resources << /Font << /F1 3 0 R >> >> >>" % (5 + 2 * i))
        objects.append(b"<< /Length %d >>\nstream\n%sendstream" % (len(stream), stream))
    return _serialise(objects)


def _serialise(objects: list[bytes]) -> bytes:
    out, offsets = bytearray(b"%PDF-1.3\n"), []
    for index, body in enumerate(objects, 1):
        offsets.append(len(out))
        out += b"%d 0 obj\n%s\nendobj\n" % (index, body)
    start = len(out)
    out += b"xref\n0 %d\n0000000000 65535 f \n" % (len(objects) + 1)
    out += b"".join(b"%010d 00000 n \n" % offset for offset in offsets)
    out += b"trailer\n<< /Size %d /Root 1 0 R >>\nstartxref\n%d\n%%%%EOF\n" % (len(objects) + 1, start)
    return bytes(out)


# --- figures (pdf-kit.util.ts and the Intl helpers) --------------------------------------------

_INK, _MUTED, _RULE, _ZEBRA, _PANEL, _PAD = "#111827", "#4b5563", "#d1d5db", "#f8fafc", "#f3f6f9", 4
_MONTHS = ("Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec")
# en-IN spells September "Sept" in the short month Intl prints for dispatch dates.
_INTL_MONTHS = ("Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sept", "Oct", "Nov", "Dec")


def _group_in(integer: str) -> str:
    if len(integer) <= 3:
        return integer
    head = re.sub(r"(?<=\d)(?=(\d\d)+$)", ",", integer[:-3])
    return f"{head},{integer[-3:]}"


def money(value) -> str:
    """toLocaleString('en-IN', two decimals): the shortest decimal of the double, half away from 0."""
    try:
        number = float(value or 0)
    except (TypeError, ValueError):
        number = 0.0
    if not math.isfinite(number):
        return "NaN" if math.isnan(number) else ("∞" if number > 0 else "-∞")
    rounded = Decimal(repr(abs(number))).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
    whole, frac = f"{rounded:f}".split(".")
    return f"{'-' if number < 0 else ''}{_group_in(whole)}.{frac}"


def percent(value) -> str:
    n = float(value or 0)
    return f"{_js(n)}%" if n == int(n) else f"{n:.2f}%"


def js_str(value) -> str:
    """String(number) for a figure that may arrive as int, float or Decimal."""
    return _js(float(value))


def _as_local(value) -> datetime | None:
    if isinstance(value, str):
        try:
            value = datetime.fromisoformat(value)
        except ValueError:
            return None
    if not isinstance(value, datetime):
        return None
    return value.astimezone() if value.tzinfo else value


def date_time_label(value) -> str:
    """toLocaleString('en-IN', 2-digit day, short month, year, 2-digit hour/minute): in the
    server's own time zone, as Node prints it ("18 Sept 2026, 02:05 pm")."""
    moment = _as_local(value)
    if moment is None:
        return "Invalid Date"
    return (f"{moment.day:02d} {_INTL_MONTHS[moment.month - 1]} {moment.year}, "
            f"{moment:%I:%M} {'am' if moment.hour < 12 else 'pm'}")


def _dash(value) -> str:
    return "—" if value is None else str(value)


def _or_dash(value) -> str:
    return str(value) if value else "—"


# --- drawMutedText / ensureVerticalSpace -------------------------------------------------------

def _muted(doc: PdfKit, value, **options) -> None:
    doc.fill_color("#6b7280").font_size(9).text(value, None, None, **options)
    doc.fill_color("#111827")


def _ensure_space(doc: PdfKit, needed: float) -> None:
    if doc.y + needed <= doc.page.height - doc.page.margins["bottom"]:
        return
    doc.add_page()


def _signatures(doc: PdfKit, left: float, width: float) -> None:
    doc.move_down(3.5)
    top = doc.y
    doc.font_size(8.5)
    doc.text("_______________________", left, top, width=width * 0.45)
    doc.text("Dispatched by", left, doc.y, width=width * 0.45)
    doc.text("_______________________", left + width * 0.55, top, width=width * 0.45)
    doc.text("Received by (name & signature)", left + width * 0.55, doc.y, width=width * 0.45)


def _challan_top(doc: PdfKit, title: str, data: dict, meta: list[str]) -> tuple[float, float]:
    left = doc.page.margins["left"]
    right = doc.page.width - doc.page.margins["right"]
    width = right - left
    doc.font_size(16).text(title, left, doc.y, width=width, align="center")
    doc.font_size(8)
    _muted(doc, "Not a tax invoice — internal stock movement", width=width, align="center")
    doc.move_down(0.8)
    top = doc.y
    doc.font_size(11).text(data["clinicName"], left, top, width=width * 0.58)
    doc.font_size(8.5)
    if data.get("clinicAddress"):
        _muted(doc, data["clinicAddress"], width=width * 0.58)
    if data.get("drugLicenses"):
        _muted(doc, f"D.L. No: {', '.join(data['drugLicenses'])}", width=width * 0.58)
    meta_left = left + width * 0.62
    doc.font_size(8.5)
    doc.text(meta[0], meta_left, top, width=width * 0.38, align="right")
    for line in meta[1:]:
        doc.text(line, meta_left, doc.y, width=width * 0.38, align="right")
    doc.move_down(1.6)
    doc.font_size(9).text(f"FROM: {data['from']}", left, doc.y, width=width)
    doc.text(f"TO: {data['to']}", left, doc.y, width=width)
    return left, width


# --- request for quotation ---------------------------------------------------------------------

_RFQ_COLUMNS = [("#", .05, "left"), ("Item", .37, "left"), ("Qty", .08, "right"),
                ("Rate", .11, "right"), ("Disc %", .09, "right"), ("GST %", .09, "right"),
                ("Free", .08, "right"), ("Delivery", .13, "right")]


def render_rfq(data: dict) -> bytes:
    doc = PdfKit(48)
    left = doc.page.margins["left"]
    right = doc.page.width - doc.page.margins["right"]
    width = right - left

    doc.font_size(16).text("REQUEST FOR QUOTATION", left, doc.y, width=width, align="center")
    doc.font_size(8)
    _muted(doc, "Not an order — please quote your best terms", width=width, align="center")
    doc.move_down(0.8)

    header_top = doc.y
    doc.font_size(11).text(data["clinicName"], left, header_top, width=width * 0.58)
    if data.get("clinicAddress"):
        _muted(doc, data["clinicAddress"], width=width * 0.58)
    if data.get("gstin"):
        _muted(doc, f"GSTIN: {data['gstin']}", width=width * 0.58)
    if data.get("drugLicenses"):
        _muted(doc, f"D.L. No: {', '.join(data['drugLicenses'])}", width=width * 0.58)
    header_bottom = doc.y

    meta_left = left + width * 0.62
    meta_width = width * 0.38
    doc.font_size(8.5)
    doc.text(f"RFQ No: {data['reference']}", meta_left, header_top, width=meta_width, align="right")
    doc.text(f"Indent: {data['indentCode']}", meta_left, doc.y, width=meta_width, align="right")
    doc.text(f"Date: {data['issuedOn']}", meta_left, doc.y, width=meta_width, align="right")
    if data.get("requiredBy"):
        doc.text(f"Required by: {data['requiredBy']}", meta_left, doc.y, width=meta_width,
                 align="right")

    doc.y = max(doc.y, header_bottom)
    doc.move_down(1.2)
    supplier = data.get("supplier")
    if supplier:
        doc.font_size(9).text(f"TO: {supplier['name']}", left, doc.y, width=width)
        contact = "  ·  ".join(v for v in (supplier.get("phone"), supplier.get("email")) if v)
        if contact:
            _muted(doc, contact, width=width)
        doc.move_down(0.6)
    doc.font_size(9).text(
        "Please quote your rate per unit, trade discount, GST %, any free quantity (scheme) and "
        "delivery time for each item below.", left, doc.y, width=width)
    doc.move_down(0.8)

    def draw_row(cells: list[str], bold: bool) -> None:
        _ensure_space(doc, 22)
        top, x, bottom = doc.y, left, doc.y
        doc.font_size(8.5).font("Helvetica-Bold" if bold else "Helvetica")
        for cell, (_, fraction, align) in zip(cells, _RFQ_COLUMNS):
            cell_width = width * fraction
            doc.text(cell, x + 2, top + 4, width=cell_width - 4, align=align)
            bottom = max(bottom, doc.y)
            x += cell_width
        doc.font("Helvetica")
        row_bottom = bottom + 4
        doc.move_to(left, row_bottom).line_to(right, row_bottom).stroke_color("#d1d5db")
        doc.line_width(0.5).stroke()
        doc.x = left
        doc.y = row_bottom

    doc.move_to(left, doc.y).line_to(right, doc.y).stroke_color("#9ca3af").line_width(0.8).stroke()
    draw_row([c[0] for c in _RFQ_COLUMNS], True)
    for index, item in enumerate(data["items"], 1):
        name = f"{item['name']}\n{item['notes']}" if item.get("notes") else item["name"]
        draw_row([str(index), name, js_str(item["qty"]), "", "", "", "", ""], False)

    if (data.get("notes") or "").strip():
        doc.move_down(0.8)
        _ensure_space(doc, 30)
        doc.font_size(8.5).text(f"Notes: {data['notes'].strip()}", left, doc.y, width=width)

    doc.move_down(1)
    _ensure_space(doc, 40)
    _muted(doc, f"Kindly mention {data['reference']} on your quotation. Quantities are in "
                "purchase units (strip, bottle, box) unless stated.", width=width)

    doc.move_down(3)
    _ensure_space(doc, 30)
    doc.font_size(8.5).text("_______________________", left, doc.y, width=width * 0.45)
    doc.text(f"For {data['clinicName']}", left, doc.y, width=width * 0.45)
    return doc.to_bytes()


# --- delivery challans -------------------------------------------------------------------------

def render_dispatch_note(data: dict) -> bytes:
    doc = PdfKit(48)
    meta = [f"Challan No: {data['code']}", f"Dispatched: {date_time_label(data['dispatchedAt'])}",
            f"Status: {data['status']}"]
    if data.get("requisitionCode"):
        meta.append(f"Against: {data['requisitionCode']}")
    title = "STOCK RETURN CHALLAN" if data.get("kind") == "return" else "DELIVERY CHALLAN"
    left, width = _challan_top(doc, title, data, meta)
    right = left + width
    doc.move_down(0.8)

    columns = [("#", .05, "left"), ("Item", .35, "left"), ("Batch", .15, "left"),
               ("Expiry", .12, "left"), ("Qty", .1, "right"), ("Recd", .1, "right"),
               ("Value", .13, "right")]

    def draw_row(cells: list[str], size: float) -> None:
        top, x, bottom = doc.y, left, doc.y
        doc.font_size(size)
        for cell, (_, fraction, align) in zip(cells, columns):
            cell_width = width * fraction
            doc.text(cell, x, top, width=cell_width - 4, align=align)
            bottom = max(bottom, doc.y)
            x += cell_width
        doc.y = bottom + 2

    draw_row([c[0] for c in columns], 8.5)
    doc.move_to(left, doc.y).line_to(right, doc.y).line_width(0.5).stroke()
    doc.move_down(0.2)
    for index, line in enumerate(data["lines"], 1):
        if doc.y > doc.page.height - doc.page.margins["bottom"] - 60:
            doc.add_page()
        quantity = float(line["quantity"])
        received = line.get("receivedQty")
        draw_row([str(index), line["medicineName"], _dash(line.get("batchNo")),
                  _dash(line.get("expiryDate")), js_str(quantity),
                  "" if received is None else js_str(received),
                  money(quantity * float(line["unitCost"]))], 8.5)
    doc.move_to(left, doc.y).line_to(right, doc.y).line_width(0.5).stroke()
    doc.move_down(0.3)
    doc.font_size(10).text(
        f"Total quantity: {js_str(data['totalQty'])}     Value at cost: {money(data['totalValue'])}",
        left, doc.y, width=width, align="right")

    if data.get("notes"):
        doc.move_down(0.6)
        doc.font_size(8.5)
        _muted(doc, f"Notes: {data['notes']}", width=width)

    _signatures(doc, left, width)
    return doc.to_bytes()


def render_transfer_challan(data: dict) -> bytes:
    doc = PdfKit(48)
    meta = [f"Challan No: {data['code']}", f"Dispatched: {date_time_label(data['dispatchedAt'])}",
            f"Status: {data['status']}"]
    left, width = _challan_top(doc, "DELIVERY CHALLAN", data, meta)

    doc.move_down(1)
    doc.font_size(9).text("ITEM", left, doc.y, width=width)
    doc.move_down(0.3)
    doc.font_size(10).text(data["medicineName"], left, doc.y, width=width)
    doc.font_size(8.5)
    _muted(doc, f"Code: {_or_dash(data.get('medicineCode'))}", width=width)
    _muted(doc, f"Batch: {_dash(data.get('batchNo'))}    Expiry: {_dash(data.get('expiryDate'))}",
           width=width)

    doc.move_down(0.8)
    quantity = float(data["quantity"])
    doc.font_size(11).text(f"Dispatched quantity: {js_str(quantity)}", left, doc.y, width=width)
    received = data.get("receivedQty")
    if received is not None:
        shortfall = quantity - float(received)
        doc.font_size(10).text(f"Received quantity: {js_str(received)}", left, doc.y, width=width)
        if shortfall > 0:
            doc.font_size(10).text(f"Short by: {js_str(shortfall)}", left, doc.y, width=width)

    if data.get("reason"):
        doc.move_down(0.6)
        doc.font_size(8.5)
        _muted(doc, f"Reason: {data['reason']}", width=width)
    if data.get("notes"):
        doc.font_size(8.5)
        _muted(doc, f"Notes: {data['notes']}", width=width)

    _signatures(doc, left, width)
    return doc.to_bytes()


# --- GST tax invoice ---------------------------------------------------------------------------

DEFAULT_BRAND = "#1d4e89"
INVOICE_MARGIN = 36
INVOICE_CONTENT_WIDTH = A4_W - 2 * INVOICE_MARGIN
_STATES = {
    "01": "Jammu and Kashmir", "02": "Himachal Pradesh", "03": "Punjab", "04": "Chandigarh",
    "05": "Uttarakhand", "06": "Haryana", "07": "Delhi", "08": "Rajasthan",
    "09": "Uttar Pradesh", "10": "Bihar", "11": "Sikkim", "12": "Arunachal Pradesh",
    "13": "Nagaland", "14": "Manipur", "15": "Mizoram", "16": "Tripura", "17": "Meghalaya",
    "18": "Assam", "19": "West Bengal", "20": "Jharkhand", "21": "Odisha", "22": "Chhattisgarh",
    "23": "Madhya Pradesh", "24": "Gujarat", "26": "Dadra and Nagar Haveli and Daman and Diu",
    "27": "Maharashtra", "29": "Karnataka", "30": "Goa", "31": "Lakshadweep", "32": "Kerala",
    "33": "Tamil Nadu", "34": "Puducherry", "35": "Andaman and Nicobar Islands",
    "36": "Telangana", "37": "Andhra Pradesh", "38": "Ladakh", "97": "Other Territory"}


def _js_round(value: float) -> int:
    return math.floor(value + 0.5)


def _hex(value) -> list[int] | None:
    match = re.fullmatch(r"#?([0-9a-fA-F]{6})", (value or "").strip())
    return [int(match.group(1)[i:i + 2], 16) for i in (0, 2, 4)] if match else None


def _to_hex(rgb) -> str:
    return "#" + "".join(f"{_js_round(min(255, max(0, c))):02x}" for c in rgb)


def _luminance(rgb) -> float:
    def channel(v):
        c = v / 255
        return c / 12.92 if c <= 0.03928 else ((c + 0.055) / 1.055) ** 2.4
    r, g, b = rgb
    return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b)


def contrast_ratio(a: str, b: str) -> float:
    la, lb = (_luminance(_hex(v) or [0, 0, 0]) for v in (a, b))
    return (max(la, lb) + 0.05) / (min(la, lb) + 0.05)


def tint(colour: str, weight: float) -> str:
    rgb = _hex(colour) or _hex(DEFAULT_BRAND)
    return _to_hex([c * weight + 255 * (1 - weight) for c in rgb])


def brand_ink(colour, ground: str = "#ffffff", target: float = 4.5) -> str:
    rgb = _hex(colour) or _hex(DEFAULT_BRAND)
    for _ in range(40):
        if contrast_ratio(_to_hex(rgb), ground) >= target:
            break
        rgb = [c * 0.9 for c in rgb]
    return _to_hex(rgb)


def short_expiry(iso) -> str:
    match = re.match(r"(\d{4})-(\d{2})", str(iso or ""))
    return f"{match.group(2)}/{match.group(1)[2:]}" if match else "—"


def long_date(iso) -> str:
    match = re.match(r"(\d{4})-(\d{2})-(\d{2})", str(iso or ""))
    return (f"{int(match.group(3))} {_MONTHS[int(match.group(2)) - 1]} {match.group(1)}"
            if match else "—")


def time_of_day(iso, tz: str | None = None) -> str | None:
    """"11:42 AM" in the clinic's time zone, or None when there is no time."""
    if not iso:
        return None
    try:
        from zoneinfo import ZoneInfo
        moment = (iso if isinstance(iso, datetime)
                  else datetime.fromisoformat(str(iso)))
        if moment.tzinfo is None:
            return None
        moment = moment.astimezone(ZoneInfo(tz or "Asia/Kolkata"))
        return f"{moment:%I:%M} {'AM' if moment.hour < 12 else 'PM'}"
    except Exception:  # noqa: BLE001 - a bad zone or stamp just means no time is printed
        return None


def state_label(code) -> str | None:
    trimmed = (code or "").strip()
    if not trimmed:
        return None
    name = _STATES.get(trimmed.zfill(2))
    return f"{trimmed} · {name}" if name else trimmed


def gst_breakup(lines: list[dict]) -> list[dict]:
    rows: dict[float, dict] = {}
    for line in lines:
        rate = float(line.get("gstPercent") or 0)
        row = rows.setdefault(rate, {"ratePercent": rate, "taxableValue": 0.0, "cgst": 0.0,
                                     "sgst": 0.0, "igst": 0.0})
        row["taxableValue"] += float(line.get("taxableValue") or 0)
        row["cgst"] += float(line.get("cgstAmount") or 0)
        row["sgst"] += float(line.get("sgstAmount") or 0)
        row["igst"] += float(line.get("igstAmount") or 0)
    return [{k: (v if k == "ratePercent" else _js_round(v * 100) / 100) for k, v in row.items()}
            for _, row in sorted(rows.items())]


def invoice_columns(inter_state: bool, content_width: float = INVOICE_CONTENT_WIDTH) -> list[dict]:
    fixed = [("serial", "#", 18, "center"), ("item", "Item", 0, "left"),
             ("batch", "Batch / Exp", 62, "left"), ("qty", "Qty", 26, "right"),
             ("rate", "Rate", 44, "right"), ("discount", "Disc", 34, "right"),
             ("taxable", "Taxable", 50, "right"), ("gst", "GST", 28, "right")]
    fixed += ([("igst", "IGST", 46, "right")] if inter_state
              else [("cgst", "CGST", 40, "right"), ("sgst", "SGST", 40, "right")])
    fixed.append(("amount", "Amount", 52, "right"))
    used = sum(c[2] for c in fixed)
    return [{"key": k, "label": label, "width": content_width - used if k == "item" else w,
             "align": a} for k, label, w, a in fixed]


def hsn_cells(row: dict, inter_state: bool) -> list[str]:
    cgst, sgst, igst = (float(row.get(k) or 0) for k in ("cgst", "sgst", "igst"))
    tax = cgst + sgst + igst + float(row.get("cessAmount") or 0)
    hsn = row["hsnCode"] if row.get("hsnCode") and row["hsnCode"] != "UNCLASSIFIED" else "—"
    head = [hsn, percent(row.get("ratePercent")), js_str(row.get("qty") or 0),
            money(row.get("taxableValue"))]
    return head + ([money(igst), money(tax)] if inter_state
                   else [money(cgst), money(sgst), money(tax)])


def _clean(value):
    value = value.strip() if isinstance(value, str) else value
    return value or None


def build_letterhead(supplier: dict, clinic_name: str | None = None,
                     branch: dict | None = None) -> dict:
    """buildLetterhead: the identity block at the top of the bill.

    `supplier` carries the GST profile (tradeName, legalName, address) and the counter's
    phone/email; `clinic_name` and `branch` (street, city, state, zip, phone, email) stand in
    where the GST profile is empty, exactly as the NestJS letterhead falls back.
    """
    trade, legal = _clean(supplier.get("tradeName")), _clean(supplier.get("legalName"))
    branch = branch or {}
    branch_address = ", ".join(v for v in (_clean(branch.get(k)) for k in
                                           ("street", "city", "state", "zip")) if v) or None
    phone = _clean(supplier.get("phone")) or _clean(branch.get("phone"))
    email = _clean(supplier.get("email")) or _clean(branch.get("email"))
    contact = "  ·  ".join(v for v in (f"Ph {phone}" if phone else None, email) if v) or None
    return {"name": trade or legal or _clean(clinic_name) or "Pharmacy",
            "legalName": legal if trade and legal and legal != trade else None,
            "address": _clean(supplier.get("address")) or branch_address, "contact": contact,
            "brandColor": _clean(supplier.get("brandColor")), "timeZone": None, "logo": None}


def load_invoice_logo(virtual_url, tenant_id: str) -> bytes | None:
    """loadInvoiceLogo: only a PNG or JPEG inside the tenant's own uploads folder, else None."""
    from pathlib import Path
    prefix = "/public/uploads/"
    if not isinstance(virtual_url, str) or not virtual_url.startswith(prefix):
        return None
    relative = virtual_url[len(prefix):]
    if not re.search(r"\.(png|jpe?g)$", relative, re.IGNORECASE):
        return None
    uploads = (Path(__file__).resolve().parents[2] / "public" / str(tenant_id) / "uploads").resolve()
    physical = (uploads / relative).resolve()
    try:
        physical.relative_to(uploads)
        if physical == uploads or not physical.is_file():
            return None
        data = physical.read_bytes()
    except (ValueError, OSError):
        return None
    return data if data[:4] == b"\x89PNG" or data[:2] == b"\xff\xd8" else None


def _given(value, fallback):
    return fallback if value is None else value


def render_invoice(invoice: dict, letterhead: dict | None = None) -> bytes:
    supplier, buyer = invoice["supplier"], invoice["buyer"]
    totals, payment = invoice["totals"], invoice["payment"]
    fallback = build_letterhead(supplier)
    given = letterhead or {}
    head = {"name": _given(given.get("name"), fallback["name"]),
            "legalName": _given(given.get("legalName"), fallback["legalName"]),
            "address": _given(given.get("address"), fallback["address"]),
            "contact": _given(given.get("contact"), fallback["contact"]),
            "brandColor": given.get("brandColor"), "logo": given.get("logo"),
            "timeZone": given.get("timeZone")}
    brand = head["brandColor"] if _hex(head["brandColor"]) else DEFAULT_BRAND
    accent, header_tint, total_tint = brand_ink(brand), tint(brand, 0.12), tint(brand, 0.16)
    reference = invoice.get("invoiceNumber") or invoice["code"]
    inter = bool(invoice.get("isInterState"))

    doc = PdfKit(INVOICE_MARGIN)
    left, right = INVOICE_MARGIN, A4_W - INVOICE_MARGIN
    width = INVOICE_CONTENT_WIDTH

    def page_bottom() -> float:
        return doc.page.height - INVOICE_MARGIN - 26

    def text(value, x, y, w=None, align="left", size=8, bold=False, color=_INK, wrap_lines=True):
        doc.font("Helvetica-Bold" if bold else "Helvetica").font_size(size).fill_color(color)
        doc.text(value, x, y, width=w, align=align, line_break=wrap_lines)

    def measure(value, w, size, bold=False) -> float:
        doc.font("Helvetica-Bold" if bold else "Helvetica").font_size(size)
        return doc.height_of_string(value, width=w)

    def fill(x, y, w, h, colour) -> None:
        doc.save().rect(x, y, w, h).fill(colour).restore()

    def rule(y, colour=_RULE, line_width=0.6, x1=left, x2=right) -> None:
        doc.save().move_to(x1, y).line_to(x2, y).line_width(line_width).stroke_color(colour)
        doc.stroke().restore()

    # letterhead
    y = float(INVOICE_MARGIN)
    meta_width = 196
    meta_left = right - meta_width
    name_left = left
    if head["logo"]:
        try:
            doc.image(head["logo"], left, y, (52, 52))
            name_left = left + 62
        except Exception:  # noqa: BLE001 - an unreadable logo is left out, not fatal
            name_left = left
    name_width = meta_left - name_left - 16

    left_y = y
    text(head["name"], name_left, left_y, name_width, size=16, bold=True, color=accent)
    left_y += measure(head["name"], name_width, 16, True) + 2
    state = state_label(supplier.get("stateCode"))
    identity = [head["legalName"], head["address"], head["contact"],
                "   ".join(v for v in (f"GSTIN: {supplier['gstin']}" if supplier.get("gstin")
                                       else None, f"State: {state}" if state else None) if v)
                or None,
                f"D.L. No: {', '.join(supplier['drugLicenses'])}"
                if supplier.get("drugLicenses") else None]
    for line_text in (v for v in identity if v):
        text(line_text, name_left, left_y, name_width, size=8, color=_MUTED)
        left_y += measure(line_text, name_width, 8) + 1.5
    if head["logo"]:
        left_y = max(left_y, y + 54)

    text("TAX INVOICE" if supplier.get("gstin") else "INVOICE", meta_left, y, meta_width,
         "right", 17, True)
    meta_y = y + 24
    clock = time_of_day(invoice.get("issuedAt"), head["timeZone"])
    place = state_label(buyer.get("placeOfSupplyStateCode") or supplier.get("stateCode"))
    meta = [("Invoice No", reference),
            ("Date", f"{long_date(invoice.get('invoiceDate'))}, {clock}" if clock
             else long_date(invoice.get("invoiceDate")))]
    if invoice.get("financialYear"):
        meta.append(("Financial year", invoice["financialYear"]))
    if place:
        meta.append(("Place of supply", place))
    meta.append(("Payment", " · ".join(v for v in (payment.get("method"),
                                                         payment.get("status")) if v)))
    for label, value in meta:
        text(label, meta_left, meta_y, 72, size=7.5, color=_MUTED)
        text(value, meta_left + 72, meta_y, meta_width - 72, "right", 8, True)
        meta_y += max(11, measure(value, meta_width - 72, 8, True) + 2)

    y = max(left_y, meta_y) + 8
    rule(y, accent, 2)
    y += 10

    # parties
    gap = 12
    panel_width = (width - gap) / 2
    inner = panel_width - 20
    billed = [v for v in (f"Mobile: {buyer['mobile']}" if buyer.get("mobile") else None,
                          f"Patient No: {buyer['patientNumber']}" if buyer.get("patientNumber")
                          else None,
                          f"GSTIN: {buyer['gstin'].upper()}" if buyer.get("gstin") else None) if v]

    def person(label, who):
        if not who or not who.get("name"):
            return None
        reg = f" (Reg. {who['registrationNo']})" if who.get("registrationNo") else ""
        return f"{label}: {who['name']}{reg}"
    dispensed = [v for v in (
        f"Counter: {invoice['counterName']}" if invoice.get("counterName") else None,
        person("Pharmacist", invoice.get("pharmacist")),
        person("Prescribed by", invoice.get("prescriber"))) if v]
    buyer_name = (buyer.get("name") or "").upper() or "WALK-IN CUSTOMER"

    def panel_height(lead, rows):
        return (12 + (measure(lead, inner, 10, True) + 3 if lead else 0)
                + sum(measure(r, inner, 8) + 2 for r in rows) + 10)
    box = max(panel_height(buyer_name, billed), panel_height(None, dispensed or ["—"]), 44)

    def panel(x, title, lead, rows):
        doc.save().rounded_rect(x, y, panel_width, box, 4).fill(_PANEL).restore()
        doc.save().rect(x, y, 3, box).fill(accent).restore()
        py = y + 8
        text(title, x + 12, py, inner, size=7, bold=True, color=accent)
        py += 11
        if lead:
            text(lead, x + 12, py, inner, size=10, bold=True)
            py += measure(lead, inner, 10, True) + 3
        for r in rows:
            text(r, x + 12, py, inner, size=8, color=_MUTED)
            py += measure(r, inner, 8) + 2
    panel(left, "BILLED TO", buyer_name, billed)
    panel(left + panel_width + gap, "DISPENSED BY", None, dispensed or ["—"])
    y += box + 14

    # items
    columns = invoice_columns(inter, width)

    def table_header():
        nonlocal y
        fill(left, y, width, 18, header_tint)
        x = left
        for c in columns:
            text(c["label"], x + _PAD, y + 5.5, c["width"] - 2 * _PAD, c["align"], 7.2, True,
                 wrap_lines=False)
            x += c["width"]
        rule(y + 18, accent, 0.8)
        y += 18

    def new_page():
        nonlocal y
        doc.add_page()
        y = float(INVOICE_MARGIN)
        text(f"{head['name']}  ·  Tax invoice {reference} (continued)", left, y, width,
             size=8, bold=True, color=_MUTED)
        y += 16

    table_header()
    item_width = next(c for c in columns if c["key"] == "item")["width"] - 2 * _PAD
    for index, line in enumerate(invoice["lines"]):
        pack = (line.get("packSize") or "").strip()
        detail = " · ".join(v for v in (
            f"HSN {line['hsnCode']}" if line.get("hsnCode") else "HSN —",
            f"Pack {pack}" if pack else None,
            f"MRP {money(line['mrp'])}" if float(line.get("mrp") or 0) > 0 else None) if v)
        name_h = measure(line["medicineName"], item_width, 8, True)
        detail_h = measure(detail, item_width, 6.8)
        row_h = max(name_h + 2 + detail_h, 20) + 8
        if y + row_h > page_bottom():
            new_page()
            table_header()
        if index % 2 == 1:
            fill(left, y, width, row_h, _ZEBRA)
        cells = {"serial": js_str(line["serial"]), "qty": js_str(line.get("qty") or 0),
                 "rate": money(line["rate"]), "discount": money(line.get("discountAmount")),
                 "taxable": money(line.get("taxableValue")), "gst": percent(line.get("gstPercent")),
                 "cgst": money(line.get("cgstAmount")), "sgst": money(line.get("sgstAmount")),
                 "igst": money(line.get("igstAmount")), "amount": money(line.get("totalAmount"))}
        x, top = left, y + 5
        for c in columns:
            cx, cw = x + _PAD, c["width"] - 2 * _PAD
            if c["key"] == "item":
                text(line["medicineName"], cx, top, cw, size=8, bold=True)
                text(detail, cx, top + name_h + 1.5, cw, size=6.8, color=_MUTED)
            elif c["key"] == "batch":
                text(line.get("batchNo") or "—", cx, top, cw, size=7.6, wrap_lines=False)
                text(f"Exp {short_expiry(line.get('expiryDate'))}", cx, top + 10, cw, size=6.8,
                     color=_MUTED, wrap_lines=False)
            else:
                text(cells.get(c["key"], ""), cx, top, cw, c["align"], 7.6,
                     c["key"] == "amount", wrap_lines=False)
            x += c["width"]
        y += row_h
        rule(y, "#e5e7eb", 0.5)
    rule(y, accent, 0.8)
    y += 14

    # words, GST breakup, HSN summary and totals
    breakup = gst_breakup(invoice["lines"])
    hsn_rows = invoice.get("hsnSummary") or []
    summary_h = 150 + len(breakup) * 13 + ((8 + 10 + 15 + len(hsn_rows) * 13) if hsn_rows else 0)
    if y + summary_h > page_bottom():
        new_page()

    totals_width = 204
    totals_left = right - totals_width
    left_width = totals_left - left - 18
    words_y = y

    text("AMOUNT IN WORDS", left, words_y, left_width, size=7, bold=True, color=accent)
    words_y += 10
    text(totals["amountInWords"], left, words_y, left_width, size=9, bold=True)
    words_y += measure(totals["amountInWords"], left_width, 9, True) + 12

    def summary_table(title, cols, rows):
        nonlocal words_y
        text(title, left, words_y, left_width, size=7, bold=True, color=accent)
        words_y += 10
        used = sum(w for _, w, _ in cols)
        sized = [(label, w or left_width - used, align) for label, w, align in cols]
        fill(left, words_y, left_width, 15, header_tint)
        gx = left
        for label, w, align in sized:
            text(label, gx + _PAD, words_y + 4.5, w - 2 * _PAD, align, 7, True, wrap_lines=False)
            gx += w
        words_y += 15
        for values in rows:
            gx = left
            for i, (_, w, align) in enumerate(sized):
                text(values[i] if i < len(values) else "", gx + _PAD, words_y + 3.5,
                     w - 2 * _PAD, align, 7.4, wrap_lines=False)
                gx += w
            words_y += 13
            rule(words_y, "#e5e7eb", 0.5, left, left + left_width)

    if breakup:
        if inter:
            cols = [("Rate", 44, "left"), ("Taxable", 90, "right"), ("IGST", 80, "right"),
                    ("Total tax", 0, "right")]
            rows = [[percent(r["ratePercent"]), money(r["taxableValue"]), money(r["igst"]),
                     money(r["igst"])] for r in breakup]
        else:
            cols = [("Rate", 40, "left"), ("Taxable", 70, "right"), ("CGST", 62, "right"),
                    ("SGST", 62, "right"), ("Total tax", 0, "right")]
            rows = [[percent(r["ratePercent"]), money(r["taxableValue"]), money(r["cgst"]),
                     money(r["sgst"]), money(r["cgst"] + r["sgst"])] for r in breakup]
        summary_table("GST BREAKUP", cols, rows)

    if hsn_rows:
        words_y += 8
        cols = ([("HSN", 50, "left"), ("Rate", 32, "right"), ("Qty", 28, "right"),
                 ("Taxable", 66, "right"), ("IGST", 60, "right"), ("Tax", 0, "right")] if inter
                else [("HSN", 46, "left"), ("Rate", 30, "right"), ("Qty", 24, "right"),
                      ("Taxable", 56, "right"), ("CGST", 48, "right"), ("SGST", 48, "right"),
                      ("Tax", 0, "right")])
        summary_table("HSN SUMMARY", cols, [hsn_cells(r, inter) for r in hsn_rows])

    totals_y = y

    def figure(label, value, bold=False, color=None):
        nonlocal totals_y
        text(label, totals_left, totals_y, 110, size=8.2, bold=bold, color=color or _MUTED)
        text(value, totals_left + 110, totals_y, totals_width - 110, "right", 8.2, bold,
             color or _INK)
        totals_y += 13

    figure("Gross amount", money(totals["grossAmount"]))
    if float(totals.get("discountAmount") or 0) != 0:
        figure("Discount", f"- {money(totals['discountAmount'])}")
    figure("Taxable value", money(totals["taxableValue"]))
    if inter:
        figure("IGST", money(totals["igstAmount"]))
    else:
        figure("CGST", money(totals["cgstAmount"]))
        figure("SGST", money(totals["sgstAmount"]))
    if float(totals.get("roundOffAmount") or 0) != 0:
        figure("Round off", money(totals["roundOffAmount"]))
    if float(totals.get("deliveryCharge") or 0) > 0:
        delivery_gst = float(totals.get("deliveryGstAmount") or 0)
        figure("Delivery charge (incl. GST)" if delivery_gst > 0 else "Delivery charge",
               money(float(totals["deliveryCharge"])))
        if delivery_gst > 0:
            figure(f"  of which GST @{js_str(totals.get('deliveryGstPercent') or 0)}% (SAC 9968)",
                   money(delivery_gst))
    totals_y += 2
    fill(totals_left, totals_y, totals_width, 26, total_tint)
    doc.save().rect(totals_left, totals_y, 3, 26).fill(accent).restore()
    text("Invoice total", totals_left + 10, totals_y + 8.5, 90, size=9.5, bold=True)
    text(f"Rs. {money(totals['invoiceTotal'])}", totals_left + 90, totals_y + 7,
         totals_width - 98, "right", 12, True)
    totals_y += 32
    tenders = payment.get("tenders") or []
    if len(tenders) > 1:
        for tender in tenders:
            figure(f"Paid by {tender['method']}", money(tender["amount"]))
    figure(f"Paid ({tenders[0]['method']})" if len(tenders) == 1 else "Paid",
           money(payment.get("paidAmount")))
    due = float(payment.get("dueAmount") or 0)
    figure("Balance due", money(due), bold=due > 0, color="#b42318" if due > 0 else None)

    y = max(words_y, totals_y) + 16

    # signature and notes
    if y + 64 > page_bottom():
        new_page()
    sign_width = 180
    sign_left = right - sign_width
    text(f"For {head['name']}", sign_left, y, sign_width, "right", 8.5, True)
    rule(y + 40, _INK, 0.6, sign_left + 40, right)
    text("Authorised signatory", sign_left, y + 44, sign_width, "right", 7.5, color=_MUTED)

    remark = (invoice.get("remark") or "").strip()
    notes = [v for v in (f"Remark: {remark}" if remark else None,
                         "This bill has been adjusted since it was first issued."
                         if invoice.get("isAdjusted") else None) if v]
    note_y = y
    for note in notes:
        text(note, left, note_y, sign_left - left - 16, size=7.5, color=_MUTED)
        note_y += measure(note, sign_left - left - 16, 7.5) + 3

    # page furniture, once the page count is known
    start, count = doc.buffered_page_range()
    for i in range(start, start + count):
        doc.switch_to_page(i)
        bottom_margin = doc.page.margins["bottom"]
        doc.page.margins["bottom"] = 0
        footer_y = doc.page.height - INVOICE_MARGIN - 12
        rule(footer_y - 4, _RULE, 0.5)
        text("This is a computer-generated invoice.", left, footer_y, width / 2, size=7,
             color=_MUTED)
        text(f"{reference}  ·  Page {i - start + 1} of {count}", left + width / 2, footer_y,
             width / 2, "right", 7, color=_MUTED)
        doc.page.margins["bottom"] = bottom_margin
    return doc.to_bytes()
