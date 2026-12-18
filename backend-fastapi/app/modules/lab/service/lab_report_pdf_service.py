"""The lab report PDF: lab-report-pdf.ts (coloured bands, patient panel, bordered result grid)."""

import re
from datetime import date, datetime

from app.core import pdf

MARGIN = 28
TEXT, MUTED, BORDER, PANEL, SECTION, CRITICAL = (
    "#111111", "#4b5563", "#8c8c8c", "#f3f3f3", "#c9c9c9", "#b91c1c")
COLUMNS = [("Test Name", .30), ("Result", .15), ("Units", .13),
           ("Biological Ref. Interval", .26), ("Status", .16)]
ROW, BAND, FOOTER = 20, 40, 36
ALARM = ("If test results are alarming or unexpected, client is advised to contact the laboratory"
         " immediately for possible remedial action.")


def info_band_height(lines: int) -> float:
    return 26 if lines <= 0 else min(62, 19 + lines * 10.5 + 6)


def _tint(hex_: str, amount: float) -> str:
    out = "#"
    for i in (1, 3, 5):
        v = int(hex_[i:i + 2], 16)
        out += f"{round(v + (255 - v) * amount):02x}"
    return out


def _readable_on(hex_: str) -> str:
    r, g, b = (int(hex_[i:i + 2], 16) for i in (1, 3, 5))
    return "#1f1f1f" if (r * 299 + g * 587 + b * 114) / 1000 > 150 else "#ffffff"


def _stamp(value) -> str:
    """dd/mm/yyyy hh:mm:ss AM, as the reference reports print timestamps."""
    if not value:
        return "-"
    if isinstance(value, datetime):
        moment = value
    elif isinstance(value, date):
        return value.strftime("%d/%m/%Y")
    else:
        text = str(value)
        if re.fullmatch(r"\d{4}-\d{2}-\d{2}", text):
            return f"{text[8:10]}/{text[5:7]}/{text[:4]}"
        try:
            moment = datetime.fromisoformat(text.replace("Z", "+00:00"))
        except ValueError:
            return text
    hour = moment.hour % 12 or 12
    return (f"{moment:%d/%m/%Y} {hour:02d}:{moment:%M:%S}{'PM' if moment.hour >= 12 else 'AM'}")


def build(data: dict) -> bytes:
    """`data` carries the NestJS LabReportPdfData fields (see report._document)."""
    def draw(doc: "pdf.Doc") -> None:
        W, H = doc.page.width, doc.page.height
        cw = W - MARGIN * 2
        clinic = data.get("clinic") or pdf.fallback_clinic()
        label = (data.get("labName") or "").strip() or clinic["clinicName"] or "Laboratory"
        status = (data.get("reportStage") or "").strip() or (
            "Final" if data["status"] in ("Report Ready", "Report Sent", "Delivered")
            else "Preliminary")
        age = f"{data['patientAge']} Years" if data.get("patientAge") is not None else None
        color = data.get("reportColor") if re.fullmatch(r"#[0-9a-fA-F]{6}",
                                                        data.get("reportColor") or "") else "#fdc82f"
        soft, on_band = _tint(color, .72), _readable_on(color)
        phone = (data.get("labPhone") or "").strip() or clinic.get("phone")
        email = (data.get("labEmail") or "").strip() or clinic.get("email")
        logo = data.get("logo") or clinic.get("logo")
        limit = H - FOOTER - 16
        doc.page.margins["bottom"] = 0

        def fit(value: str, width: float) -> str:
            value = pdf.printable(value) if value else ""
            if doc.width_of(value) <= width:
                return value
            while len(value) > 1 and doc.width_of(value + "...") > width:
                value = value[:-1]
            return value + "..."

        def put(value, x, y, width=None, align="left"):
            doc.text(value, x, y, width=width, align=align, line_break=False)

        def watermark() -> None:
            mark = data.get("logo") or clinic.get("logo")
            if not data.get("watermark") or not mark:
                return
            doc.save()
            try:
                from app.core.pdf import _decode_image
                img = _decode_image(mark)
                ratio = min(320 / img.width, 320 / img.height)
                doc.opacity(0.09)
                doc.image(mark, (W - img.width * ratio) / 2, (H - img.height * ratio) / 2, (320, 320))
            except Exception:
                pass
            doc.restore()

        def header() -> float:
            watermark()
            doc.rect(0, 0, W, BAND, fill=color)
            name_x = MARGIN
            if logo:
                try:
                    doc.image(logo, MARGIN, 5, (220, 30))
                    from app.core.pdf import _decode_image
                    img = _decode_image(logo)
                    name_x = MARGIN + img.width * min(220 / img.width, 30 / img.height) + 10
                except Exception:
                    name_x = MARGIN
            name_w = MARGIN + cw * .55 - name_x - 8
            if name_w > 40:
                doc.fill_color(on_band).font("Helvetica-BoldOblique").font_size(
                    14 if name_x > MARGIN else 22)
                put(fit(label, name_w), name_x, 14 if name_x > MARGIN else 8)
            addr = clinic["addresses"][0]["lines"] if clinic["addresses"] else []
            contact = [", ".join(addr) or None,
                       "   ".join(filter(None, (f"Tel: {phone}" if phone else None, email))) or None,
                       f"Web: {clinic['website']}" if clinic.get("website") else None]
            doc.fill_color(on_band).font("Helvetica-Bold").font_size(7)
            for i, line in enumerate([c for c in contact if c][:3]):
                put(fit(line, cw * .45), MARGIN + cw * .55, 7 + i * 9.5, cw * .45, "right")
            lines = [l for l in [*addr, clinic.get("locality") or ""] if l][:4]
            info_h = info_band_height(len(lines))
            doc.rect(0, BAND, W, info_h, fill=soft)
            doc.fill_color(TEXT).font("Helvetica-Bold").font_size(8)
            put(fit(label.upper(), 190), MARGIN + 8, BAND + 8)
            for i, line in enumerate(lines):
                put(fit(line.upper(), 190), MARGIN + 8, BAND + 19 + i * 10.5)
            y = BAND + info_h + 12
            gap, panel_h = 14, 5 * 14 + 14
            doc.line_width(.7).rounded_rect(MARGIN, y, cw, panel_h, 2, fill=PANEL, stroke=BORDER)
            xs, label_w = [MARGIN + 12, MARGIN + cw * .54], 72
            widths = [cw * .54 - 12 - label_w - 22, 150]
            cols = [[("Name", data["patientName"] or "-"), ("Lab No.", data["orderId"]),
                     ("Age / Gender", " / ".join(filter(None, (age, data.get("patientGender"))))
                      or "-"), ("Contact", data.get("patientPhone") or "-"),
                     ("Ref By", data.get("doctorName") or "-")],
                    [("Collected", _stamp(data.get("collectedOn") or data.get("sampleCollectedAt")
                                          or data.get("orderDate"))),
                     ("Collected By", data.get("collectedBy") or "-"),
                     ("Sample ID", data.get("sampleId") or "-"),
                     ("Reported", _stamp(data.get("reportedAt"))), ("Report Status", status)]]
            for c, rows in enumerate(cols):
                for i, (name, value) in enumerate(rows):
                    ry = y + 9 + i * gap
                    doc.fill_color(MUTED).font("Helvetica").font_size(8.5)
                    put(name, xs[c], ry + .5)
                    doc.fill_color(TEXT).font("Helvetica-Bold").font_size(9)
                    put(":", xs[c] + label_w, ry)
                    doc.font_size(9.5)
                    put(fit(str(value), widths[c]), xs[c] + label_w + 10, ry)
            return y + panel_h + 16

        def grid(top: float) -> None:
            x = MARGIN
            doc.line_width(.6)
            for _, w in COLUMNS:
                doc.rect(x, top, cw * w, ROW, stroke=BORDER)
                x += cw * w

        def head(top: float) -> float:
            doc.rect(MARGIN, top, cw, ROW, fill=PANEL)
            grid(top)
            x = MARGIN
            doc.fill_color(TEXT).font("Helvetica-Bold").font_size(8.5)
            for name, w in COLUMNS:
                put(fit(name, cw * w - 8), x + 4, top + 6)
                x += cw * w
            return top + ROW

        def new_page() -> float:
            doc.add_page()
            doc.page.margins["bottom"] = 0
            return header()

        y = header()
        for test in data["tests"]:
            if y + ROW * 3 > limit:
                y = new_page()
            doc.rect(MARGIN, y, cw, ROW, fill=SECTION)
            doc.line_width(.6).rect(MARGIN, y, cw, ROW, stroke=BORDER)
            title = test["testName"] + (f"  ({test['sampleType']})" if test.get("sampleType") else "")
            title = "   ·   ".join(filter(None, (title, f"Performed at: {test['performedAt']}"
                                                  if test.get("performedAt") else None)))
            doc.fill_color(TEXT).font("Helvetica").font_size(9.5)
            put(fit(title, cw - 8), MARGIN + 4, y + 6)
            y = head(y + ROW)
            results = test.get("results") or []
            if not results:
                grid(y)
                doc.fill_color(MUTED).font("Helvetica-Oblique").font_size(9)
                put("As per the attached outside lab report" if test.get("performedAt")
                    else "Result pending", MARGIN + 4, y + 6)
                y += ROW
            for r in results:
                if y + ROW > limit:
                    y = head(new_page())
                flag = (r.get("flag") or "").lower()
                flag = flag if flag in ("high", "low", "critical") else "normal"
                grid(y)
                cells = [r["paramName"], r["value"], r.get("unit") or "", r.get("refRange") or "",
                         flag.capitalize()]
                x = MARGIN
                for i, (_, w) in enumerate(COLUMNS):
                    bold = flag != "normal" and i in (1, 4)
                    doc.fill_color(CRITICAL if bold and flag == "critical" else TEXT).font(
                        "Helvetica-Bold" if bold else "Helvetica").font_size(9.5)
                    put(fit(str(cells[i]), cw * w - 8), x + 4, y + 6)
                    x += cw * w
                y += ROW
        obs = (data.get("labObservations") or "").strip()
        if obs:
            if y + 40 > limit:
                y = new_page()
            y += 10
            doc.fill_color(TEXT).font("Helvetica-Bold").font_size(9)
            lead = "Lab observations: "
            put(lead, MARGIN, y)
            doc.font("Helvetica")
            doc.text(obs, MARGIN + doc.width_of(lead, font="Helvetica-Bold"), y,
                     width=cw - doc.width_of(lead, font="Helvetica-Bold"))
            y = doc.y
        if y + 40 > limit:
            y = new_page()
        doc.fill_color(TEXT).font("Helvetica-Oblique").font_size(9)
        put("This is an electronically validated report. No signature required.", MARGIN,
            min(y + 24, limit - 14))
        if (data.get("verifiedByName") or "").strip():
            doc.font("Helvetica-Bold").font_size(9)
            put(f"Verified by: {data['verifiedByName'].strip()}", MARGIN, min(y + 38, limit - 2))
        start, count = doc.buffered_page_range()
        for i in range(start, start + count):
            doc.switch_to_page(i)
            doc.page.margins["bottom"] = 0
            doc.rect(0, H - FOOTER, W, FOOTER, fill=color)
            doc.fill_color(on_band).font("Helvetica-Oblique").font_size(8)
            put(fit(ALARM, cw), MARGIN, H - FOOTER + 8, cw, "center")
            second = "    ".join(filter(None, (label, f"Tel: {phone}" if phone else None, email)))
            put(fit(second, cw), MARGIN, H - FOOTER + 21, cw, "center")
            doc.fill_color(TEXT).font("Helvetica").font_size(9)
            put(f"Page {i + 1} of {count}", MARGIN, H - FOOTER - 14, cw, "right")

    return pdf.render(draw, margin=MARGIN, buffer_pages=True)
