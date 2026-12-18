"""The "Modern Minimal" consultation sheet (print-templates/minimal.pdf.ts), drawn from the view."""

from app.core import pdf
from app.modules.consultation_summary.service.consultation_summary_print_kit_service import circle, gheight, gtext

MARGIN, GUTTER, ROW_PAD = 48, 110, 9
INK, SOFT, GREY, FAINT, HAIRLINE, ALERT = ("#1f2328", "#4b5563", "#6b7280", "#9ca3af", "#e5e7eb",
                                           "#dc2626")
BODY_SIZE, LINE_GAP = 9.2, 2.4
LEGAL_LINE = ("Prescription valid for the duration stated. Medicines to be dispensed against this"
              " record only. Patient data handled in accordance with the DPDP Act, 2023.")
RX_COLUMNS = (("Medicine", .3), ("Dose", .13), ("Frequency", .18), ("Duration", .12),
              ("Instructions", .27))
CELL_SIZE = 8.6


def _width(doc) -> float:
    return doc.page.width - MARGIN * 2


def _hairline(doc, x, y, width) -> None:
    doc.line(x, y, x + width, y, HAIRLINE, 0.5)


def _measure(doc, value, width, size=BODY_SIZE, font="Helvetica", gap=LINE_GAP) -> float:
    return gheight(doc, value, width, size, font, gap)


def _label(doc, label, x, y, width, colour=GREY) -> float:
    doc.font("Helvetica-Bold").font_size(6.4).fill_color(colour)
    return gtext(doc, label.upper(), x, y, width, 0, spacing=1.2)


def _para(doc, value, x, y, width, size=BODY_SIZE, colour=INK, font="Helvetica") -> float:
    doc.font(font).font_size(size).fill_color(colour)
    return gtext(doc, value, x, y, width, LINE_GAP)


class _Row:
    def __init__(self, label, height, draw):
        self.label, self.height, self.draw = label, height, draw


def _paragraph_row(doc, label, value):
    if not value:
        return None
    return _Row(label, lambda w: _measure(doc, value, w),
                lambda x, y, w: _para(doc, value, x, y, w))


def _lines_row(doc, label, values):
    return _paragraph_row(doc, label, "\n".join(v for v in values if v))


def _bullet_row(doc, label, values, colour):
    items = [v for v in values if v]
    if not items:
        return None

    def draw(x, y, width):
        cursor = y
        for index, item in enumerate(items):
            if index:
                cursor += 3
            circle(doc, x + 2, cursor + 4.6, 1.5, colour)
            cursor = _para(doc, item, x + 12, cursor, width - 12)
        return cursor
    return _Row(label, lambda w: sum(_measure(doc, i, w - 12) + (3 if n else 0)
                                     for n, i in enumerate(items)), draw)


def _allergy_row(doc, allergies):
    items = [a for a in allergies if a]
    if not items:
        return None
    line_height = BODY_SIZE + LINE_GAP + 2

    def layout(width):
        doc.font("Helvetica").font_size(BODY_SIZE)
        x, line, placed = 0.0, 0, []
        for item in items:
            item_width = min(doc.width_of(item), width - 10)
            if x > 0 and x + 10 + item_width > width:
                x, line = 0.0, line + 1
            placed.append((item, x, line, item_width))
            x += 10 + item_width + 16
        return placed

    def height(width):
        return (layout(width)[-1][2] + 1) * line_height - 2

    def draw(x, y, width):
        placed = layout(width)
        for item, dx, line, item_width in placed:
            top = y + line * line_height
            circle(doc, x + dx + 2.5, top + 4.6, 2, ALERT)
            doc.font("Helvetica").font_size(BODY_SIZE).fill_color(INK).write(
                item, x + dx + 10, top, width=item_width + 1, line_break=False)
        return y + (placed[-1][2] + 1) * line_height - 2
    return _Row("Allergies", height, draw)


def _diagnosis_row(doc, diagnoses):
    if not diagnoses:
        return None
    line_of = lambda e: f"{e['name']}   {e['code']}" if e["code"] else e["name"]  # noqa: E731

    def draw(x, y, width):
        cursor = y
        for index, entry in enumerate(diagnoses):
            if index:
                cursor += 2
            doc.font("Helvetica").font_size(BODY_SIZE).fill_color(INK)
            end = gtext(doc, entry["name"], x, cursor, width, LINE_GAP)
            if entry["code"]:
                lines = doc._wrap(entry["name"], width, 0)
                tail = doc.width_of(lines[-1]) if lines else 0
                last_y = end - (doc.line_height("Helvetica", BODY_SIZE) + LINE_GAP)
                doc.font("Courier").font_size(8).fill_color(FAINT).write(
                    f"   {entry['code']}", x + tail, last_y, line_break=False)
            cursor = end
        return cursor
    return _Row("Diagnosis", lambda w: sum(_measure(doc, line_of(e), w) + (2 if n else 0)
                                           for n, e in enumerate(diagnoses)), draw)


def _severity_row(doc, severity):
    if not severity:
        return None
    headline, scores = severity["headline"], severity["scores"]

    def draw(x, y, width):
        cursor = y
        if headline:
            cursor = _para(doc, headline, x, cursor, width)
        if scores:
            cursor = _para(doc, scores, x, cursor + (2 if headline else 0), width, 8, FAINT,
                           "Courier")
        return cursor
    return _Row("Severity", lambda w: _measure(doc, headline, w)
                + (2 if headline and scores else 0) + _measure(doc, scores, w, 8, "Courier"),
                draw)


# -- page furniture ----------------------------------------------------------------------------

def _address_line(view) -> str:
    return " · ".join(p for p in [
        *[": ".join(x for x in (a["label"], ", ".join(l for l in a["lines"] if l)) if x)
          for a in view["clinic"]["addresses"]],
        view["clinic"]["website"] or "", view["clinic"]["legalName"] or ""] if p)


def _footer_lines(view):
    consultants = view["clinic"]["consultants"]
    lines = [(_address_line(view), 6.8, GREY),
             (f"Consultants: {' · '.join(consultants)}" if consultants else "", 6.8, GREY),
             (LEGAL_LINE, 6.2, FAINT)]
    return [l for l in lines if l[0]]


def _footer_height(doc, view) -> float:
    width = _width(doc)
    return 9 + sum(_measure(doc, v, width, s, "Helvetica", 1.2) + 3
                   for v, s, _ in _footer_lines(view))


def _draw_footer(doc, view, height) -> None:
    width = _width(doc)
    top = doc.page.height - MARGIN - 1 - height
    _hairline(doc, MARGIN, top, width)
    cursor = top + 9
    for value, size, colour in _footer_lines(view):
        doc.font("Helvetica").font_size(size).fill_color(colour)
        cursor = gtext(doc, value, MARGIN, cursor, width, 1.2) + 3


def _draw_header(doc, view, logo) -> float:
    width = _width(doc)
    right, top, identity = MARGIN + width, MARGIN, width * 0.55
    left_y, drawn = top, False
    if logo:
        try:
            doc.image(logo, MARGIN, top, (160, 40))
            left_y, drawn = top + 44, True
        except (ValueError, KeyError):
            pass
    if not drawn:
        doc.font("Helvetica-Bold").font_size(18).fill_color(INK)
        left_y = gtext(doc, view["clinic"]["clinicName"], MARGIN, top, identity) + 2
    if view["clinic"]["tagline"]:
        left_y = _para(doc, view["clinic"]["tagline"], MARGIN, left_y, identity, 7.8, GREY) + 1
    if view["clinic"]["locality"]:
        left_y = _para(doc, view["clinic"]["locality"], MARGIN, left_y, identity, 7.2, FAINT)
    meta_width, right_y = 180, top + 2
    for line in filter(None, (view["date"], f"Ref {view['reference']}" if view["reference"]
                              else "", view["branchName"])):
        doc.font("Helvetica").font_size(7.8).fill_color(GREY)
        right_y = gtext(doc, line, right - meta_width, right_y, meta_width, 0, "right") + 1.5
    y = max(left_y, right_y) + 20
    y = _label(doc, view["title"], MARGIN, y, width) + 5
    doc.font("Helvetica").font_size(20).fill_color(INK)
    bottom = gtext(doc, "Consultation summary", MARGIN, y, width)
    doc.rect(MARGIN - 18, top, 3, bottom - top - 2, fill=view["clinic"]["primaryColor"])
    rule = bottom + 12
    _hairline(doc, MARGIN, rule, width)
    return rule


def _meta_grid(doc, view, y) -> float:
    width = _width(doc)
    gap = 24
    column = (width - gap * 2) / 3
    top = y + 14
    columns = [
        ("Patient", view["patient"]["name"], [view["patient"]["ageGender"],
                                              view["patient"]["idLine"],
                                              view["patient"]["vitals"]]),
        ("Doctor", view["doctor"]["name"], [view["doctor"]["credentials"]]),
        ("Visit", "", [view["doctor"]["visitLine"]])]
    bottom = top
    for index, (label, name, lines) in enumerate(columns):
        x = MARGIN + index * (column + gap)
        cursor = _label(doc, label, x, top, column, FAINT) + 5
        if name:
            doc.font("Helvetica-Bold").font_size(10.5).fill_color(INK)
            cursor = gtext(doc, name, x, cursor, column) + 2
        for line in filter(None, lines):
            cursor = _para(doc, line, x, cursor, column, 8, SOFT) + 1
        bottom = max(bottom, cursor)
    rule = bottom + 12
    _hairline(doc, MARGIN, rule, width)
    return rule


def _draw(doc, view: dict, logo) -> int:
    colour, content, width = view["clinic"]["primaryColor"], view["content"], _width(doc)
    footer = _footer_height(doc, view)
    limit = lambda: doc.page.height - MARGIN - 1 - footer - 16  # noqa: E731

    def new_page():
        doc.add_page()
        return MARGIN

    y = _meta_grid(doc, view, _draw_header(doc, view, logo))

    def draw_rows(rows):
        nonlocal y
        body_width = width - GUTTER
        for row in rows:
            if not row:
                continue
            height = row.height(body_width)
            if y + ROW_PAD * 2 + height > limit() and y > MARGIN + 40:
                y = new_page()
            top = y + ROW_PAD
            _label(doc, row.label, MARGIN, top + 1.6, GUTTER - 12)
            bottom = row.draw(MARGIN + GUTTER, top, body_width)
            y = bottom + ROW_PAD - LINE_GAP
            _hairline(doc, MARGIN, y, width)

    draw_rows([
        _paragraph_row(doc, "Chief complaint", view["chiefComplaint"]),
        _bullet_row(doc, "Symptoms", content["symptoms"], colour),
        _paragraph_row(doc, "Examination", content["examination"]),
        _diagnosis_row(doc, view["diagnoses"]), _severity_row(doc, view["severity"]),
        _allergy_row(doc, content["allergies"]),
        _bullet_row(doc, "Investigations", content["investigations"], colour),
        _paragraph_row(doc, "Clinical notes", content["clinicalNotes"])])

    widths = [c[1] * width for c in RX_COLUMNS]
    xs = [MARGIN + sum(widths[:i]) for i in range(len(widths))]

    def table_head(top):
        cursor = _label(doc, "Prescription", MARGIN, top, width) + 8
        for i, (name, _) in enumerate(RX_COLUMNS):
            _label(doc, name, xs[i], cursor, widths[i] - 8, FAINT)
        cursor += 12
        _hairline(doc, MARGIN, cursor, width)
        return cursor

    rows = []
    for item in view["prescriptions"]:
        cells = [item["dose"], item["frequency"], item["duration"], item["instructions"]]
        height = max(
            _measure(doc, item["medicine"], widths[0] - 10, 9, "Helvetica-Bold")
            + (1 + _measure(doc, item["subLine"], widths[0] - 10, 7.4) if item["subLine"] else 0),
            *[_measure(doc, c, widths[i + 1] - 10, CELL_SIZE) for i, c in enumerate(cells)])
        rows.append((item, cells, height))

    first = rows[0][2] + 14 if rows else 24
    if y + 16 + 34 + first > limit() and y > MARGIN + 40:
        y = new_page()
    y = table_head(y + 16)
    if not rows:
        doc.font("Helvetica-Oblique").font_size(BODY_SIZE).fill_color(GREY)
        y = gtext(doc, "No medicines prescribed", MARGIN, y + 8, width) + 6
        _hairline(doc, MARGIN, y, width)
    for item, cells, height in rows:
        if y + height + 14 > limit():
            y = table_head(new_page())
        top = y + 7
        doc.font("Helvetica-Bold").font_size(9).fill_color(INK)
        end = gtext(doc, item["medicine"], xs[0], top, widths[0] - 10, LINE_GAP)
        if item["subLine"]:
            _para(doc, item["subLine"], xs[0], end + 1, widths[0] - 10, 7.4, FAINT)
        for i, cell in enumerate(cells):
            _para(doc, cell, xs[i + 1], top, widths[i + 1] - 10, CELL_SIZE,
                  SOFT if i == 3 else INK)
        y = top + height + 5
        _hairline(doc, MARGIN, y, width)

    none_row = _Row("Procedures",
                    lambda w: _measure(doc, "No procedures recorded", w, BODY_SIZE,
                                       "Helvetica-Oblique"),
                    lambda x, top, w: _para(doc, "No procedures recorded", x, top, w,
                                            BODY_SIZE, GREY, "Helvetica-Oblique"))
    draw_rows([
        _bullet_row(doc, "Procedures", content["procedures"], colour) if content["procedures"]
        else none_row,
        _lines_row(doc, "Follow-up", content["followUp"]),
        _lines_row(doc, "Payment", content["payment"]),
        _bullet_row(doc, "Advice", content["advice"], colour)])

    notice = " ".join(n for n in view["complicationNotice"] if n)
    if notice:
        notice_width = width - 14
        notice_height = 13 + _measure(doc, notice, notice_width, 8.6)
        if y + 18 + notice_height > limit():
            y = new_page()
        top = y + 18
        _label(doc, "If something goes wrong", MARGIN + 14, top, notice_width)
        bottom = _para(doc, notice, MARGIN + 14, top + 12, notice_width, 8.6, SOFT)
        doc.rect(MARGIN, top - 1, 2, bottom - top - 1, fill=colour)
        y = bottom

    sig_w = 200
    if y + 54 > limit() + 16:
        y = new_page()
    line_y, sig_x = y + 30, MARGIN + width - sig_w
    _hairline(doc, sig_x, line_y, sig_w)
    doc.font("Helvetica-Bold").font_size(9.2).fill_color(INK)
    end = gtext(doc, view["doctor"]["name"], sig_x, line_y + 6, sig_w, 0, "right")
    if view["doctor"]["signatureTitle"]:
        doc.font("Helvetica").font_size(7.6).fill_color(GREY)
        gtext(doc, view["doctor"]["signatureTitle"], sig_x, end + 1, sig_w, 0, "right")

    start, count = doc.buffered_page_range()
    for page in range(start, start + count):
        doc.switch_to_page(page)
        _draw_footer(doc, view, footer)
    return count


def render(view: dict, logo) -> bytes:
    return pdf.render_fitted(lambda doc, scale: _draw(doc, view, logo))
