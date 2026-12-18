"""The printed consultation documents (consultation-summary-pdf.ts, appointments-pdf.ts and the
print-templates), laid out as pdfkit does in NestJS.

`summary` and `prescription` print the same sheet, in the clinic's chosen design (classic,
minimal, rx-pad or bold) drawn from the summary view; `lab_orders` is the plain appointments-pdf
sheet. Status, headers, the `%PDF` signature and the file names match NestJS.
"""

import re
from datetime import date, datetime
from types import SimpleNamespace

from sqlalchemy.engine import Engine

from app.core import pdf
from app.modules.appointments.service import appointments_journey_service as journey
from app.modules.appointments.service import appointments_mapper_service as mapper
from app.modules.consultation_summary.repository import consultation_summary_repository as repo
from app.modules.consultation_summary.service import consultation_summary_view_service as sv
from app.modules.consultation_summary.service import consultation_summary_print_bold_service as print_bold
from app.modules.consultation_summary.service import consultation_summary_print_minimal_service as print_minimal
from app.modules.consultation_summary.service import consultation_summary_print_rx_pad_service as print_rx_pad
from app.modules.consultation_summary.service.consultation_summary_print_kit_service import circle, gheight, gtext, image_size

INK, INK_SOFT, INK_FAINT, HAIRLINE = pdf.INK, pdf.INK_SOFT, pdf.INK_FAINT, pdf.HAIRLINE
CALLOUT_BG, CHIP_BG, CHIP_INK = "#f7f2f6", "#fdeef0", "#a83f52"
M, GAP, BLOCK_GAP, LABEL_H, SIGNATURE_BAND = pdf.PAGE_MARGIN, 26, 6, 16, 34
FOOTER_NOTE = ("Prescription valid for the duration stated. Medicines to be dispensed against this"
               " record only. Patient data handled in accordance with the DPDP Act, 2023.")
_RENDERERS = {"minimal": print_minimal, "rx-pad": print_rx_pad, "bold": print_bold}


def _t(value) -> str:
    return sv.plain(value) if value not in (None, "") else ""


# -- classic drawing primitives (consultation-summary-pdf.ts) ----------------------------------

def _measure(doc, value, width, size=9.2, font="Helvetica") -> float:
    return gheight(doc, _t(value), width, size, font, 2.4)


def _body(doc, value, x, y, width, size=9.2, colour=INK, font="Helvetica", gap=2.4) -> float:
    doc.font(font).font_size(size).fill_color(colour)
    return gtext(doc, _t(value), x, y, width, gap)


def _bullets(doc, lines, x, y, width, colour) -> float:
    cursor = y
    for line in lines:
        circle(doc, x + 2.2, cursor + 4.4, 1.6, colour)
        doc.font("Helvetica").font_size(9.2).fill_color(INK)
        cursor = gtext(doc, _t(line), x + 11, cursor, width - 11, 2.4) + 3
    return cursor


def _chips(doc, values, x, y, width) -> float:
    cx, cy = x, y
    for value in values:
        doc.font("Helvetica-Bold").font_size(8)
        chip = _t(value)
        w = doc.width_of(chip) + 16
        if cx + w > x + width:
            cx, cy = x, cy + 20
        doc.rounded_rect(cx, cy, w, 15, 3, fill=CHIP_BG)
        doc.fill_color(CHIP_INK).write(chip, cx + 8, cy + 4, line_break=False)
        cx += w + 6
    return cy + 15


def _label(doc, label, x, y, width, colour) -> float:
    doc.font("Helvetica-Bold").font_size(6.8).fill_color(colour).write(
        label.upper(), x, y, character_spacing=1.3, width=width, line_break=False)
    w = doc.width_of(label.upper(), 1.3) + 8
    if w < width:
        pdf.draw_hairline(doc, x + w, y + 3.5, width - w)
    return y + 14


def _para(doc, label, value):
    if not _t(value):
        return None
    return (label, lambda x, y, w: _body(doc, value, x, y, w), lambda w: _measure(doc, value, w))


def _bullet_block(doc, label, values, colour):
    lines = [v for v in map(_t, values) if v]
    if not lines:
        return None
    return (label, lambda x, y, w: _bullets(doc, lines, x, y, w, colour),
            lambda w: sum(_measure(doc, l, w - 11) + 3 for l in lines))


def _two_column(doc, left, right, y, colour) -> float:
    width = pdf.content_width(doc)
    col = (width - GAP) / 2
    right_x = M + col + GAP

    def height(blocks):
        return sum(LABEL_H + b[2](col) + BLOCK_GAP for b in blocks if b)

    needed = max(height(left), height(right))
    footer_top = doc.page.height - M - pdf.FOOTER_BAND - 8
    if needed > 0 and y + needed > footer_top and y > M + 40:
        doc.add_page()
        y = M

    def run(blocks, x):
        cursor = y
        for block in blocks:
            if block:
                cursor = _label(doc, block[0], x, cursor, col, colour)
                cursor = block[1](x, cursor, col) + BLOCK_GAP
        return cursor

    return max(run(left, M), run(right, right_x))


def _letterhead(doc, view, logo) -> float:
    clinic, right, top = view["clinic"], doc.page.width - M, M
    left_y, drawn = top, False
    if logo:
        try:
            doc.image(logo, M, top, (170, 42))
            left_y, drawn = top + 46, True
        except (ValueError, KeyError):
            pass
    if not drawn:
        doc.font("Helvetica-Bold").font_size(19).fill_color(clinic["primaryColor"])
        left_y = gtext(doc, clinic["clinicName"], M, top, 260) + 1
    if clinic["tagline"]:
        doc.font("Helvetica").font_size(7).fill_color(INK_SOFT)
        left_y = gtext(doc, clinic["tagline"].upper(), M, left_y, 260, 0, spacing=1.1) + 3
    if clinic["locality"]:
        doc.font("Helvetica").font_size(6.8).fill_color(INK_FAINT)
        gtext(doc, clinic["locality"].upper(), M, left_y, 260, 0, spacing=1.2)
    title_w = 220
    title_x = right - title_w
    doc.font("Helvetica-Bold").font_size(11).fill_color(clinic["primaryColor"])
    end = gtext(doc, view["title"], title_x, top + 2, title_w, 0, "right", 1.1)
    doc.font("Helvetica").font_size(7.2).fill_color(INK_SOFT)
    end = gtext(doc, view["subtitle"], title_x, end + 1, title_w, 0, "right", 1.4)
    meta_y = end + 8
    for line in filter(None, (view["date"], f"Ref {view['reference']}" if view["reference"]
                              else "", view["branchName"])):
        doc.font("Courier").font_size(7.6).fill_color(INK_SOFT)
        meta_y = gtext(doc, line, title_x, meta_y, title_w, 0, "right") + 1
    rule_y = max(left_y + 16, meta_y + 8)
    pdf.draw_brand_rule(doc, rule_y, clinic)
    return rule_y + pdf.RULE_HEIGHT


def _strip(doc, view, y) -> float:
    clinic = view["clinic"]
    if not clinic["consultants"]:
        return y
    box_y, height = y + 9, 22
    doc.line_width(0.6)
    doc.rounded_rect(M, box_y, pdf.content_width(doc), height, 4, stroke=HAIRLINE)
    label = clinic["consultantLabel"]
    doc.font("Helvetica-Bold").font_size(6.6).fill_color(clinic["primaryColor"]).write(
        label, M + 12, box_y + 9, character_spacing=1.2, line_break=False)
    cx = M + 12 + doc.width_of(label, 1.2) + 14
    doc.font("Helvetica").font_size(8.4)
    for index, name in enumerate(clinic["consultants"]):
        if index:
            doc.fill_color(clinic["accentColor"]).write("•", cx, box_y + 8, line_break=False)
            cx += 10
        doc.fill_color(INK_SOFT).write(name, cx, box_y + 8, line_break=False)
        cx += doc.width_of(name) + 10
    return box_y + height


def _parties(doc, view, y) -> float:
    clinic, patient, doctor = view["clinic"], view["patient"], view["doctor"]
    col = (pdf.content_width(doc) - GAP) / 2
    right_x, top = M + col + GAP, y + 13
    doc.font("Helvetica-Bold").font_size(13.5).fill_color(INK)
    end = gtext(doc, patient["name"], M, top, col)
    doc.font("Helvetica").font_size(8.6).fill_color(clinic["primaryColor"])
    end = gtext(doc, patient["ageGender"], M, end + 2, col)
    doc.font("Helvetica").font_size(7.8).fill_color(INK_FAINT)
    end = gtext(doc, patient["idLine"], M, end + 3, col)
    if patient["vitals"]:
        doc.fill_color(INK_SOFT)
        end = gtext(doc, patient["vitals"], M, end + 2, col)
    left_bottom = end
    doc.font("Helvetica-Bold").font_size(13.5).fill_color(INK)
    end = gtext(doc, doctor["name"], right_x, top, col)
    doc.font("Helvetica").font_size(8.6).fill_color(clinic["primaryColor"])
    end = gtext(doc, doctor["credentials"], right_x, end + 2, col)
    doc.font("Helvetica").font_size(7.8).fill_color(INK_FAINT)
    end = gtext(doc, doctor["visitLine"], right_x, end + 3, col)
    bottom = max(left_bottom, end)
    doc.line(M + col + GAP / 2, top - 2, M + col + GAP / 2, bottom, HAIRLINE, 0.6)
    return bottom + 2


_RX_COLUMNS = (("MEDICINE", .3), ("DOSE", .12), ("FREQUENCY", .17), ("DURATION", .12),
               ("INSTRUCTIONS", .29))


def _rx_table(doc, view, colour, y) -> float:
    width = pdf.content_width(doc)
    cursor = _label(doc, "Prescription", M, y, width, colour)
    widths = [c[1] * width for c in _RX_COLUMNS]
    xs = [M + sum(widths[:i]) for i in range(5)]
    doc.font("Helvetica-Bold").font_size(6.4).fill_color(INK_FAINT)
    for i, (name, _) in enumerate(_RX_COLUMNS):
        doc.write(name, xs[i], cursor, width=widths[i] - 8, character_spacing=1,
                 line_break=False)
    cursor += 10
    pdf.draw_hairline(doc, M, cursor, width)
    cursor += 6
    items = view["prescriptions"]
    if not items:
        doc.font("Helvetica-Oblique").font_size(9).fill_color(INK_SOFT)
        return gtext(doc, "No medicines prescribed", M, cursor, width) + 8
    for item in items:
        cells = [item["dose"], item["frequency"], item["duration"], item["instructions"]]
        name_h = _measure(doc, item["medicine"], widths[0] - 8, 9, "Helvetica-Bold")
        row = max(name_h + (10 if item["subLine"] else 0),
                  _measure(doc, cells[0], widths[1] - 8, 8.4, "Courier"),
                  _measure(doc, cells[1], widths[2] - 8, 8.6),
                  _measure(doc, cells[2], widths[3] - 8, 8.4, "Courier"),
                  _measure(doc, cells[3], widths[4] - 8, 8.6))
        if cursor + row > doc.page.height - M - pdf.FOOTER_BAND - 20:
            doc.add_page()
            cursor = M
        end = _body(doc, item["medicine"], xs[0], cursor, widths[0] - 8, 9, colour,
                    "Helvetica-Bold", gap=0)
        if item["subLine"]:
            _body(doc, item["subLine"], xs[0], end + 1, widths[0] - 8, 7.4, INK_FAINT, gap=0)
        for text_, col, font, size, tone in (
                (cells[0], 1, "Courier", 8.4, INK_SOFT), (cells[1], 2, "Helvetica", 8.6, INK),
                (cells[2], 3, "Courier", 8.4, INK_SOFT), (cells[3], 4, "Helvetica", 8.6, INK_SOFT)):
            _body(doc, text_, xs[col], cursor, widths[col] - 8, size, tone, font, gap=0)
        cursor += row + 5
        pdf.draw_hairline(doc, M, cursor - 3, width)
    return cursor + 2


def _callout(doc, lines, colour, y) -> float:
    body = " ".join(l for l in map(_t, lines) if l)
    if not body:
        return y
    width = pdf.content_width(doc)
    inner = width - 34
    height = _measure(doc, body, inner, 8.4) + 26
    doc.rect(M, y, width, height, fill=CALLOUT_BG)
    doc.rect(M, y, 3, height, fill=colour)
    doc.font("Helvetica-Bold").font_size(6.6).fill_color(colour)
    end = gtext(doc, "COMPLICATION OR REACTION", M + 18, y + 9, inner, 0, spacing=1.2)
    _body(doc, body, M + 18, end + 3, inner, 8.4, INK_SOFT, gap=2)
    return y + height


def _signature(doc, view, y) -> float:
    width = 190
    x = doc.page.width - M - width
    line_y = y + 10
    pdf.draw_hairline(doc, x, line_y, width)
    doc.font("Helvetica-Bold").font_size(9.2).fill_color(INK)
    end = gtext(doc, view["doctor"]["name"], x, line_y + 6, width, 0, "right")
    doc.font("Helvetica").font_size(7.6).fill_color(INK_SOFT)
    return gtext(doc, view["doctor"]["signatureTitle"], x, end + 1, width, 0, "right")


def _page_room(doc, y, needed) -> float:
    if y + needed > doc.page.height - M - pdf.FOOTER_BAND - 8:
        doc.add_page()
        return M
    return y


def _split_diagnosis(entry: dict) -> tuple[str, str | None]:
    return entry["name"], entry["code"]


def _draw_classic(doc, view, logo) -> int:
    colour, content = view["clinic"]["primaryColor"], view["content"]
    y = _letterhead(doc, view, logo)
    y = _strip(doc, view, y)
    y = _parties(doc, view, y)

    diagnoses = view["diagnoses"]

    def diag_render(x, top, width):
        cursor = top
        for entry in diagnoses:
            name, code = _split_diagnosis(entry)
            doc.font("Helvetica").font_size(9.4).fill_color(INK)
            end = gtext(doc, name, x, cursor, width, 0)
            if code:
                tail = doc._wrap(name, width, 0)
                last = doc.width_of(tail[-1]) if tail else 0
                doc.font("Courier").font_size(8).fill_color(INK_FAINT).write(
                    f"  ({code})", x + last, end - doc.line_height("Helvetica", 9.4),
                    line_break=False)
            cursor = end + 2
        return cursor

    diag_block = ("Diagnosis", diag_render, lambda w: sum(
        _measure(doc, e["name"] + (f" ({e['code']})" if e["code"] else ""), w, 9.4) + 2
        for e in diagnoses)) if diagnoses else None
    severity = view["severity"]

    def sev_render(x, top, width):
        cursor = top
        if severity["headline"]:
            cursor = _body(doc, severity["headline"], x, cursor, width, 9.4)
        if severity["scores"]:
            cursor = _body(doc, severity["scores"], x, cursor + 2, width, 8.2, INK_FAINT,
                           "Courier")
        return cursor

    sev_block = ("Severity", sev_render, lambda w: _measure(doc, severity["headline"], w, 9.4)
                 + _measure(doc, severity["scores"], w, 8.2) + 4) if severity else None
    allergy_block = ("Allergy alerts", lambda x, t, w: _chips(doc, content["allergies"], x, t, w),
                     lambda w: 34) if content["allergies"] else None
    y = _two_column(doc, [
        _para(doc, "Chief complaint", view["chiefComplaint"]),
        _bullet_block(doc, "Symptoms", content["symptoms"], colour),
        _para(doc, "Examination", content["examination"]), allergy_block],
        [diag_block, sev_block,
         _bullet_block(doc, "Investigations advised", content["investigations"], colour),
         _para(doc, "Clinical notes", content["clinicalNotes"])], y + 5, colour)
    y = _rx_table(doc, view, colour, y + 2)
    y = _two_column(doc, [
        _bullet_block(doc, "Procedures", content["procedures"], colour) if content["procedures"]
        else _para(doc, "Procedures", "No procedures recorded")],
        [_para(doc, "Follow-up", "\n".join(content["followUp"])) if content["followUp"] else None,
         _para(doc, "Payment", "\n".join(content["payment"])) if content["payment"] else None],
        y + 3, colour)
    if content["advice"]:
        width = pdf.content_width(doc)
        y = _page_room(doc, y, LABEL_H + sum(_measure(doc, l, width - 11) + 3
                                             for l in content["advice"]))
        y = _label(doc, "Advice", M, y + 2, width, colour)
        y = _bullets(doc, content["advice"], M, y, width, colour) + 8
    callout = view["complicationNotice"]
    height = _measure(doc, " ".join(callout), pdf.content_width(doc) - 34, 8.4) + 26
    if y + height + 4 > doc.page.height - M - pdf.FOOTER_BAND - 8:
        doc.add_page()
        y = M
    y = _callout(doc, callout, colour, y + 2)
    if y + SIGNATURE_BAND > doc.page.height - M - pdf.FOOTER_BAND:
        doc.add_page()
        y = M
    _signature(doc, view, y)
    return pdf.stamp_footers(doc, view["clinic"], FOOTER_NOTE)


# -- loading (appointments.service.ts loadConsultationSummary + resolvePrintSettings) ----------

def _load(engine: Engine, tenant_id: str, appointment_id: str, requested=None):
    with engine.connect() as conn:
        appointment = mapper.find(conn, tenant_id, appointment_id)
        detail = mapper.prescription_detail(appointment)
        clinic = sv._letterhead(conn, tenant_id)
        clinic["logo"] = pdf.read_tenant_upload_image(clinic["logoUrl"], tenant_id)
        extras = {
            "clinic": clinic,
            "payment": sv._payment(conn, tenant_id, appointment["id"]),
            "procedures": journey.procedures(conn, SimpleNamespace(tenant_id=tenant_id),
                                             appointment_id),
            "reference": appointment["tokenNumber"],
            "severity": sv._severity(conn, tenant_id, appointment),
            "doctor": sv._doctor(conn, tenant_id, appointment["doctorId"]),
        }
        setting = repo.layout_setting(conn, tenant_id)
    stored = setting and setting["printTemplate"]
    template = requested if requested in sv.PRINT_TEMPLATES else (
        stored if stored in sv.PRINT_TEMPLATES else "classic")
    sections = (setting or {}).get("sections")
    hidden = {s for s in sv.PRINTABLE_SECTIONS
              if isinstance(sections, dict) and isinstance(sections.get(s), dict)
              and sections[s].get("showInPrint") is False}
    detail, extras = sv.omit_unprinted(detail, extras, hidden)
    return detail, extras, sv.build_view(detail, extras, template), template


def _render_sheet(engine: Engine, tenant_id: str, appointment_id: str, requested=None):
    detail, extras, view, template = _load(engine, tenant_id, appointment_id, requested)
    logo = extras["clinic"].get("logo")
    renderer = _RENDERERS.get(template)
    if renderer:
        return detail, renderer.render(view, logo)
    return detail, pdf.render_fitted(lambda doc, scale: _draw_classic(doc, view, logo))


def summary(engine: Engine, tenant_id: str, appointment_id: str,
            requested=None) -> tuple[str, bytes]:
    detail, content = _render_sheet(engine, tenant_id, appointment_id, requested)
    return f"consultation-summary-{detail['context']['appointmentId']}.pdf", content


def prescription(engine: Engine, tenant_id: str, appointment_id: str) -> tuple[str, bytes]:
    """The prescription is the summary, in the same design; only the file name differs."""
    _, content = _render_sheet(engine, tenant_id, appointment_id)
    return f"prescription-{appointment_id}.pdf", content


# -- lab orders (appointments-pdf.ts buildLabOrdersPdf) ------------------------------------------

_MONTHS = ("Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sept", "Oct", "Nov", "Dec")
_NONE = "--"


def _display(value, fallback=_NONE) -> str:
    return (str(value).strip() if value is not None else "") or fallback


def _list(values, fallback=_NONE) -> str:
    return ", ".join(v for v in (str(x).strip() for x in values or []) if v) or fallback


def _date_label(value) -> str:
    if not value:
        return _NONE
    try:
        moment = value if isinstance(value, (date, datetime)) else datetime.fromisoformat(
            str(value).replace("Z", "+00:00"))
    except ValueError:
        return _NONE
    return f"{moment.day:02d} {_MONTHS[moment.month - 1]} {moment.year}"


def _date_time_label(value) -> str:
    if not value:
        return _NONE
    try:
        moment = value if isinstance(value, datetime) else datetime.fromisoformat(
            str(value).replace("Z", "+00:00")) if not isinstance(value, date) else datetime(
            value.year, value.month, value.day)
    except ValueError:
        return _NONE
    hour = moment.hour % 12 or 12
    return (f"{moment.day:02d} {_MONTHS[moment.month - 1]} {moment.year}, {hour:02d}:"
            f"{moment.minute:02d} {'pm' if moment.hour >= 12 else 'am'}")


def _time_label(value) -> str:
    value = (value or "").strip()
    if not value:
        return ""
    if re.search(r"[AP]M$", value, re.I):
        return value
    parts = value.split(":")
    try:
        hours, minutes = int(parts[0]), int(parts[1])
    except (ValueError, IndexError):
        return value
    if not (0 <= hours <= 23 and 0 <= minutes <= 59):
        return value
    return f"{hours % 12 or 12:02d}:{minutes:02d} {'PM' if hours >= 12 else 'AM'}"


def _time_range(start, end) -> str:
    a, b = _time_label(start), _time_label(end)
    return f"{a} - {b}" if a and b else a or b


def _move_down(doc, lines=1.0) -> None:
    doc.y += lines * doc.line_height()


def _ensure(doc, height) -> None:
    if doc.y + height > doc.page.height - doc.page.margins["bottom"]:
        doc.add_page()


def _muted(doc, value) -> None:
    doc.fill_color("#6b7280").font_size(9).write(value)
    doc.fill_color("#111827")


def _section(doc, title, body, min_height=40) -> None:
    _ensure(doc, min_height)
    _move_down(doc, 0.6)
    doc.font("Helvetica-Bold").font_size(11).write(title)
    _move_down(doc, 0.2)
    doc.font("Helvetica").font_size(10).write(body or _NONE, width=500)


def _draw_lab_orders(doc, detail) -> None:
    ctx, patient = detail["context"], detail["patient"]
    doc.font("Helvetica-Bold").font_size(22).write("Lab Orders Sheet")
    _muted(doc, f"{_display(ctx['branchName'])} • {_display(ctx['departmentName'])}")
    _move_down(doc, 0.8)
    left_x, right_x, top = doc.page.margins["left"], 330, doc.y
    doc.font("Helvetica-Bold").font_size(10).write("Consultation", left_x, top)
    doc.font("Helvetica").font_size(10)
    for value in (f"Appointment ID: {ctx['appointmentId']}",
                  f"Date: {_date_label(ctx['appointmentDate'])}",
                  f"Time: {_time_range(ctx['startTime'], ctx['endTime']) or _NONE}",
                  f"Doctor: {_display(ctx['doctorName'])}"):
        doc.write(value, left_x, doc.y + (6 if value.startswith("Appointment") else 4), width=220)
    doc.font("Helvetica-Bold").font_size(10).write("Patient", right_x, top)
    doc.font("Helvetica").font_size(10)
    age = patient["patientAge"]
    for value in (f"Name: {patient['patientName']}", f"UHID: {_display(patient['patientNumber'])}",
                  f"Age / Gender: {_NONE if age is None else age} / "
                  f"{_display(patient['patientGender'])}",
                  f"Phone: {_display(patient['phone'])}"):
        doc.write(value, right_x, doc.y + (6 if value.startswith("Name") else 4), width=220)
    doc.y = max(doc.y, top + 95)
    _section(doc, "Clinical Context", "\n".join((
        f"Chief Complaint: {_display(ctx['chiefComplaint'])}",
        f"Diagnosis: {_list(detail['diagnosis'])}",
        f"Additional Notes: {_display(detail['additionalNotes'])}")), 80)
    tests = detail["followUpTests"]
    _section(doc, "Ordered Tests", "\n".join(f"{i}. {t}" for i, t in enumerate(tests, 1))
             if tests else "No lab orders recorded for this consultation.", 90)
    _section(doc, "Monitoring Instructions", _list(detail["followUpMonitoring"]), 50)
    _section(doc, "Precautions", _list(detail["precautions"]))
    _move_down(doc, 1)
    _muted(doc, f"Lab sheet generated {_date_time_label(ctx['appointmentDate'])}")


def lab_orders(engine: Engine, tenant_id: str, appointment_id: str) -> tuple[str, bytes]:
    with engine.connect() as conn:
        detail = mapper.prescription_detail(mapper.find(conn, tenant_id, appointment_id))
    content = pdf.render(lambda doc: _draw_lab_orders(doc, detail))
    return f"lab-orders-{detail['context']['appointmentId']}.pdf", content
