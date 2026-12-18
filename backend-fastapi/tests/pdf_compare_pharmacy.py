"""Pharmacy PDFs, FastAPI against the live NestJS: structure of every page, route by route.

Each existing parity scenario is replayed against both servers with a recording client that
keeps every PDF the routes return (and fetches the challan again after a receipt, so the
"Received / Short by" lines are covered). The Nth PDF of one server is compared with the Nth of
the other through PyMuPDF: page count and size, every text span (string, x, y, font, size,
colour), every drawing (type, rectangle, colours, width) and the images. Times of day are
masked because the two runs happen minutes apart. Needs NEST_URL, TEST_DATABASE_URL and
`pip install pymupdf`; skipped otherwise. Run it by path:  pytest tests/pdf_compare_pharmacy.py
"""

import os
import re

import httpx
import pytest
from fastapi.testclient import TestClient

from app.config import Settings
from app.main import create_app
from tests import scenario

fitz = pytest.importorskip("fitz")

pytestmark = pytest.mark.skipif(
    not (os.environ.get("NEST_URL") and os.environ.get("TEST_DATABASE_URL")),
    reason="NEST_URL and TEST_DATABASE_URL are needed to compare with NestJS")

TOLERANCE = 0.05
TIME = re.compile(r"\b\d{1,2}:\d{2}\s?(?:[AaPp][Mm])?")


class Recorder:
    """Wraps an HTTP client; keeps the body of every PDF it receives."""

    def __init__(self, client):
        self.client, self.pdfs = client, []

    def request(self, method, url, **kwargs):
        response = self.client.request(method, url, **kwargs)
        self._keep(method, url, response)
        if method == "POST" and url.endswith("/receive") and response.status_code < 300:
            again = self.client.request("GET", url[:-len("/receive")] + "/challan",
                                        headers=kwargs.get("headers"))
            self._keep("GET", url, again)
        return response

    def _keep(self, method, url, response):
        if response.status_code == 200 and "pdf" in response.headers.get("content-type", ""):
            self.pdfs.append((f"{method} {url}", response.content))

    def get(self, url, **kwargs):
        return self.request("GET", url, **kwargs)

    def post(self, url, **kwargs):
        return self.request("POST", url, **kwargs)

    def __getattr__(self, name):
        return getattr(self.client, name)


def _spans(page):
    out = []
    for block in page.get_text("dict")["blocks"]:
        for line in block.get("lines", []):
            for span in line["spans"]:
                out.append((TIME.sub("T", span["text"]), span["origin"][0], span["origin"][1],
                            span["font"], round(span["size"], 2), span["color"]))
    return out


def _drawings(page):
    return [(d["type"], tuple(d["rect"]), d.get("color"), d.get("fill"), d.get("width") or 0)
            for d in page.get_drawings()]


def _near(a, b):
    return all(abs(x - y) <= TOLERANCE for x, y in zip(a, b))


def _row_multiset(spans):
    """Spans as rows by baseline: [(y, sorted cells)], so a different row order is not a difference."""
    rows = {}
    for text, x, y, *style in spans:
        rows.setdefault(round(y, 1), []).append((round(x, 1), text, *style))
    return sorted(rows), sorted(tuple(sorted(cells)) for cells in rows.values())


def differences(nest: bytes, ours: bytes, unordered_rows: bool = False) -> list[str]:
    left, right = fitz.open(stream=nest, filetype="pdf"), fitz.open(stream=ours, filetype="pdf")
    found = []
    if len(left) != len(right):
        return [f"pages: nest={len(left)} fastapi={len(right)}"]
    for number, (a, b) in enumerate(zip(left, right)):
        if (round(a.rect.width, 2), round(a.rect.height, 2)) != (
                round(b.rect.width, 2), round(b.rect.height, 2)):
            found.append(f"page {number} size: nest={a.rect} fastapi={b.rect}")
        sa, sb = _spans(a), _spans(b)
        if len(sa) != len(sb):
            found.append(f"page {number} spans: nest={len(sa)} fastapi={len(sb)}")
        if unordered_rows:
            # The line order of a dispatch note is an unordered read in NestJS (as the JSON
            # parity test treats it): the same rows at the same heights, in any order.
            (ya, ra), (yb, rb) = _row_multiset(sa), _row_multiset(sb)
            if ya != yb or ra != rb:
                found.append(f"page {number} rows differ: nest={ra[:3]} fastapi={rb[:3]}")
            sa = sb = []
        for x, y in zip(sa, sb):
            if x[0] != y[0] or x[3:] != y[3:] or not _near(x[1:3], y[1:3]):
                found.append(f"page {number} span: nest={x} fastapi={y}")
        da, db = _drawings(a), _drawings(b)
        if len(da) != len(db):
            found.append(f"page {number} drawings: nest={len(da)} fastapi={len(db)}")
        for x, y in zip(da, db):
            if (x[0] != y[0] or not _near(x[1], y[1]) or x[2:4] != y[2:4]
                    or abs(x[4] - y[4]) > 0.01):
                found.append(f"page {number} drawing: nest={x} fastapi={y}")
        if len(a.get_images()) != len(b.get_images()):
            found.append(f"page {number} images: nest={len(a.get_images())} "
                         f"fastapi={len(b.get_images())}")
        pa, pb = a.get_pixmap(dpi=50), b.get_pixmap(dpi=50)
        if (pa.width, pa.height) == (pb.width, pb.height):
            differing = sum(1 for p, q in zip(pa.samples, pb.samples) if abs(p - q) > 24)
            if differing / len(pa.samples) > 0.0005:
                found.append(f"page {number} pixels differ by {differing / len(pa.samples):.2%}")
    return found


@pytest.fixture(scope="module")
def app():
    return create_app(Settings(os.environ["TEST_DATABASE_URL"], scenario.SECRET, "soft",
                               frozenset({"klinivate.com"})))


def _both(app, run):
    ours = Recorder(TestClient(app, raise_server_exceptions=False))
    run(ours, app.state.engine)
    with httpx.Client(base_url=os.environ["NEST_URL"], timeout=90) as live:
        theirs = Recorder(live)
        run(theirs, app.state.engine)
    return theirs.pdfs, ours.pdfs


def _compare(app, run, unordered_rows: bool = False):
    theirs, ours = _both(app, run)
    assert theirs, "NestJS returned no PDF"
    assert len(theirs) == len(ours), (len(theirs), len(ours))
    problems = []
    for (nest_name, nest_pdf), (_, our_pdf) in zip(theirs, ours):
        problems += [f"{nest_name}: {line}" for line in differences(nest_pdf, our_pdf, unordered_rows)[:6]]
    assert not problems, "\n".join(problems[:30])


def test_pos_invoice(app):
    from tests.test_pharmacy_pos_invoice import run
    _compare(app, run)


def test_request_for_quotation(app):
    from tests.test_pharmacy_purchase_indent import run
    _compare(app, run)


def test_dispatch_note_challan(app):
    from tests.test_pharmacy_stock_supply import run
    _compare(app, run, unordered_rows=True)


def test_transfer_challan(app):
    from tests.test_pharmacy_orders_stock import run
    _compare(app, run)


# --- richer scenarios: branding, logo, many lines, addressed RFQ ---------------------------------

def _png() -> bytes:
    import struct
    import zlib
    w, h = 90, 40
    raw = b"".join(b"\x00" + b"".join(bytes([20 + x * 2 % 200, 110, 200 - y * 3 % 150, 255])
                                      for x in range(w)) for y in range(h))

    def chunk(kind, data):
        body = kind + data
        return struct.pack(">I", len(data)) + body + struct.pack(">I", zlib.crc32(body))
    return (b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", w, h, 8, 6, 0, 0, 0))
            + chunk(b"IDAT", zlib.compress(raw)) + chunk(b"IEND", b""))


def _uploads(tenant: str) -> list:
    """The clinic's uploads folder under each server's public directory."""
    from pathlib import Path
    roots = [Path(__file__).resolve().parents[1] / "public"]
    if os.environ.get("NEST_CWD"):
        roots.append(Path(os.environ["NEST_CWD"]) / "public")
    return [root / tenant / "uploads" for root in roots]


def rich_invoice(client, engine):
    from tests import pharmacy_support as support
    from tests.test_pharmacy_pos_billing import bill, seed
    clinic = support.clinic(engine)
    tenant = clinic["tenant"]
    for folder in _uploads(tenant):
        folder.mkdir(parents=True, exist_ok=True)
        (folder / "logo.png").write_bytes(_png())
    support.insert(engine, "branding_settings", tenantId=tenant, primaryColor="#0d9488",
                   logoUrl="/public/uploads/logo.png", timezone="Asia/Kolkata")
    call = support.Recorder(client, "/api/v1/pharmacy", clinic)
    found = seed(engine, clinic)
    # NestJS reads a sale's lines in no stated order, so the 34 lines are the same medicine:
    # the PDF is identical whichever order each server happens to read them in.
    med = support.medicine(engine, tenant,
                           "Amoxicillin and Clavulanate Potassium Tablets IP (long-hyphenated)",
                           "BULK-1", hsnCode="3004", gstPercent=12, strength="625mg",
                           packSize="10's")
    support.insert(engine, "pharmacy_medicine_batches", tenantId=tenant, medicineId=med,
                   batchNo="BATCH-LONG-NUMBER", expiryDate="2030-01-01", stockQty=5000,
                   mrp=22.5, sellingPrice=19.5, purchasePrice=10)
    extra = [{"medicineId": med, "qty": 2} for _ in range(34)]
    bodies = {
        "many lines": bill(found, items=extra, discountPercent=5, deliveryCharge=40,
                           buyerGstin="07ABCDE1234F1Z5", notes="Leave at the gate"),
        "local": bill(found, items=[{"medicineId": found["para"], "qty": 3}]),
        "syrup": bill(found, items=[{"medicineId": found["syrup"], "qty": 1}]),
    }
    for step, body in bodies.items():
        made = call(step, "POST", "/pos/checkouts", json=body)
        sale = (made.get("data") or {}).get("id")
        if sale:
            call(step + " pdf", "GET", f"/pos/sales/{sale}/invoice/pdf")


def rich_rfq(client, engine):
    from tests import pharmacy_support as support
    clinic = support.clinic(engine)
    tenant = clinic["tenant"]
    support.insert(engine, "pharmacy_gst_profiles", tenantId=tenant, legalName="Legal Co",
                   tradeName="Trade Pharmacy", gstin="27ABCDE1234F1Z5", stateCode="27",
                   state="MH", city="Pune", addressLine="1 Road, Near the Old Mill", pincode="411001",
                   drugLicense20="DL-20B-123", drugLicense21="DL-21B-456")
    supplier = support.insert(engine, "pharmacy_suppliers", tenantId=tenant, name="Acme Wholesale",
                              code="S1", contactPerson="A", phone="9876543210",
                              email="a@example.test", address="x")
    items = []
    for index in range(45):
        med = support.medicine(engine, tenant, f"Medicine number {index} with a long name",
                               f"RQ-{index}", purchaseUnitLabel="Strip", unitsPerPurchaseUnit=10)
        items.append({"medicineId": med, "qty": index + 1,
                      "notes": f"note {index} " * (1 + index % 4) if index % 2 else None})
    call = support.Recorder(client, "/api/v1/pharmacy", clinic)
    made = call("create", "POST", "/purchase-indents", json={
        "items": items, "supplierIds": [supplier], "requiredBy": "2027-01-31",
        "notes": "Urgent - deliver before the first week. " * 4})["data"]
    call("open", "GET", f"/purchase-indents/{made['id']}/request-pdf")
    quotation = made["quotations"][0]["id"]
    call("addressed", "GET", f"/purchase-indents/{made['id']}/request-pdf?quotationId={quotation}")


def test_pos_invoice_with_branding_logo_and_many_lines(app):
    _compare(app, rich_invoice)


def test_rfq_addressed_and_multi_page(app):
    _compare(app, rich_rfq)
