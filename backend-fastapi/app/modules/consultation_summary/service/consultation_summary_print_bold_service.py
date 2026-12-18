"""The "Bold Brand Header" consultation sheet (print-templates/bold.pdf.ts), drawn from the view."""

from app.core import pdf
from app.modules.consultation_summary.service.consultation_summary_print_kit_service import (
    brand_hex, circle, gheight, gtext, hex_tint as tint, image_size, new_page)

SIDE, PAGE_TOP, HEADER_MIN, ACCENT_STRIP, FOOTER_MIN, LEGAL_BAND = 36, 40, 100, 4, 44, 22
CARD_PAD, CARD_RADIUS, COLUMN_GAP, STACK_GAP, SECTION_GAP, LABEL_HEIGHT = 9, 6, 10, 8, 10, 13
PILL_PAD_X, PILL_PAD_Y = 6, 3.5
INK, SOFT, FAINT, WHITE = "#1f1b2d", "#514b60", "#8f899c", "#ffffff"
ALLERGY_BG, ALLERGY_INK = "#fde8ea", "#b42318"
BODY_SIZE, BODY_GAP = 8.8, 2
LEGAL_LINE = ("Prescription valid for the duration stated. Medicines to be dispensed against this"
              " record only. Patient data handled in accordance with the DPDP Act, 2023.")
RX_COLUMNS = (("MEDICINE", .3), ("DOSE", .12), ("FREQUENCY", .17), ("DURATION", .12),
              ("INSTRUCTIONS", .29))
RX_HEADER, RX_CELL_PAD, RX_ROW_PAD = 17, 6, 5
BULLET_INDENT, BULLET_GAP = 10, 3
FOOTER_COLUMN_GAP, FOOTER_PAD = 12, 9


def palette(view) -> dict:
    primary, accent = brand_hex(view["clinic"]["primaryColor"]), brand_hex(
        view["clinic"]["accentColor"])
    return {"primary": primary, "accent": accent, "onBrand": tint(primary, .2),
            "cardFill": tint(primary, .06), "cardBorder": tint(primary, .18),
            "zebra": tint(primary, .05), "pill": tint(primary, .12),
            "severityPill": tint(accent, .24), "callout": tint(accent, .14)}


# -- text stacks -----------------------------------------------------------------------------

def _line(text, font, size, colour, gap=0, spacing=0, upper=False) -> dict:
    return {"text": text, "font": font, "size": size, "colour": colour, "gap": gap,
            "spacing": spacing, "upper": upper}


def _shown(line) -> str:
    return line["text"].upper() if line["upper"] else line["text"]


def _line_h(doc, line, width) -> float:
    return gheight(doc, _shown(line), width, line["size"], line["font"], 1.5, line["spacing"])


def _measure_lines(doc, lines, width) -> float:
    present = [l for l in lines if l["text"]]
    return sum((l["gap"] if i else 0) + _line_h(doc, l, width) for i, l in enumerate(present))


def _draw_lines(doc, lines, x, y, width, align="left") -> float:
    cursor = y
    for i, line in enumerate([l for l in lines if l["text"]]):
        cursor += line["gap"] if i else 0
        height = _line_h(doc, line, width)
        doc.font(line["font"]).font_size(line["size"]).fill_color(line["colour"])
        gtext(doc, _shown(line), x, cursor, width, 1.5, align, line["spacing"])
        cursor += height
    return cursor


def _tiny_label(text, colour, gap=0) -> dict:
    return _line(text, "Helvetica-Bold", 6.4, colour, gap, 1.3, True)


def _body_h(doc, value, width, size=BODY_SIZE, font="Helvetica") -> float:
    return gheight(doc, value, width, size, font, BODY_GAP) if value else 0


def _body(doc, value, x, y, width, size=BODY_SIZE, font="Helvetica", colour=INK) -> None:
    doc.font(font).font_size(size).fill_color(colour)
    gtext(doc, value, x, y, width, BODY_GAP)


# -- pills -----------------------------------------------------------------------------------

def _pill_box(doc, label, style, max_width) -> dict:
    doc.font(style["font"]).font_size(style["size"])
    text_w = doc.width_of(label)
    if text_w + PILL_PAD_X * 2 <= max_width:
        return {"width": text_w + PILL_PAD_X * 2, "height": doc.line_height(include_gap=False) + PILL_PAD_Y * 2,
                "single": True}
    return {"width": max_width, "single": False,
            "height": gheight(doc, label, max_width - PILL_PAD_X * 2, style["size"],
                              style["font"], 1) + PILL_PAD_Y * 2}


def _draw_pill(doc, label, style, box, x, y) -> None:
    doc.rounded_rect(x, y, box["width"], box["height"],
                     box["height"] / 2 if box["single"] else 5, fill=style["fill"])
    doc.font(style["font"]).font_size(style["size"]).fill_color(style["colour"])
    if box["single"]:
        doc.write(label, x + PILL_PAD_X, y + PILL_PAD_Y, line_break=False)
    else:
        gtext(doc, label, x + PILL_PAD_X, y + PILL_PAD_Y, box["width"] - PILL_PAD_X * 2, 1)


def _flow_pills(doc, labels, style, width, gap=5):
    items, dx, dy, row = [], 0.0, 0.0, 0.0
    for label in labels:
        box = _pill_box(doc, label, style, width)
        if dx > 0 and dx + box["width"] > width:
            dx, dy, row = 0.0, dy + row + gap, 0.0
        items.append((label, box, dx, dy))
        dx += box["width"] + gap
        row = max(row, box["height"])
    return items, (dy + row if items else 0)


# -- cards -----------------------------------------------------------------------------------

def _card_h(card, width) -> float:
    return CARD_PAD * 2 + LABEL_HEIGHT + card["measure"](width - CARD_PAD * 2)


def _panel(doc, p, x, y, width, height) -> None:
    doc.line_width(0.7)
    doc.rounded_rect(x, y, width, height, CARD_RADIUS, fill=p["cardFill"], stroke=p["cardBorder"])


def _draw_card(doc, p, card, x, y, width) -> float:
    height = _card_h(card, width)
    _panel(doc, p, x, y, width, height)
    _draw_lines(doc, [_tiny_label(card["label"], p["primary"])], x + CARD_PAD, y + CARD_PAD,
                width - CARD_PAD * 2)
    card["draw"](x + CARD_PAD, y + CARD_PAD + LABEL_HEIGHT, width - CARD_PAD * 2)
    return y + height


def _paragraph_card(doc, label, value, italic=False):
    if not value:
        return None
    font = "Helvetica-Oblique" if italic else "Helvetica"
    return {"label": label, "measure": lambda w: _body_h(doc, value, w, BODY_SIZE, font),
            "draw": lambda x, y, w: _body(doc, value, x, y, w, font=font,
                                          colour=SOFT if italic else INK)}


def _bullet_card(doc, label, lines, colour):
    if not lines:
        return None
    heights = lambda w: [_body_h(doc, l, w - BULLET_INDENT) for l in lines]  # noqa: E731

    def draw(x, y, w):
        cursor = y
        for line, h in zip(lines, heights(w)):
            circle(doc, x + 2.4, cursor + 4.3, 1.7, colour)
            _body(doc, line, x + BULLET_INDENT, cursor, w - BULLET_INDENT)
            cursor += h + BULLET_GAP
    return {"label": label, "draw": draw,
            "measure": lambda w: sum(heights(w)) + BULLET_GAP * (len(lines) - 1)}


def _diagnosis_card(doc, view, p):
    diagnoses = view["diagnoses"]
    if not diagnoses:
        return None

    def boxes(width):
        out = []
        for d in diagnoses:
            doc.font("Helvetica-Bold").font_size(8.6)
            name_w, line_h = doc.width_of(d["name"]), doc.line_height(include_gap=False)
            doc.font("Courier").font_size(7.6)
            code_w = doc.width_of(d["code"]) + 6 if d["code"] else 0
            if name_w + code_w + PILL_PAD_X * 2 <= width:
                out.append({"width": name_w + code_w + PILL_PAD_X * 2,
                            "height": line_h + PILL_PAD_Y * 2, "single": True, "nameW": name_w})
            else:
                inner = width - PILL_PAD_X * 2
                name_h = _body_h(doc, d["name"], inner, 8.6, "Helvetica-Bold")
                code_h = _body_h(doc, d["code"], inner, 7.6, "Courier") if d["code"] else 0
                out.append({"width": width, "height": name_h + code_h + PILL_PAD_Y * 2,
                            "single": False, "nameW": name_w})
        return out

    def draw(x, y, width):
        cursor = y
        for box, d in zip(boxes(width), diagnoses):
            doc.rounded_rect(x, cursor, box["width"], box["height"],
                             box["height"] / 2 if box["single"] else 5, fill=p["pill"])
            tx, ty = x + PILL_PAD_X, cursor + PILL_PAD_Y
            if box["single"]:
                doc.font("Helvetica-Bold").font_size(8.6).fill_color(INK).write(
                    d["name"], tx, ty, line_break=False)
                if d["code"]:
                    doc.font("Courier").font_size(7.6).fill_color(FAINT).write(
                        d["code"], tx + box["nameW"] + 6, ty + 1.3, line_break=False)
            else:
                inner = box["width"] - PILL_PAD_X * 2
                _body(doc, d["name"], tx, ty, inner, 8.6, "Helvetica-Bold")
                if d["code"]:
                    _body(doc, d["code"], tx, ty + _body_h(doc, d["name"], inner, 8.6,
                                                          "Helvetica-Bold"), inner, 7.6,
                          "Courier", FAINT)
            cursor += box["height"] + 4
    return {"label": "Diagnosis", "draw": draw,
            "measure": lambda w: sum(b["height"] for b in boxes(w)) + 4 * (len(diagnoses) - 1)}


def _severity_card(doc, view, p):
    severity = view["severity"]
    if not severity:
        return None
    style = {"font": "Helvetica-Bold", "size": 8.4, "fill": p["severityPill"], "colour": INK}

    def measure(w):
        pill = _pill_box(doc, severity["headline"], style, w)["height"] \
            if severity["headline"] else 0
        scores = _body_h(doc, severity["scores"], w, 7.8, "Courier")
        return pill + scores + (4 if pill and scores else 0)

    def draw(x, y, w):
        cursor = y
        if severity["headline"]:
            box = _pill_box(doc, severity["headline"], style, w)
            _draw_pill(doc, severity["headline"], style, box, x, cursor)
            cursor += box["height"] + 4
        if severity["scores"]:
            _body(doc, severity["scores"], x, cursor, w, 7.8, "Courier", FAINT)
    return {"label": "Severity", "measure": measure, "draw": draw}


def _allergy_card(doc, view):
    allergies = view["content"]["allergies"]
    if not allergies:
        return None
    style = {"font": "Helvetica-Bold", "size": 8, "fill": ALLERGY_BG, "colour": ALLERGY_INK}

    def draw(x, y, w):
        for label, box, dx, dy in _flow_pills(doc, allergies, style, w)[0]:
            _draw_pill(doc, label, style, box, x + dx, y + dy)
    return {"label": "Allergies", "draw": draw,
            "measure": lambda w: _flow_pills(doc, allergies, style, w)[1]}


# -- page furniture ----------------------------------------------------------------------------

def _header_band(doc, view, logo, p) -> float:
    page_w, title_w = doc.page.width, 230
    left_w = page_w - SIDE * 2 - title_w - 20
    size = image_size(logo) if logo else None
    logo_box = None
    if size:
        ratio = min(150 / size[0], 38 / size[1])
        logo_box = (size[0] * ratio, size[1] * ratio)
    pad = 6
    clinic = view["clinic"]
    left = [] if logo_box else [_line(clinic["clinicName"], "Helvetica-Bold", 20, WHITE)]
    left += [_line(clinic["tagline"] or "", "Helvetica", 7.2, p["onBrand"], 3, 1.1, True),
             _line(clinic["locality"] or "", "Helvetica", 6.8, p["onBrand"], 2, 1.2, True)]
    logo_block = logo_box[1] + pad * 2 + 7 if logo_box else 0
    left_h = logo_block + _measure_lines(doc, left, left_w)
    right = [_line(view["title"], "Helvetica-Bold", 13, WHITE, 0, 0.8),
             _line(view["subtitle"], "Helvetica", 7, p["onBrand"], 2, 1.4),
             _line(view["date"], "Courier", 7.6, WHITE, 7),
             _line(f"Ref {view['reference']}" if view["reference"] else "", "Courier", 7.6,
                   WHITE, 1),
             _line(view["branchName"], "Courier", 7.6, WHITE, 1)]
    right_h = _measure_lines(doc, right, title_w)
    band = max(HEADER_MIN, max(left_h, right_h) + 44)
    doc.rect(0, 0, page_w, band, fill=p["primary"])
    doc.rect(0, band, page_w, ACCENT_STRIP, fill=p["accent"])
    left_y = (band - left_h) / 2
    if logo_box:
        try:
            doc.rounded_rect(SIDE, left_y, logo_box[0] + pad * 2, logo_box[1] + pad * 2, 5,
                             fill=WHITE)
            doc.image(logo, SIDE + pad, left_y + pad, (logo_box[0], logo_box[1]))
            left_y += logo_block
        except (ValueError, KeyError):
            pass
    _draw_lines(doc, left, SIDE, left_y, left_w)
    _draw_lines(doc, right, page_w - SIDE - title_w, (band - right_h) / 2, title_w, "right")
    return band + ACCENT_STRIP


def _parties(doc, view, p, y) -> float:
    width = doc.page.width - SIDE * 2
    col = (width - COLUMN_GAP) / 2
    inner, pad = col - CARD_PAD * 2 - 2, CARD_PAD + 1
    patient = [_tiny_label("Patient", p["primary"]),
               _line(view["patient"]["name"], "Helvetica-Bold", 14, INK, 4),
               _line(view["patient"]["ageGender"], "Helvetica", 8.6, p["primary"], 2),
               _line(view["patient"]["idLine"], "Helvetica", 7.8, FAINT, 3),
               _line(view["patient"]["vitals"], "Helvetica", 7.8, SOFT, 2)]
    doctor = [_tiny_label("Consultant", p["primary"]),
              _line(view["doctor"]["name"], "Helvetica-Bold", 14, INK, 4),
              _line(view["doctor"]["credentials"], "Helvetica", 8.6, p["primary"], 2),
              _line(view["doctor"]["visitLine"], "Helvetica", 7.8, FAINT, 3)]
    height = max(_measure_lines(doc, patient, inner), _measure_lines(doc, doctor, inner)) + pad * 2
    right_x = SIDE + col + COLUMN_GAP
    _panel(doc, p, SIDE, y, col, height)
    _panel(doc, p, right_x, y, col, height)
    _draw_lines(doc, patient, SIDE + pad, y + pad, inner)
    _draw_lines(doc, doctor, right_x + pad, y + pad, inner)
    return y + height


def _consultants(doc, view, p, y) -> float:
    names = [n for n in view["clinic"]["consultants"] if n]
    if not names:
        return y
    width = doc.page.width - SIDE * 2
    label = view["clinic"]["consultantLabel"].upper()
    doc.font("Helvetica-Bold").font_size(6.4)
    label_w = doc.width_of(label, 1.3) + 10
    style = {"font": "Helvetica", "size": 7.8, "fill": p["pill"], "colour": INK}
    items, height = _flow_pills(doc, names, style, width - label_w, 4)
    first = items[0][1]["height"] if items else 0
    doc.font("Helvetica-Bold").font_size(6.4).fill_color(p["primary"]).write(
        label, SIDE, y + first / 2 - 3, character_spacing=1.3, line_break=False)
    for text_, box, dx, dy in items:
        _draw_pill(doc, text_, style, box, SIDE + label_w + dx, y + dy)
    return y + height


def _space(doc, y, needed, limit) -> float:
    if y + needed > limit and y > PAGE_TOP + 40:
        new_page(doc, True)
        return PAGE_TOP
    return y


def _card_columns(doc, p, left, right, y, limit) -> float:
    width = doc.page.width - SIDE * 2
    lefts, rights = [c for c in left if c], [c for c in right if c]
    if not lefts and not rights:
        return y
    split = bool(lefts and rights)
    col = (width - COLUMN_GAP) / 2 if split else width
    stack = lambda cards: sum(_card_h(c, col) + (STACK_GAP if i else 0)  # noqa: E731
                              for i, c in enumerate(cards))
    needed = max(stack(lefts), stack(rights))
    top = _space(doc, y, needed, limit)

    def run(cards, x):
        cursor = top
        for i, card in enumerate(cards):
            cursor += STACK_GAP if i else 0
            cursor = _draw_card(doc, p, card, x, cursor, col)
    if split:
        run(lefts, SIDE)
        run(rights, SIDE + col + COLUMN_GAP)
    else:
        run(lefts or rights, SIDE)
    return top + needed


def _prescription(doc, view, p, y, limit) -> float:
    width = doc.page.width - SIDE * 2
    widths = [c[1] * width for c in RX_COLUMNS]
    xs = [SIDE + sum(widths[:i]) for i in range(len(widths))]
    cell = lambda i: widths[i] - RX_CELL_PAD * 2  # noqa: E731
    rows = []
    for item in view["prescriptions"]:
        name_h = _body_h(doc, item["medicine"], cell(0), 8.8, "Helvetica-Bold")
        sub_h = _body_h(doc, item["subLine"], cell(0), 7.2) + 1 if item["subLine"] else 0
        height = max(name_h + sub_h, _body_h(doc, item["dose"], cell(1), 8.2, "Courier"),
                     _body_h(doc, item["frequency"], cell(2), 8.4),
                     _body_h(doc, item["duration"], cell(3), 8.2, "Courier"),
                     _body_h(doc, item["instructions"], cell(4), 8.4)) + RX_ROW_PAD * 2
        rows.append((item, name_h, height))

    def header_row(top):
        doc.rounded_rect(SIDE, top, width, RX_HEADER, 4, fill=p["primary"])
        doc.font("Helvetica-Bold").font_size(6.2).fill_color(WHITE)
        for i, (name, _) in enumerate(RX_COLUMNS):
            doc.write(name, xs[i] + RX_CELL_PAD, top + 5.6, character_spacing=1, line_break=False)
        return top + RX_HEADER

    first = rows[0][2] if rows else 24
    cursor = _space(doc, y, LABEL_HEIGHT + RX_HEADER + first, limit)
    _draw_lines(doc, [_tiny_label("Prescription", p["primary"])], SIDE, cursor, width)
    cursor = header_row(cursor + LABEL_HEIGHT)
    if not rows:
        doc.font("Helvetica-Oblique").font_size(BODY_SIZE).fill_color(SOFT)
        gtext(doc, "No medicines prescribed", SIDE + RX_CELL_PAD, cursor + 7,
              width - RX_CELL_PAD * 2)
        cursor += 24
    for index, (item, name_h, height) in enumerate(rows):
        if cursor + height > limit:
            new_page(doc, True)
            cursor = header_row(PAGE_TOP)
        if index % 2 == 1:
            doc.rect(SIDE, cursor, width, height, fill=p["zebra"])
        top = cursor + RX_ROW_PAD
        _body(doc, item["medicine"], xs[0] + RX_CELL_PAD, top, cell(0), font="Helvetica-Bold",
              colour=p["primary"])
        if item["subLine"]:
            _body(doc, item["subLine"], xs[0] + RX_CELL_PAD, top + name_h + 1, cell(0), 7.2,
                  colour=FAINT)
        _body(doc, item["dose"], xs[1] + RX_CELL_PAD, top, cell(1), 8.2, "Courier", SOFT)
        _body(doc, item["frequency"], xs[2] + RX_CELL_PAD, top, cell(2), 8.4)
        _body(doc, item["duration"], xs[3] + RX_CELL_PAD, top, cell(3), 8.2, "Courier", SOFT)
        _body(doc, item["instructions"], xs[4] + RX_CELL_PAD, top, cell(4), 8.4, colour=SOFT)
        cursor += height
    doc.line(SIDE, cursor, SIDE + width, cursor, p["cardBorder"], 0.7)
    return cursor


def _callout(doc, view, p, y, limit) -> float:
    body = " ".join(view["complicationNotice"])
    width = doc.page.width - SIDE * 2
    text_x, inner = SIDE + 38, width - 38 - 14
    lines = [_line("COMPLICATION OR REACTION", "Helvetica-Bold", 6.8, INK, 0, 1.3, True),
             _line(body, "Helvetica", 8.4, SOFT, 3)]
    height = max(36, _measure_lines(doc, lines, inner) + 20)
    top = _space(doc, y, height, limit)
    doc.rounded_rect(SIDE, top, width, height, CARD_RADIUS, fill=p["callout"])
    cx, cy = SIDE + 19, top + height / 2
    circle(doc, cx, cy, 9, p["accent"])
    doc.font("Helvetica-Bold").font_size(11).fill_color(WHITE)
    doc.write("!", cx - doc.width_of("!") / 2, cy - 11 * 0.718 * 0.5 - 0.4, line_break=False)
    _draw_lines(doc, lines, text_x, top + 10, inner)
    return top + height


def _signature(doc, view, p, y, limit) -> float:
    width = 190
    x = doc.page.width - SIDE - width
    lines = [_line(view["doctor"]["name"], "Helvetica-Bold", 9.2, INK),
             _line(view["doctor"]["signatureTitle"], "Helvetica", 7.6, SOFT, 1)]
    height = 22 + _measure_lines(doc, lines, width)
    top = _space(doc, y, height, limit)
    rule = top + 16
    doc.line(x, rule, x + width, rule, p["cardBorder"], 0.7)
    return _draw_lines(doc, lines, x, rule + 5, width, "right")


def _footer_columns(view, p) -> list[dict]:
    cols = [{"align": "left", "lines": [
        _tiny_label(a["label"], WHITE),
        *[_line(t, "Helvetica", 7.2, p["onBrand"], 3 if i == 0 else 0.5)
          for i, t in enumerate(a["lines"])]]} for a in view["clinic"]["addresses"][:2]]
    cols.append({"align": "right", "lines": [
        _line(view["clinic"]["website"] or "", "Helvetica-Bold", 7.6, WHITE),
        _line(view["clinic"]["legalName"] or "", "Helvetica", 7.2, p["onBrand"], 2)]})
    return cols


def _footer_w(doc) -> float:
    return (doc.page.width - SIDE * 2 - FOOTER_COLUMN_GAP * 2) / 3


def _footer_h(doc, columns) -> float:
    width = _footer_w(doc)
    return max(FOOTER_MIN, max([0, *[_measure_lines(doc, c["lines"], width) for c in columns]])
               + FOOTER_PAD * 2)


def _draw_footer(doc, columns, height, p) -> None:
    page_w, top, width = doc.page.width, doc.page.height - height, _footer_w(doc)
    doc.font("Helvetica").font_size(6.2).fill_color(FAINT)
    gtext(doc, LEGAL_LINE, SIDE, top - 13, page_w - SIDE * 2, 0, "center")
    doc.rect(0, top, page_w, height, fill=p["primary"])
    for index, column in enumerate(columns):
        slot = 2 if column["align"] == "right" else index
        x = SIDE + slot * (width + FOOTER_COLUMN_GAP)
        col_h = _measure_lines(doc, column["lines"], width)
        _draw_lines(doc, column["lines"], x, top + (height - col_h) / 2, width, column["align"])


def _draw(doc, view, logo) -> int:
    doc.page.margins["bottom"] = 0
    p, content = palette(view), view["content"]
    columns = _footer_columns(view, p)
    band = _footer_h(doc, columns)
    limit = doc.page.height - band - LEGAL_BAND
    y = _header_band(doc, view, logo, p) + 14
    y = _parties(doc, view, p, y) + SECTION_GAP
    end = _consultants(doc, view, p, y)
    if end > y:
        y = end + SECTION_GAP
    primary = p["primary"]
    y = _card_columns(doc, p, [
        _paragraph_card(doc, "Chief complaint", view["chiefComplaint"]),
        _bullet_card(doc, "Symptoms", content["symptoms"], primary),
        _paragraph_card(doc, "Examination", content["examination"]),
        _paragraph_card(doc, "Clinical notes", content["clinicalNotes"])], [
        _diagnosis_card(doc, view, p), _severity_card(doc, view, p), _allergy_card(doc, view),
        _bullet_card(doc, "Investigations", content["investigations"], primary)], y, limit)
    y = _prescription(doc, view, p, y + SECTION_GAP, limit) + SECTION_GAP
    y = _card_columns(doc, p, [
        _bullet_card(doc, "Procedures", content["procedures"], primary) if content["procedures"]
        else _paragraph_card(doc, "Procedures", "No procedures recorded", italic=True)], [
        _paragraph_card(doc, "Follow-up", "\n".join(content["followUp"])),
        _paragraph_card(doc, "Payment", "\n".join(content["payment"]))], y, limit)
    if content["advice"]:
        y = _card_columns(doc, p, [_bullet_card(doc, "Advice", content["advice"], primary)], [],
                          y + STACK_GAP, limit)
    y = _callout(doc, view, p, y + SECTION_GAP, limit)
    _signature(doc, view, p, y + 2, limit)
    start, count = doc.buffered_page_range()
    for page in range(start, start + count):
        doc.switch_to_page(page)
        _draw_footer(doc, columns, band, p)
    return count


def render(view: dict, logo) -> bytes:
    return pdf.render_fitted(lambda doc, scale: _draw(doc, view, logo))
