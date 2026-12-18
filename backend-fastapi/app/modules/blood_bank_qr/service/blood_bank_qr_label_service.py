"""Port of blood-bank-label-pdf.ts: the 4 x 2.5 inch unit/component label, drawn on app.core.pdf
(pdfkit AFM widths, kerning and wrapping). Carries no donor or patient data."""

import zlib

from app.core import pdf

LABEL_WIDTH = 288
LABEL_HEIGHT = 180
MARGIN = 10
QR_SIZE = 104
_write = pdf.Doc.text  # draws a string at a position on the label


def render(label: dict, grey: list[bytes]) -> bytes:
    """`label` is the label payload (ISO dates); `grey` the QR image's pixel rows."""
    side = len(grey)
    qr = pdf._Image(side, side, "raw", zlib.compress(b"".join(grey)), colorspace="DeviceGray")
    text_x = MARGIN + QR_SIZE + 10
    text_width = LABEL_WIDTH - text_x - MARGIN
    full_width = LABEL_WIDTH - MARGIN * 2
    doc = pdf.Doc(margin=MARGIN, size=(LABEL_WIDTH, LABEL_HEIGHT))
    _write(doc.font("Helvetica-Bold").font_size(8), label["bloodBankName"], MARGIN, MARGIN,
           width=full_width, line_break=False)
    doc.image(qr, MARGIN, 30, (QR_SIZE, QR_SIZE))

    def line(value: str, font: str, size: float, y: float | None = None) -> None:
        _write(doc.font(font).font_size(size), value, text_x, doc.y if y is None else y,
               width=text_width)

    line(label["bloodGroup"], "Helvetica-Bold", 26, 28)
    line(f"{label['abo']}  Rh {label['rh']}", "Helvetica", 8)
    doc.y += doc.line_height() * 0.4
    line(label["unitNumber"], "Helvetica-Bold", 9)
    if label["componentNumber"]:
        line(label["componentNumber"], "Helvetica", 8)
    if label["components"]:
        line(f"Component: {', '.join(label['components'])}", "Helvetica", 8)
    line(f"Collected: {label['collectedAt'][:10]}", "Helvetica", 8)
    if label["expiresAt"]:
        line(f"Expires: {label['expiresAt'][:10]}", "Helvetica-Bold", 8)
    _write(
        doc.font("Helvetica").font_size(6),
        "Scan to verify in Klinivate. Do not transfuse without bedside checks.", MARGIN,
        LABEL_HEIGHT - MARGIN - 8, width=full_width, line_break=False)
    return doc.to_bytes()
