"""The "Classic Rx Pad" consultation sheet (print-templates/rx-pad.pdf.ts), drawn from the view."""

from app.core import pdf
from app.modules.consultation_summary.service.consultation_summary_print_kit_service import (
    circle, clean, gheight, gtext, hex_tint, image_size)

PAGE_MARGIN, COLUMN_GAP, FOOTER_BAND, RX_INDENT, ITEM_INDENT = 44, 26, 50, 46, 18
LABEL_HEIGHT, BLOCK_GAP = 12, 7
INK, INK_SOFT, INK_FAINT, HAIRLINE, ALERT = ("#1f1d24", "#4b4757", "#8d8899", "#dcd8e2",
                                             "#b42318")
LEGAL_LINE = ("Prescription valid for the duration stated. Medicines to be dispensed against this"
              " record only. Patient data handled in accordance with the DPDP Act, 2023.")


def brand_tint(hexval, amount=0.1) -> str:
    return hex_tint(clean(hexval), amount, "#f3f1f5") if clean(hexval) else "#f3f1f5"


def _width(doc) -> float:
    return doc.page.width - PAGE_MARGIN * 2


def _footer_top(doc) -> float:
    return doc.page.height - PAGE_MARGIN - FOOTER_BAND


def _room(doc, y, height) -> float:
    if y + height > _footer_top(doc) - 6 and y > PAGE_MARGIN + 40:
        doc.add_page()
        return PAGE_MARGIN
    return y


def _m(doc, value, width, size, font="Helvetica", gap=2) -> float:
    return gheight(doc, value, width, size, font, gap)


def _hairline(doc, x, y, width) -> None:
    doc.line(x, y, x + width, y, HAIRLINE, 0.6)


def _double_rule(doc, y, colour, heavy=2, light=0.6, gap=2) -> float:
    width = _width(doc)
    doc.rect(PAGE_MARGIN, y, width, heavy, fill=colour)
    doc.rect(PAGE_MARGIN, y + heavy + gap, width, light, fill=colour)
    return y + heavy + gap + light


def _para(doc, value, x, y, width, size=9, font="Helvetica", colour=INK) -> float:
    doc.font(font).font_size(size).fill_color(colour)
    return gtext(doc, value, x, y, width, 2)


def _label(doc, label, x, y, width, colour) -> float:
    doc.font("Helvetica-Bold").font_size(7.2).fill_color(colour)
    gtext(doc, label.upper(), x, y, width, 0, spacing=0.9)
    return y + LABEL_HEIGHT


def _bullets(doc, items, x, y, width, colour) -> float:
    cursor = y
    for item in items:
        circle(doc, x + 2, cursor + 4.3, 1.4, colour)
        cursor = _para(doc, item, x + 10, cursor, width - 10) + 2
    return cursor


def _bullets_height(doc, items, width) -> float:
    return sum(_m(doc, i, width - 10, 9) + 2 for i in items)


def _header(doc, view, logo) -> float:
    colour, width = view["clinic"]["primaryColor"], _width(doc)
    right = PAGE_MARGIN + width
    left_w = width * 0.56
    right_w = width - left_w - 16
    right_x, top = right - right_w, PAGE_MARGIN

    doc.font("Times-Bold").font_size(20).fill_color(colour)
    left_y = gtext(doc, clean(view["doctor"]["name"]), PAGE_MARGIN, top, left_w) + 1
    if view["doctor"]["credentials"]:
        doc.font("Helvetica").font_size(9).fill_color(INK_SOFT)
        left_y = gtext(doc, clean(view["doctor"]["credentials"]), PAGE_MARGIN, left_y,
                       left_w) + 2
    if view["doctor"]["visitLine"]:
        doc.font("Helvetica").font_size(7.6).fill_color(INK_FAINT)
        left_y = gtext(doc, clean(view["doctor"]["visitLine"]), PAGE_MARGIN, left_y, left_w)

    right_y, drawn = top + 2, False
    size = image_size(logo) if logo else None
    if size:
        ratio = min(right_w / size[0], 40 / size[1])
        try:
            doc.image(logo, right_x + right_w - size[0] * ratio, top, (right_w, 40))
            right_y, drawn = top + 44, True
        except (ValueError, KeyError):
            pass

    def line(value, font, size_, fill, gap=1):
        nonlocal right_y
        if value:
            doc.font(font).font_size(size_).fill_color(fill)
            right_y = gtext(doc, value, right_x, right_y, right_w, 0, "right") + gap

    if not drawn:
        line(clean(view["clinic"]["clinicName"]), "Helvetica-Bold", 12, INK, 2)
    line(clean(view["clinic"]["tagline"]), "Helvetica", 7.6, INK_SOFT, 2)
    addresses = view["clinic"]["addresses"]
    for text_ in (addresses[0]["lines"] if addresses else []):
        line(clean(text_), "Helvetica", 7.4, INK_FAINT)
    line(clean(view["clinic"]["website"]), "Helvetica", 7.4, colour)
    return _double_rule(doc, max(left_y, right_y) + 8, colour)


def _patient_strip(doc, view, y) -> float:
    width, pad = _width(doc), 9
    fields = [{"label": l, "value": clean(v), "flex": f, "bold": b} for l, v, f, b in (
        ("Name", view["patient"]["name"], .25, True),
        ("Age / Sex", view["patient"]["ageGender"], .13, False),
        ("Patient", view["patient"]["idLine"], .34, False), ("Date", view["date"], .15, False),
        ("Ref", view["reference"] or "", .13, False))]
    fields = [f for f in fields if f["value"]]
    box_y = y + 10
    if not fields:
        return y + 4
    inner, cell_gap = width - pad * 2, 10
    total = sum(f["flex"] for f in fields)
    cells = [f["flex"] / total * (inner - cell_gap * (len(fields) - 1)) for f in fields]
    value_h = max(_m(doc, f["value"], cells[i], 9.2,
                     "Helvetica-Bold" if f["bold"] else "Helvetica", 1)
                  for i, f in enumerate(fields))
    height = pad * 2 + 10 + value_h - 2
    doc.line_width(0.6)
    doc.rounded_rect(PAGE_MARGIN, box_y, width, height, 4, stroke=HAIRLINE)
    x = PAGE_MARGIN + pad
    for i, f in enumerate(fields):
        doc.font("Helvetica-Bold").font_size(6).fill_color(INK_FAINT)
        doc.write(f["label"].upper(), x, box_y + pad, width=cells[i], character_spacing=0.9,
                 line_break=False)
        doc.font("Helvetica-Bold" if f["bold"] else "Helvetica").font_size(9.2).fill_color(INK)
        gtext(doc, f["value"], x, box_y + pad + 10, cells[i], 1)
        x += cells[i] + cell_gap
    bottom = box_y + height
    if view["patient"]["vitals"]:
        doc.font("Helvetica-Bold").font_size(7.8).fill_color(INK_SOFT)
        doc.write("Vitals: ", PAGE_MARGIN + 2, bottom + 5, width=width - 4, continued=True)
        doc.font("Helvetica")
        doc.write(clean(view["patient"]["vitals"]))
        bottom = doc.y
    return bottom


def _blocks(doc, view):
    content, colour = view["content"], view["clinic"]["primaryColor"]
    left, right = [], []
    if view["chiefComplaint"] or content["symptoms"]:
        def render(x, y, w):
            cursor = y
            if view["chiefComplaint"]:
                cursor = _para(doc, view["chiefComplaint"], x, cursor, w)
                cursor += 3 if content["symptoms"] else 0
            return _bullets(doc, content["symptoms"], x, cursor, w, colour)
        left.append(("Complaints", render, lambda w: _m(doc, view["chiefComplaint"], w, 9) + 3
                     + _bullets_height(doc, content["symptoms"], w)))
    if content["examination"]:
        left.append(("Examination", lambda x, y, w: _para(doc, content["examination"], x, y, w),
                     lambda w: _m(doc, content["examination"], w, 9)))
    if view["diagnoses"]:
        def render_dx(x, y, w):
            cursor = y
            for d in view["diagnoses"]:
                doc.font("Helvetica-Bold").font_size(9.2).fill_color(INK)
                end = gtext(doc, d["name"], x, cursor, w, 2)
                if d["code"]:
                    lines = doc._wrap(d["name"], w, 0)
                    tail = doc.width_of(lines[-1]) if lines else 0
                    doc.font("Courier").font_size(8).fill_color(INK_FAINT).write(
                        f"  {d['code']}", x + tail,
                        end - (doc.line_height("Helvetica-Bold", 9.2) + 2), line_break=False)
                cursor = end + 1
            return cursor
        right.append(("Diagnosis", render_dx, lambda w: sum(
            _m(doc, f"{d['name']}  {d['code'] or ''}", w, 9.2, "Helvetica-Bold") + 1
            for d in view["diagnoses"])))
    severity = view["severity"]
    if severity:
        def render_sev(x, y, w):
            cursor = y
            if severity["headline"]:
                cursor = _para(doc, severity["headline"], x, cursor, w)
            if severity["scores"]:
                cursor = _para(doc, severity["scores"], x, cursor + 1, w, 8, "Courier",
                               INK_FAINT)
            return cursor
        right.append(("Severity", render_sev, lambda w: _m(doc, severity["headline"], w, 9)
                      + _m(doc, severity["scores"], w, 8, "Courier") + 1))
    if content["allergies"]:
        allergy = f"Allergy: {', '.join(content['allergies'])}"
        right.append(("Allergies", lambda x, y, w: _para(doc, allergy, x, y, w, 9,
                                                         "Helvetica-Bold", ALERT),
                      lambda w: _m(doc, allergy, w, 9, "Helvetica-Bold")))
    if content["investigations"]:
        right.append(("Investigations", lambda x, y, w: _bullets(
            doc, content["investigations"], x, y, w, colour),
            lambda w: _bullets_height(doc, content["investigations"], w)))
    if content["clinicalNotes"]:
        right.append(("Clinical notes", lambda x, y, w: _para(doc, content["clinicalNotes"],
                                                              x, y, w),
                      lambda w: _m(doc, content["clinicalNotes"], w, 9)))
    return left, right


def _clinical_columns(doc, view, y) -> float:
    left, right = _blocks(doc, view)
    if not left and not right:
        return y
    colour = view["clinic"]["primaryColor"]
    col = (_width(doc) - COLUMN_GAP) / 2
    right_x = PAGE_MARGIN + col + COLUMN_GAP
    stack = lambda blocks: sum(LABEL_HEIGHT + b[2](col) + BLOCK_GAP for b in blocks)  # noqa: E731
    top = _room(doc, y, max(stack(left), stack(right)))

    def run(blocks, x):
        cursor = top
        for label, render, _ in blocks:
            cursor = _label(doc, label, x, cursor, col, colour)
            cursor = render(x, cursor, col) + BLOCK_GAP
        return cursor
    return max(run(left, PAGE_MARGIN), run(right, right_x))


def _regimen(item) -> str:
    return " — ".join(p for p in (item["dose"], item["frequency"], item["duration"]) if p)


def _medicine_height(doc, item, width) -> float:
    inner = width - ITEM_INDENT
    return (_m(doc, f"{item['medicine']}   {item['subLine']}", inner, 10, "Helvetica-Bold")
            + (_m(doc, _regimen(item), inner, 9) + 1 if _regimen(item) else 0)
            + (_m(doc, item["instructions"], inner, 8.6, "Helvetica-Oblique") + 1
               if item["instructions"] else 0))


def _rx(doc, view, y) -> float:
    colour = view["clinic"]["primaryColor"]
    list_x, list_w = PAGE_MARGIN + RX_INDENT, _width(doc) - RX_INDENT
    first = view["prescriptions"][0] if view["prescriptions"] else None
    top = _room(doc, y + 8, max(36, _medicine_height(doc, first, list_w) if first else 14))
    doc.font("Times-BoldItalic").font_size(30).fill_color(colour)
    doc.write("Rx", PAGE_MARGIN, top - 4, line_break=False)
    mark_bottom = top + 30
    top += 6
    if not view["prescriptions"]:
        doc.font("Helvetica-Oblique").font_size(9).fill_color(INK_SOFT)
        doc.write("No medicines prescribed", list_x, top, width=list_w)
        return max(doc.y, mark_bottom)
    cursor = top
    for index, item in enumerate(view["prescriptions"], 1):
        cursor = _room(doc, cursor, _medicine_height(doc, item, list_w))
        inner, text_x = list_w - ITEM_INDENT, list_x + ITEM_INDENT
        doc.font("Helvetica-Bold").font_size(10).fill_color(INK)
        doc.write(f"{index}.", list_x, cursor, line_break=False)
        doc.write(item["medicine"].upper(), text_x, cursor, width=inner, line_gap=2,
                 continued=bool(item["subLine"]))
        if item["subLine"]:
            doc.font("Helvetica").font_size(7.8).fill_color(INK_FAINT).write(
                f"   {item['subLine']}", width=inner, line_gap=2)
        cursor = doc.y + 1
        if _regimen(item):
            cursor = _para(doc, _regimen(item), text_x, cursor, inner) + 1
        if item["instructions"]:
            cursor = _para(doc, item["instructions"], text_x, cursor, inner, 8.6,
                           "Helvetica-Oblique", INK_SOFT) + 1
        cursor += 6
    return max(cursor, mark_bottom)


def _full_width_bullets(doc, view, label, items, y) -> float:
    if not items:
        return y
    width, colour = _width(doc), view["clinic"]["primaryColor"]
    cursor = _room(doc, y, LABEL_HEIGHT + _m(doc, items[0], width - 10, 9))
    cursor = _label(doc, label, PAGE_MARGIN, cursor, width, colour)
    for item in items:
        cursor = _room(doc, cursor, _m(doc, item, width - 10, 9))
        cursor = _bullets(doc, [item], PAGE_MARGIN, cursor, width, colour)
    return cursor + BLOCK_GAP - 2


def _follow_up(doc, view, y) -> float:
    follow = " · ".join(view["content"]["followUp"])
    if not follow:
        return y
    width = _width(doc)
    height = _m(doc, f"Next visit: {follow}", width - 20, 9.2, "Helvetica-Bold") + 10
    top = _room(doc, y + 2, height)
    colour = view["clinic"]["primaryColor"]
    doc.rounded_rect(PAGE_MARGIN, top, width, height, 3, fill=brand_tint(colour))
    doc.font("Helvetica-Bold").font_size(9.2).fill_color(colour)
    doc.write("Next visit: ", PAGE_MARGIN + 10, top + 5.5, width=width - 20, line_gap=2,
             continued=True)
    doc.fill_color(INK)
    doc.write(follow)
    return top + height + BLOCK_GAP


def _complication(doc, view, y) -> float:
    body = " ".join(view["complicationNotice"])
    if not body:
        return y
    width = _width(doc)
    inner = width - 20
    height = 18 + _m(doc, body, inner, 8.2) + 5
    top = _room(doc, y + 2, height)
    doc.line_width(0.6)
    doc.rounded_rect(PAGE_MARGIN, top, width, height, 3, stroke=HAIRLINE)
    doc.font("Helvetica-Bold").font_size(6.4).fill_color(view["clinic"]["primaryColor"])
    gtext(doc, "COMPLICATION OR REACTION", PAGE_MARGIN + 10, top + 8, inner, 0, spacing=1)
    _para(doc, body, PAGE_MARGIN + 10, top + 18, inner, 8.2, "Helvetica", INK_SOFT)
    return top + height


def _signature(doc, view, y) -> float:
    width = 200
    x = doc.page.width - PAGE_MARGIN - width
    seen, lines = set(), []
    for line in (clean(view["doctor"]["credentials"]), clean(view["doctor"]["signatureTitle"])):
        if line and line.lower() not in seen:
            seen.add(line.lower())
            lines.append(line)
    height = 36 + 6 + 12 + len(lines) * 10
    top = _room(doc, y + 4, height)
    line_y = top + 36
    _hairline(doc, x, line_y, width)
    doc.font("Helvetica-Bold").font_size(9.4).fill_color(INK)
    cursor = gtext(doc, clean(view["doctor"]["name"]), x, line_y + 5, width, 0, "right")
    for line in lines:
        doc.font("Helvetica").font_size(7.6).fill_color(INK_SOFT)
        cursor = gtext(doc, line, x, cursor + 1, width, 0, "right")
    return cursor


def _footer(doc, view) -> None:
    clinic, width = view["clinic"], _width(doc)
    y = _double_rule(doc, _footer_top(doc), clinic["primaryColor"], 1, 0.4, 1.5)
    addresses = "  |  ".join(a for a in (
        (f"{clean(a['label'])}: {body}" if clean(a["label"]) and body
         else clean(a["label"]) or body)
        for a in clinic["addresses"]
        for body in [", ".join(l for l in map(clean, a["lines"]) if l)]) if a)
    consultants = [c for c in map(clean, clinic["consultants"]) if c]
    y += 6
    for value in (addresses, f"Consultants: {' · '.join(consultants)}" if consultants else ""):
        if value:
            doc.font("Helvetica").font_size(7).fill_color(INK_FAINT)
            y = gtext(doc, value, PAGE_MARGIN, y, width, 1, "center") + 1
    doc.font("Helvetica").font_size(6.4).fill_color(INK_FAINT)
    doc.write(LEGAL_LINE, PAGE_MARGIN, doc.page.height - PAGE_MARGIN - 14, width=width,
             align="center", line_break=False)


def _draw(doc, view, logo) -> int:
    y = _header(doc, view, logo)
    y = _patient_strip(doc, view, y)
    y = _clinical_columns(doc, view, y + 12)
    y = _rx(doc, view, y)
    y = _full_width_bullets(doc, view, "Procedures", view["content"]["procedures"], y + 4)
    y = _full_width_bullets(doc, view, "Advice", view["content"]["advice"], y + 2)
    y = _follow_up(doc, view, y)
    y = _full_width_bullets(doc, view, "Payment", view["content"]["payment"], y)
    y = _complication(doc, view, y + 2)
    _signature(doc, view, y)
    start, count = doc.buffered_page_range()
    for page in range(start, start + count):
        doc.switch_to_page(page)
        _footer(doc, view)
    return count


def render(view: dict, logo) -> bytes:
    return pdf.render_fitted(lambda doc, scale: _draw(doc, view, logo))
