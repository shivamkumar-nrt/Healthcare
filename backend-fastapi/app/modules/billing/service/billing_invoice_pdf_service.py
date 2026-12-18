"""The printed invoice: billing-pdf.ts (letterhead, status band, parties, services, totals)."""

import re

from app.core import pdf
from app.modules.billing.repository import billing_repository as repo
from app.modules.billing.service import billing_common_service as common

_BOOKING = re.compile(r"\[source:procedure:([0-9a-f-]{36})\]", re.IGNORECASE)


def _visit(conn, invoice: dict) -> dict:
    """The doctor, date and branch of the visit, read from the booking for a procedure bill."""
    appointment = invoice["appointment"]
    if appointment:
        return {"doctor": common.person_name(appointment.get("doctor")),
                "department": (appointment.get("department") or {}).get("name"),
                "branch": (appointment.get("branch") or {}).get("name"),
                "date": appointment.get("appointmentDate"), "time": appointment.get("startTime")}
    match = _BOOKING.search(invoice["notes"] or "")
    booking = match and repo.find_booking(conn, invoice["tenantId"], match[1])
    if not booking:
        return {}
    doctor = repo.users(conn, [booking.get("doctorId")]).get(booking.get("doctorId"))
    branch = repo.keyed(conn, "branches", [booking["branchId"]]).get(booking["branchId"])
    booked = repo.keyed(conn, "appointments", [booking.get("appointmentId")]).get(
        booking.get("appointmentId"))
    department = booked and repo.keyed(conn, "departments", [booked["departmentId"]]).get(
        booked["departmentId"])
    return {"doctor": common.person_name(doctor), "branch": branch and branch["name"],
            "department": department and department["name"],
            "date": booking["scheduledDate"], "time": booking["scheduledTime"]}


_ONES = ["", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten",
         "Eleven", "Twelve", "Thirteen", "Fourteen", "Fifteen", "Sixteen", "Seventeen", "Eighteen",
         "Nineteen"]
_TENS = ["", "", "Twenty", "Thirty", "Forty", "Fifty", "Sixty", "Seventy", "Eighty", "Ninety"]

INK, INK_SOFT, INK_FAINT, PANEL_BG = pdf.INK, pdf.INK_SOFT, pdf.INK_FAINT, pdf.PANEL_BG
PAID_INK, PAID_BG, DUE_INK, DUE_BG = "#1f7a4d", "#e4f4ea", "#b42318", "#fdecea"
PART_INK, PART_BG = "#9a5b00", "#fdf1dc"
M, GAP = pdf.PAGE_MARGIN, 26
DISCLAIMER = ("This is a computer-generated invoice and needs no signature. Patient data handled in"
              " accordance with the DPDP Act, 2023.")


def _below_hundred(n: int) -> str:
    return _ONES[n] if n < 20 else " ".join(filter(None, (_TENS[n // 10], _ONES[n % 10])))


def _below_thousand(n: int) -> str:
    return " ".join(filter(None, (f"{_ONES[n // 100]} Hundred" if n // 100 else "",
                                  _below_hundred(n % 100) if n % 100 else "")))


def amount_in_words(amount: float) -> str:
    rupees = int(max(0, amount))
    paise = round((max(0, amount) - rupees) * 100)
    parts = []
    for value, label, fn in ((rupees // 10000000, "Crore", _below_thousand),
                             (rupees % 10000000 // 100000, "Lakh", _below_hundred),
                             (rupees % 100000 // 1000, "Thousand", _below_hundred)):
        if value:
            parts.append(f"{fn(value)} {label}")
    if rupees % 1000:
        parts.append(_below_thousand(rupees % 1000))
    words = " ".join(parts) or "Zero"
    return (f"Rupees {words} and {_below_hundred(paise)} Paise Only" if paise
            else f"Rupees {words} Only")


def payment_state(shown: dict) -> tuple[str, str, str]:
    status = (shown["status"] or "").lower()
    if shown["displayStatus"] == "Overdue":
        return "OVERDUE", DUE_INK, DUE_BG
    if shown["displayStatus"] == "Refund Pending":
        return "REFUND PENDING", INK_SOFT, PANEL_BG
    if status == "refunded":
        return "REFUNDED", INK_SOFT, PANEL_BG
    if status in ("cancelled", "void"):
        return "CANCELLED", INK_SOFT, PANEL_BG
    if shown["total"] <= 0:
        return "NO CHARGE", INK_SOFT, PANEL_BG
    if shown["amountDue"] <= 0:
        return "PAID", PAID_INK, PAID_BG
    if shown["amountPaid"] > 0:
        return "PARTLY PAID", PART_INK, PART_BG
    return "PAYMENT DUE", DUE_INK, DUE_BG


def line_description(description: str) -> str:
    text_ = pdf.printable(description)
    match = re.match(r"^(.*\((.+)\))\s+-\s+(.+)$", text_)
    if match and match[2].strip().lower() == match[3].strip().lower():
        return match[1].strip()
    return text_


def tax_rows(shown: dict) -> list[tuple[str, float]]:
    cgst = round(sum(i.get("cgstAmount") or 0 for i in shown["items"]) * 100) / 100
    sgst = round(sum(i.get("sgstAmount") or 0 for i in shown["items"]) * 100) / 100
    other = round((shown["tax"] - cgst - sgst) * 100) / 100
    return [r for r in (("CGST", cgst), ("SGST", sgst), ("Tax", other)) if r[1] > 0]


def payment_notes(payments: list) -> list[str]:
    notes: list[str] = []
    for p in sorted((p for p in payments if p["status"] == "success"),
                    key=lambda p: str(p["paidAt"] or "")):
        note = (p["notes"] or "").strip()
        if note and note not in notes:
            notes.append(note)
    return notes


def patient_note(notes: str | None) -> str:
    return pdf.printable(" ".join(
        line.strip() for line in (notes or "").split("\n")
        if line.strip() and not re.search(r"\[source:[^\]]*\]", line, re.IGNORECASE)))


def _draw(doc, scale, shown: dict, visit: dict, clinic: dict, invoice: dict) -> int:
    pdf_ = pdf
    currency = shown["currency"] if "currency" in shown else (invoice["currency"] or "INR")
    cash = lambda v: pdf_.format_amount(v, currency)
    label, ink, background = payment_state(shown)
    receipt = label in ("PAID", "REFUND PENDING")
    colour, width = clinic["primaryColor"], pdf_.content_width(doc)
    y = pdf_.draw_letterhead(
        doc, clinic, "INVOICE", "PAYMENT RECEIPT" if receipt else "BILL OF SERVICES",
        [pdf_.printable(shown["invoiceNumber"]), pdf_.format_long_date(shown["date"]),
         pdf_.printable(visit.get("branch"))])

    # Status band
    top = y + 12
    doc.rounded_rect(M, top, width, 30, 5, fill=PANEL_BG)
    doc.font("Helvetica-Bold").font_size(7.4)
    pill = doc.width_of(label, 1) + 18
    doc.rounded_rect(M + 10, top + 8, pill, 14, 7, fill=background)
    doc.fill_color(ink).write(label, M + 19, top + 11.5, character_spacing=1, line_break=False)
    if label == "NO CHARGE":
        summary = "Nothing to pay for this visit"
    elif receipt:
        summary = f"{cash(shown['amountPaid'])} received" + (
            f" on {pdf_.format_long_date(shown['paymentDate'])}" if shown["paymentDate"] else "")
    else:
        summary = f"{cash(shown['amountDue'])} due" + (
            f" by {pdf_.format_long_date(shown['dueDate'])}" if shown["dueDate"] else "")
    doc.font("Helvetica").font_size(9).fill_color(INK).write(
        summary, M + pill + 22, top + 10, width=width - pill - 40, line_break=False)
    y = top + 30

    # Parties
    column = (width - GAP) / 2
    right_x, top = M + column + GAP, y + 14
    left_y = pdf_.draw_section_label(doc, "Billed to", M, top, column, colour)
    doc.font("Helvetica-Bold").font_size(12.5).fill_color(INK).write(
        pdf_.printable(shown["patientName"]) or "Patient", M, left_y, width=column)
    age = shown.get("patientAge")
    age_gender = " · ".join(filter(None, ("" if age is None else f"{age} Y",
                                          pdf_.printable(shown.get("patientGender")))))
    number = shown.get("patientNumber")
    left_y = doc.y + 2
    for line, tone in ((age_gender, colour),
                       (f"Patient ID {pdf_.printable(number)}" if number else "", INK_FAINT),
                       (pdf_.printable(shown.get("patientPhone")), INK_SOFT),
                       (pdf_.printable(shown.get("patientEmail")), INK_SOFT)):
        if line:
            doc.font("Helvetica").font_size(8.4).fill_color(tone).write(line, M, left_y, width=column)
            left_y = doc.y + 1.5
    right_y = pdf_.draw_section_label(doc, "Visit", right_x, top, column, colour)
    when = " · ".join(filter(None, (pdf_.format_long_date(visit.get("date")),
                                    pdf_.format_clock_time(str(visit.get("time") or "")))))
    rows = [(pdf_.printable(visit.get("doctor") or shown.get("doctorName")), INK,
             "Helvetica-Bold", 11),
            (pdf_.printable(visit.get("department") or shown.get("department")), colour,
             "Helvetica", 8.4), (when, INK_SOFT, "Helvetica", 8.4),
            (f"Token {pdf_.printable(str(shown['consultationDisplayId']))}"
             if shown.get("consultationDisplayId") else "", INK_FAINT, "Helvetica", 8.4)]
    if not any(r[0] for r in rows):
        rows.append(("Clinic services", INK_SOFT, "Helvetica", 9))
    for line, tone, font, size in rows:
        if line:
            doc.font(font).font_size(size).fill_color(tone).write(line, right_x, right_y, width=column)
            right_y = doc.y + 1.5
    bottom = max(left_y, right_y)
    doc.line(M + column + GAP / 2, top, M + column + GAP / 2, bottom, pdf_.HAIRLINE, 0.6)
    y = bottom + 4

    # Services
    cursor = pdf_.draw_section_label(doc, "Services", M, y + 10, width, colour)
    columns = [("#", .06, "left"), ("DESCRIPTION", .42, "left"), ("QTY", .08, "right"),
               ("GST", .08, "right"), ("RATE", .18, "right"), ("AMOUNT", .18, "right")]
    widths = [c[1] * width for c in columns]
    xs = [M + sum(widths[:i]) for i in range(len(widths))]

    def header():
        nonlocal cursor
        doc.font("Helvetica-Bold").font_size(6.4).fill_color(INK_FAINT)
        for i, (name, _, align) in enumerate(columns):
            doc.write(name, xs[i], cursor, width=widths[i] - 8, align=align, character_spacing=1)
        cursor += 10
        pdf_.draw_hairline(doc, M, cursor, width)
        cursor += 6

    header()
    footer_top = doc.page.height - M - pdf_.FOOTER_BAND - 16
    if not shown["items"]:
        doc.font("Helvetica-Oblique").font_size(9).fill_color(INK_SOFT).write(
            "No items on this invoice", M, cursor, width=width)
        cursor = doc.y + 6
    for index, item in enumerate(shown["items"], 1):
        description = line_description(item["description"])
        doc.font("Helvetica-Bold").font_size(9)
        row = max(doc.height_of(description, widths[1] - 8), 11)
        if cursor + row > footer_top:
            doc.add_page()
            cursor = M
            header()
        doc.font("Courier").font_size(8.2).fill_color(INK_FAINT).write(
            f"{index:02d}", xs[0], cursor + .5, width=widths[0] - 8)
        doc.font("Helvetica-Bold").font_size(9).fill_color(colour).write(
            description, xs[1], cursor, width=widths[1] - 8)
        gst = item.get("gstPercent")
        for value, col in ((str(item["qty"]), 2), (f"{gst:g}%" if gst else "-", 3),
                           (cash(item["rate"]), 4), (cash(item["amount"]), 5)):
            doc.font("Helvetica-Bold" if col == 5 else "Helvetica").font_size(8.8).fill_color(
                INK if col == 5 else INK_SOFT).write(
                value, xs[col], cursor, width=widths[col] - 8, align="right")
        cursor += row + 7
        pdf_.draw_hairline(doc, M, cursor - 3.5, width)
    y = cursor

    footer_top = doc.page.height - M - pdf_.FOOTER_BAND - 12
    if y + 140 > footer_top:
        doc.add_page()
        y = M

    # Totals
    box_w = 220
    box_x, left_w, top = M + width - box_w, width - box_w - GAP, y + 10
    totals = [("Subtotal", cash(shown["subtotal"]), False, None)]
    if shown["discount"] > 0:
        totals.append(("Discount", cash(-shown["discount"]), False, None))
    totals += [(name, cash(value), False, None) for name, value in tax_rows(shown)]
    totals += [("Total", cash(shown["total"]), True, None),
               ("Paid", cash(shown["amountPaid"]), False, None),
               ("Balance due", cash(shown["amountDue"]) if shown["amountDue"] > 0 else "Nil", True,
                DUE_INK if shown["amountDue"] > 0 else PAID_INK)]
    box_h = len(totals) * 15 + 14
    doc.rounded_rect(box_x, top, box_w, box_h, 5, fill=PANEL_BG)
    row_y = top + 8
    for name, value, strong, tone in totals:
        if name == "Total":
            pdf_.draw_hairline(doc, box_x + 10, row_y - 3, box_w - 20)
        doc.font("Helvetica-Bold" if strong else "Helvetica").font_size(9.6 if strong else 8.8) \
            .fill_color(tone or (INK if strong else INK_SOFT))
        doc.write(name, box_x + 12, row_y, width=90, line_break=False)
        doc.write(value, box_x + 100, row_y, width=box_w - 112, align="right", line_break=False)
        row_y += 15
    left_y = top
    if currency.upper() == "INR" and shown["total"] > 0:
        left_y = pdf_.draw_section_label(doc, "Amount in words", M, left_y, left_w, colour)
        doc.font("Helvetica-Oblique").font_size(8.6).fill_color(INK).write(
            amount_in_words(shown["total"]), M, left_y, width=left_w)
        left_y = doc.y + 10
    paid_rows = [(k, pdf_.printable(v)) for k, v in (
        ("Method", shown["paymentMethod"]),
        ("Paid on", pdf_.format_date_time(shown["paymentDate"])),
        ("Transaction ID", shown["transactionId"])) if pdf_.printable(v)]
    paid_rows += [("Note", pdf_.printable(n)) for n in payment_notes(shown["payments"])
                  if pdf_.printable(n)]
    if paid_rows:
        left_y = pdf_.draw_section_label(doc, "Payment", M, left_y, left_w, colour)
        for name, value in paid_rows:
            doc.font("Helvetica").font_size(8.4).fill_color(INK_FAINT).write(
                name, M, left_y, width=80, line_break=False)
            doc.font("Courier" if name == "Transaction ID" else "Helvetica-Oblique"
                     if name == "Note" else "Helvetica").font_size(8.4).fill_color(INK).write(
                value[:1].upper() + value[1:] if name == "Method" else value,
                M + 82, left_y, width=left_w - 82)
            left_y = doc.y + 2
    y = max(top + box_h, left_y)

    note = patient_note(invoice["notes"])
    if note:
        if y + 40 > footer_top:
            doc.add_page()
            y = M
        y = pdf_.draw_section_label(doc, "Notes", M, y + 12, width, colour)
        doc.font("Helvetica").font_size(8.6).fill_color(INK_SOFT).write(note, M, y, width=width)
        y = doc.y
    by = pdf_.printable(common.person_name(invoice["createdByUser"]))  # not the list's "Patient" label
    issued = f"Issued {pdf_.format_date_time(invoice['createdAt'])} " + (f"by {by}" if by else "online")
    if y + 20 > footer_top:
        doc.add_page()
        y = M
    doc.font("Helvetica").font_size(7).fill_color(INK_FAINT).write(
        issued, M, y + 14, width=pdf_.content_width(doc), align="right")
    return pdf_.stamp_footers(doc, clinic, DISCLAIMER)


def build(engine, tenant: str, invoice_id: str) -> tuple[str, bytes]:
    with engine.connect() as conn:
        invoice = common.find(conn, tenant, invoice_id)
        shown = common.response(invoice, *common.calendar(conn, tenant))
        visit = _visit(conn, invoice)
        clinic = pdf.load_clinic_letterhead(conn, tenant)
    shown["currency"] = invoice["currency"] or "INR"
    content = pdf.render_fitted(lambda doc, scale: _draw(doc, scale, shown, visit, clinic, invoice))
    return f"{invoice['invoiceNumber']}.pdf", content
