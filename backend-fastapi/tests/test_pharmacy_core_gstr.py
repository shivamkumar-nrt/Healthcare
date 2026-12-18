"""GSTR returns, the purchase register and the Tally export, against FastAPI and live NestJS."""

import pytest

from tests import pharmacy_core as core
from tests.test_pharmacy_core_stores import stocked

DAY = "2025-05-10"
PERIOD = "dateFrom=2025-05-01&dateTo=2025-05-31"


def sale(engine, clinic, medicine, number, items, **values):
    row = {"tenantId": clinic["tenant"], "code": number, "invoiceNumber": number,
           "invoiceDate": DAY, "branchId": clinic["branch"], "customerType": "walkin",
           "customerName": "Ravi & Sons", "paymentMethod": "Cash", "createdBy": core.new_id(),
           **values}
    sale_id = core.add(engine, "pharmacy_pos_sales", **row)
    for code, rate, taxable, tax, name in items:
        core.add(engine, "pharmacy_pos_sale_items", saleId=sale_id, medicineId=medicine,
                 medicineCode="M", medicineName=name, qty=2, unitPrice=taxable / 2,
                 gstPercent=rate, taxableValue=taxable, cgstAmount=tax, sgstAmount=tax,
                 totalAmount=taxable + 2 * tax, hsnCode=code)
    return sale_id


def seed(engine, clinic):
    tenant = clinic["tenant"]
    medicine, (batch, _) = stocked(engine, clinic, "Arnica", "W1")
    core.sql(engine, 'UPDATE pharmacy_medicines SET "salesUnitLabel" = \'Tablet\','
                     ' "unitsPerPurchaseUnit" = 10 WHERE id = :i', i=medicine)
    core.add(engine, "pharmacy_gst_profiles", tenantId=tenant, legalName="Clinic <Ltd>",
             gstin="29AAAAA0000A1Z5", stateCode="29", invoicePrefix="CL", hsnDigits=4)
    core.add(engine, "pharmacy_tax_rates", tenantId=tenant, hsnCode="3004",
             description="Medicaments", effectiveFrom="2020-01-01")
    one = sale(engine, clinic, medicine, "INV-2",
               (("300490", 12, 100, 6, "Arnica"), ("300490", 12, 50, 3, "Belladonna")),
               totalAmount=168, cgstAmount=9, sgstAmount=9)
    sale(engine, clinic, medicine, "INV-1", ((None, 0, 40, 0, "Saline"),), totalAmount=40,
         paymentMethod="UPI")
    sale(engine, clinic, medicine, "INV-3", (("9999", 5, 200, 5, "Gauze"),), totalAmount=269,
         buyerGstin="29bbbbb1111b1z5", placeOfSupplyStateCode="29", deliveryCharge=59,
         deliveryGstPercent=18, deliveryGstAmount=9, cgstAmount=9.5, sgstAmount=9.5)
    note = core.add(engine, "pharmacy_credit_notes", tenantId=tenant, noteNumber="CL/CN/1",
                    financialYear="2025-26", noteDate="2025-05-20", branchId=clinic["branch"],
                    saleId=one, originalInvoiceNumber="INV-2", originalInvoiceDate=DAY,
                    customerName="Ravi", totalAmount=56, createdByUserId=core.new_id())
    core.add(engine, "pharmacy_credit_note_items", tenantId=tenant, creditNoteId=note,
             medicineId=medicine, medicineName="Arnica", qty=1, hsnCode="300490", gstPercent=12,
             taxableValue=50, cgstAmount=3, sgstAmount=3, totalAmount=56)
    supplier = core.add(engine, "pharmacy_suppliers", tenantId=tenant, code="S1", name="Acme",
                        gstin="27ABCDE1234F1Z5")
    local = core.add(engine, "pharmacy_suppliers", tenantId=tenant, code="S2", name="Local")
    for code, party, number, status, igst, cgst in (
            ("B1", supplier, "A-1", "Unpaid", 18, 0), ("B2", local, "L-9", "Paid", 0, 9),
            ("B3", supplier, "A-2", "Cancelled", 18, 0)):
        core.add(engine, "pharmacy_supplier_bills", tenantId=tenant, code=code, supplierId=party,
                 supplierBillNo=number, billDate=DAY, taxableValue=100, igstAmount=igst,
                 cgstAmount=cgst, sgstAmount=cgst, totalAmount=118, status=status,
                 createdBy=core.new_id())
    for code, number, value in (("G1", "A-1", 118), ("G2", " a-9 ", 77.5), ("G3", None, 10)):
        core.add(engine, "pharmacy_goods_receipts", tenantId=tenant, code=code,
                 supplierId=supplier, receiptDate=DAY, supplierInvoiceNo=number, totalValue=value)
    order = core.add(engine, "pharmacy_purchase_orders", tenantId=tenant, supplierId=supplier,
                     code="PO1", orderDate=DAY, status="Received", createdBy=core.new_id())
    core.add(engine, "pharmacy_purchase_order_items", tenantId=tenant, purchaseOrderId=order,
             medicineId=medicine, medicineName="Arnica", qty=5, receivedQty=3, unitPrice=11.5,
             amount=57.5)
    core.add(engine, "pharmacy_write_offs", tenantId=tenant, code="WO-1", medicineId=medicine,
             batchId=batch, batchNo="B9", medicineName="Arnica", quantity=1,
             totalCost=12.5, status="Approved", requestedByUserId=core.new_id(),
             approvedAt="2025-05-11 12:00:00")


def run(client, engine):
    clinic, other = core.clinic(engine), core.clinic(engine)
    call = core.Calls(client, clinic)
    seed(engine, clinic)
    for path in ("gstr1", "gstr3b", "purchase-register"):
        base = f"/returns/{path}"
        call(f"{path} bad", "GET", f"{base}?dateFrom=x&branchId=1&zz=1")
        call(f"{path} reader", "GET", f"{base}?{PERIOD}", who="reader")
        call(f"{path} empty", "GET", f"{base}?{PERIOD}", clinic=other)
        call(path, "GET", f"{base}?{PERIOD}")
    call("gstr1 branch", "GET", f"/returns/gstr1?{PERIOD}&branchId={clinic['branch']}")

    call("map", "GET", "/tally/ledger-map")
    call("map bad", "PUT", "/tally/ledger-map", json={"map": [1], "zz": 1})
    call("map none", "PUT", "/tally/ledger-map", json={})
    call("map reader", "PUT", "/tally/ledger-map", who="reader", json={"map": {}})
    call("map save", "PUT", "/tally/ledger-map",
         json={"map": {"cashLedger": "Till", "salesByRate": {"12": "Twelve"}, "extra": 1}})
    call("map save again", "PUT", "/tally/ledger-map", json={"map": {"upiLedger": "U"}})
    call("map after", "GET", "/tally/ledger-map")

    export = f"/tally/export?{PERIOD}"
    call("export bad", "GET", "/tally/export?dateTo=2&mode=x&companyName=a&companyName=b")
    call("export reader", "GET", export, who="reader")
    call("export empty", "GET", export, clinic=other)
    call("export", "GET", export)
    call("export invoice", "GET", f"{export}&mode=invoice&companyName=A%26B%20%22Co%22")
    return call.log


@pytest.fixture(scope="module")
def app():
    return core.app_fixture()


@pytest.fixture(scope="module")
def ours(app):
    return core.results_of(run, app)


def test_works(ours):
    for step in ("gstr1", "gstr3b", "purchase-register", "map save", "map after", "export",
                 "export invoice"):
        assert ours[step][0] == 200, (step, ours[step])
    assert ours["gstr1"][1]["data"]["counts"] == {"invoices": 3, "creditNotes": 1}


def test_matches_nestjs(app, ours):
    core.compare(run, app, ours)
