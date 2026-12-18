"""Small pdfkit behaviours the print designs rely on, over `app.core.pdf.Doc`.

`lineGap` text (every line advances by line height + gap, the trailing gap included, as pdfkit
leaves `doc.y`), circles, tints, the Times fonts, and the shared page-furniture helpers.
"""

import re

from app.core import pdf

def clean(value) -> str:
    """The designs' branding `clean`: printable characters only."""
    return pdf.printable(value) if isinstance(value, str) else ""


def lines_of(doc, value: str, width: float | None, spacing: float = 0) -> list[str]:
    return doc._wrap(value, width, spacing) if value else []


def gheight(doc, value: str, width: float, size: float, font: str = "Helvetica",
            gap: float = 0, spacing: float = 0) -> float:
    """heightOfString({ width, lineGap })."""
    if not value:
        return 0
    doc.font(font).font_size(size)
    return len(lines_of(doc, value, width, spacing)) * (doc.line_height() + gap)


def gtext(doc, value: str, x: float, y: float, width: float, gap: float = 0,
          align: str = "left", spacing: float = 0) -> float:
    """Text with a line gap; the font, size and colour are the doc's current ones."""
    cursor = y
    for line in lines_of(doc, value, width, spacing):
        doc.write(line, x, cursor, width=width, align=align, character_spacing=spacing,
                 line_break=False)
        cursor += doc.line_height() + gap
    doc.x, doc.y = x, cursor
    return cursor


def circle(doc, cx: float, cy: float, r: float, fill: str) -> None:
    doc.rounded_rect(cx - r, cy - r, 2 * r, 2 * r, r, fill=fill)


def hex_tint(value, strength: float, fallback: str = "#6b6575") -> str:
    """Mixes a brand colour toward white, keeping `strength` of it."""
    raw = (value or "").strip().lstrip("#") if isinstance(value, str) else ""
    if re.fullmatch(r"[0-9a-fA-F]{3}", raw):
        raw = "".join(c * 2 for c in raw)
    if not re.fullmatch(r"[0-9a-fA-F]{6}", raw):
        raw = fallback.lstrip("#")
    keep = min(1.0, max(0.0, strength))
    channels = [int(255 - (255 - int(raw[i:i + 2], 16)) * keep + 0.5) for i in (0, 2, 4)]
    return "#" + "".join(f"{c:02x}" for c in channels)


def brand_hex(value, fallback: str = "#6b6575") -> str:
    return hex_tint(value, 1, fallback)


def image_size(data: bytes) -> tuple[float, float] | None:
    try:
        picture = pdf._decode_image(data)
        return picture.width, picture.height
    except (ValueError, KeyError, Exception):  # noqa: BLE001 - unreadable image: typed name
        return None


def new_page(doc, zero_bottom_margin: bool = False) -> None:
    doc.add_page()
    if zero_bottom_margin:
        doc.page.margins["bottom"] = 0


def dedupe_lines(values) -> list[str]:
    seen, out = set(), []
    for line in values:
        key = line.lower()
        if line and key not in seen:
            seen.add(key)
            out.append(line)
    return out
