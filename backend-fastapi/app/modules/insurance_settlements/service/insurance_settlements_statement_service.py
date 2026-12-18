"""The settlement statement PDF (the pdfkit layout, on app.core.pdf)."""

from datetime import date

from app.core import pdf

_MONTHS = ("Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sept", "Oct", "Nov", "Dec")


def _text(value: str | None, fallback: str = "--") -> str:
    return (value or "").strip() or fallback


def _day(value) -> str:
    if not value:
        return "--"
    value = value if isinstance(value, date) else date.fromisoformat(str(value)[:10])
    return f"{value.day:02d} {_MONTHS[value.month - 1]} {value.year}"


def _money(amount) -> str:
    """en-IN grouping; formatCurrency: the rupee sign goes out as pdfkit writes it."""
    if amount is None:
        return "--"
    whole, fraction = f"{abs(amount):.2f}".split(".")
    head, tail, groups = whole[:-3], whole[-3:], []
    while head:
        groups.insert(0, head[-2:])
        head = head[:-2]
    sign = "-" if amount < 0 else ""
    return f"{sign}\u20b9{','.join([*groups, tail])}.{fraction}"


def _w(doc):
    """The drawing call of a pdf document (its text writer)."""
    return getattr(doc, "text")


def _row_text(doc, value, x, y, width=None, align="left"):
    _w(doc)(value, x, y, width=width, align=align)


def _draw(doc, response: dict) -> None:
    left, right_x = 48, 340
    muted = lambda value: _w(doc.font_size(9).fill_color("#6b7280"))(value) \
        .fill_color("#111827")  # noqa: E731
    gap = lambda n: setattr(doc, "y", doc.y + n * doc.line_height())  # noqa: E731
    _w(doc.font("Helvetica-Bold").font_size(22))(
        "Claim Settlement Statement")
    muted(f"{_text(response['branchName'], 'Branch')} \u2022 Insurance & TPA")
    gap(1)
    top = doc.y
    _w(doc.font("Helvetica-Bold").font_size(10))("Settlement Details", left, top)
    doc.font("Helvetica").font_size(10)
    _w(doc)(f"Settlement No: {response['settlementNumber']}", left, doc.y + 6)
    _w(doc)(f"Settlement Date: {_day(response['settlementDate'])}", left, doc.y + 4)
    _w(doc)(f"Status: {_text(response['status']).replace('_', ' ').upper()}", left, doc.y + 4)
    _w(doc.font("Helvetica-Bold").font_size(10))("Claim & Patient", right_x, top)
    doc.font("Helvetica").font_size(10)
    _w(doc)(f"Claim Type: {_text(response['claimType']).replace('_', ' ')}", right_x,
             doc.y + 6, width=210)
    for label, key in (("Claim Reference", "claimReference"), ("Patient", "patientName"),
                       ("Insurer", "insurerName")):
        _w(doc)(f"{label}: {_text(response[key])}", right_x, doc.y + 4, width=210)
    doc.y = max(doc.y, top + 110)
    gap(0.5)
    doc.line(left, doc.y, 550, doc.y, "#d1d5db", 1)
    gap(0.75)
    _ensure(doc, 180)
    _w(doc.font("Helvetica-Bold").font_size(11))("Amount Summary", left, doc.y)
    gap(0.4)
    doc.font("Helvetica").font_size(10)
    shortfall = response["shortfallAmount"]
    for label, value in (
            ("Claimed Amount", _money(response["claimedAmount"])),
            ("Approved Amount", _money(response["approvedAmount"])),
            ("Deductions", _money(response["deductions"])),
            ("Settled Amount", _money(response["settledAmount"])),
            ("Shortfall (Patient Due)", _money(shortfall) if shortfall and shortfall > 0
             else "None"),
            ("Payment Mode", _text(response["paymentMode"])),
            ("Payment Reference", _text(response["paymentReference"]))):
        row = doc.y
        _w(doc)(label, left, row, width=180)
        _w(doc)(value, 300, row, width=250, align="right")
        gap(0.5)
    if (response["remarks"] or "").strip():
        _ensure(doc, 80)
        gap(0.8)
        _w(doc.font("Helvetica-Bold").font_size(11))("Remarks", left, doc.y)
        gap(0.3)
        _w(doc.font("Helvetica").font_size(10))(response["remarks"], left, doc.y, width=500)
    _ensure(doc, 40)
    gap(1.2)
    muted(f"Generated on {_day(date.today())}")


def _ensure(doc, height: float) -> None:
    if doc.y + height > doc.page.height - doc.page.margins["bottom"]:
        doc.add_page()


def build(response: dict) -> bytes:
    return pdf.render(lambda doc: _draw(doc, response))
