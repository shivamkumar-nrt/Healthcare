"""The pharmacy PDFs render as well-formed multi-page documents (no database needed)."""

from datetime import datetime

import pytest

from app.core import pharmacy_pdf as p

fitz = pytest.importorskip("fitz")


class _Pdf(bytes):
    """The PDF bytes, with the text of every page (the streams are compressed like pdfkit's)."""

    @property
    def pages(self) -> list[str]:
        return [page.get_text() for page in fitz.open(stream=bytes(self), filetype="pdf")]


def _ok(pdf: bytes, pages: int | None = None) -> _Pdf:
    assert pdf.startswith(b"%PDF-") and pdf.rstrip().endswith(b"%%EOF")
    found = _Pdf(pdf)
    if pages is not None:
        assert len(found.pages) == pages
    return found


def test_money_groups_like_en_in():
    assert p.money(1234567.8) == "12,34,567.80" and p.money(None) == "0.00" and p.money(-5) == "-5.00"


def test_rfq_and_challans():
    head = {"clinicName": "Care (Pharmacy)", "clinicAddress": "1 Road", "drugLicenses": ["DL1"]}
    rfq = _ok(p.render_rfq({**head, "gstin": "G", "reference": "RFQ-1", "indentCode": "PI-1",
                            "issuedOn": "2026-09-18", "requiredBy": None,
                            "supplier": {"name": "Sup", "phone": "1", "email": None},
                            "items": [{"name": f"Item {i}", "qty": i, "notes": "n" if i % 2 else None}
                                      for i in range(80)], "notes": "x"}))
    assert "REQUEST FOR QUOTATION" in rfq.pages[0] and len(rfq.pages) > 1
    line = {"medicineName": "Para", "batchNo": None, "expiryDate": None, "quantity": 5,
            "receivedQty": None, "unitCost": 2.5}
    note = _ok(p.render_dispatch_note({**head, "code": "DN-1", "kind": "return", "status": "Sent",
                                       "dispatchedAt": datetime(2026, 9, 18, 14, 5),
                                       "from": "A", "to": "B", "requisitionCode": "R1",
                                       "notes": "n", "lines": [line] * 90, "totalQty": 450,
                                       "totalValue": 1125}), 2)
    assert "STOCK RETURN CHALLAN" in note.pages[0]
    _ok(p.render_transfer_challan({**head, "code": "T-1", "dispatchedAt": datetime(2026, 9, 18),
                                   "status": "Received", "from": "A", "to": "B",
                                   "medicineName": "Para", "medicineCode": "", "batchNo": "B1",
                                   "expiryDate": "2027-01-01", "quantity": 10, "receivedQty": 8,
                                   "reason": "r", "notes": "n"}), 1)


def test_invoice_paginates_and_numbers_pages():
    line = {"serial": 1, "medicineName": "Paracetamol 500mg " * 3, "batchNo": "B1",
            "expiryDate": "2028-01-18", "hsnCode": "3004", "packSize": "10's", "qty": 2,
            "mrp": 30, "rate": 25, "discountAmount": 0, "taxableValue": 50, "gstPercent": 12,
            "cgstAmount": 3, "sgstAmount": 3, "igstAmount": 0, "totalAmount": 56}
    invoice = {
        "invoiceNumber": "INV/1", "code": "S-1", "invoiceDate": "2026-09-18",
        "financialYear": "2026-27", "issuedAt": "2026-09-18T06:12:00+00:00", "counterName": "C1",
        "supplier": {"tradeName": "Care", "legalName": "Care Pvt", "gstin": "07ABC",
                     "stateCode": "07", "address": "Delhi", "drugLicenses": ["DL"],
                     "phone": "99", "email": "a@b.c", "brandColor": "#14b8a6"},
        "buyer": {"name": "ravi", "mobile": "9", "gstin": None, "placeOfSupplyStateCode": "07"},
        "pharmacist": {"name": "P", "registrationNo": "R1"}, "prescriber": {"name": None},
        "lines": [{**line, "serial": i + 1} for i in range(60)],
        "hsnSummary": [{"hsnCode": "3004", "ratePercent": 12, "qty": 120, "taxableValue": 3000,
                        "cgst": 180, "sgst": 180, "igst": 0}],
        "totals": {"grossAmount": 3000, "discountAmount": 10, "taxableValue": 3000,
                   "cgstAmount": 180, "sgstAmount": 180, "igstAmount": 0, "roundOffAmount": 0.4,
                   "deliveryCharge": 50, "deliveryGstPercent": 18, "deliveryGstAmount": 7.6,
                   "invoiceTotal": 3360, "amountInWords": "Three thousand rupees only"},
        "payment": {"method": "Cash", "paidAmount": 3000, "dueAmount": 360, "status": "Partial",
                    "tenders": [{"method": "Cash", "amount": 3000}]},
        "isInterState": False, "isAdjusted": True, "remark": "thanks"}
    pdf = _ok(p.render_invoice(invoice))
    assert len(pdf.pages) >= 2 and "Page 2 of" in pdf.pages[1] and "TAX INVOICE" in pdf.pages[0]
    _ok(p.render_invoice({**invoice, "lines": [line], "isInterState": True, "hsnSummary": []}), 1)
