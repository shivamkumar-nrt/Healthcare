"""The pharmacy file importers (suppliers, invoices, opening bills, credit), against both servers."""

import io

import openpyxl
import pytest

from tests import pharmacy_core as core
from tests.pharmacy_support import medicine

GST = "27ABCDE1234F1Z5"


def csv(name, text):
    return {"file": (name, text.encode(), "text/csv")}


def xlsx(rows):
    book = openpyxl.Workbook()
    for row in rows:
        book.active.append(row)
    out = io.BytesIO()
    book.save(out)
    return {"file": ("f.xlsx", out.getvalue(),
                     "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")}


def run(client, engine):
    clinic = core.clinic(engine, "tenant:pharmacy.billing:payment")
    other = core.clinic(engine)
    t = clinic["tenant"]
    call = core.Calls(client, clinic)
    tag = core.new_id()[-6:]

    # suppliers
    sup = "/suppliers/import"
    file = csv("s.csv", "Supplier Name,GSTIN,Phone,Email,Credit Days,DL Valid Upto,State\n"
               f"Acme Pharma,{GST},9876543210,acme@example.test,30,31/12/2027,\n"
               "Beta Labs,,9123456780,beta@example.test,,10/2028,KA\n"
               ",,,,,,\n"
               "Gamma,,9876543210,,x,,\n"
               "Delta,,,,5,31/02/2027,\n"
               "Epsilon,,,Acme@Example.test,,,\n")
    call("sup reader", "POST", sup, who="reader", files=file)
    call("sup not multipart", "POST", sup, json={})
    call("sup no file", "POST", sup, files={"f": (None, "x")})
    call("sup bad ext", "POST", sup, files=csv("s.txt", "a"))
    call("sup empty", "POST", sup, files=csv("s.csv", ""))
    call("sup no header", "POST", sup, files=csv("s.csv", "a,b\n1,2\n"))
    call("sup no rows", "POST", sup, files=csv("s.csv", "Supplier Name\n"))
    call("sup import", "POST", sup, files=file)
    call("sup again", "POST", sup, files=csv("s.csv", "Name,Credit Limit\nAcme Pharma,5000\n"))
    call("sup xlsx", "POST", sup, files=xlsx([["Party", "GST No"], ["Zeta", "29ABCDE1234F1Z5"]]))
    call("sup foreign", "POST", sup, clinic=other, files=csv("s.csv", "Name\nAcme Pharma\n"))
    call.rows(engine, "sup rows", 'SELECT name, code, gstin, "stateCode", "creditDays",'
              ' "creditLimit", "drugLicenseValidUpto", phone FROM pharmacy_suppliers'
              ' WHERE "tenantId" = :t ORDER BY code')

    # opening bills
    bills = "/supplier-bills/import"
    file = csv("b.csv", "Supplier,Bill No,Date,Due,Amount,Paid\n"
               "Acme Pharma,B-1,01/04/2026,30/04/2026,1000,400\n"
               "acme pharma,B-1,01/04/2026,,1000,0\n"
               "Nobody,B-2,01/04/2026,,10,0\n"
               "Beta Labs,B-3,01/04/2026,,0,0\n"
               "Beta Labs,B-4,01/04/2026,,100,200\n"
               "Beta Labs,B-5,45/04/2026,,100,\n"
               "Beta Labs,B-6,Apr 2026,,\"1,250.50\",\n"
               "Beta Labs,,01/04/2026,,10,\n")
    call("bill no permission", "POST", bills, who="reader", files=file)
    call("bill missing columns", "POST", bills, files=csv("b.csv", "Supplier,Date\nx,1\n"))
    call("bill import", "POST", bills, files=file)
    call("bill again", "POST", bills, files=file)
    call.rows(engine, "bill rows", 'SELECT "supplierBillNo", "billDate", "dueDate", "totalAmount",'
              ' "paidAmount", status::text, notes FROM pharmacy_supplier_bills'
              ' WHERE "tenantId" = :t ORDER BY "supplierBillNo"')

    # patient credit
    patient = core.add(engine, "patients", patientNumber=f"U{tag}", fullName=f"Asha {tag}",
                       phone=f"9{tag}0".ljust(10, "0")[:10])
    core.add(engine, "patient_tenant_links", patientId=patient, tenantId=t)
    twin = [core.add(engine, "patients", patientNumber=f"T{tag}{i}", fullName=f"Twin {tag}",
                     phone="9000000001") for i in range(2)]
    for p in twin:
        core.add(engine, "patient_tenant_links", patientId=p, tenantId=t)
    outsider = core.add(engine, "patients", patientNumber=f"X{tag}", fullName="Outsider")
    credit = "/patients/credit-balances/import"
    file = csv("c.csv", "UHID,Name,Phone,Balance,Remarks\n"
               f"U{tag},,,500,advance\n"
               f",Asha {tag},,(20),\n"
               f",,9000000001,10,\n"
               f",Twin {tag},,10,\n"
               f"X{tag},,,10,\n"
               f"U{tag},,,abc,\n"
               f"U{tag},,,0,\n"
               f"U{tag},,,\"1,000.50\",\n")
    call("credit permission", "POST", credit, who="reader", files=file)
    call("credit import", "POST", credit, files=file)
    call("credit xlsx", "POST", credit, files=xlsx([["UHID", "Amount"], [f"U{tag}", 12.5]]))
    call.rows(engine, "wallet rows", 'SELECT amount, source, reference, note, "runningBalance"'
              ' FROM patient_wallet_entries WHERE "tenantId" = :t ORDER BY "createdAt", amount')
    assert outsider

    # goods receipts
    arnica = medicine(engine, t, "Arnica 30", "M1", genericName="Arnica", strength="30C",
                      unitsPerPurchaseUnit=10, gstPercent=12)
    medicine(engine, t, "Calendula", "M2", genericName="Calendula", strength="Q")
    acme = core.sql(engine, 'SELECT id FROM pharmacy_suppliers WHERE "tenantId" = :t'
                            ' AND name = \'Acme Pharma\'', t=t)
    twin_supplier = core.add(engine, "pharmacy_suppliers", tenantId=t, code="SX", name="Twin A",
                             gstin="29ZZZZZ1234Z1Z1")
    grn = "/goods-receipts/import"
    head = "Invoice No,Invoice Date,GSTIN,Item,Batch,Expiry,MRP,Rate,Qty,Free,Dis,GST\n"
    file = csv("g.csv", head +
               f"INV-1,01/04/2026,{GST},Arnica 30,B1,12/2028,100,50,10,2,10,12\n"
               f"INV-1,01/04/2026,{GST},Calendula,B2,31/12/2028,50,25,4,,,\n"
               f"INV-1,01/04/2026,{GST},Unknown drug,B3,31/12/2028,50,25,4,,,\n"
               f"INV-1,01/04/2026,{GST},Calendula,B4,31/12/2028,50,0,4,,,\n"
               f"INV-1,01/04/2026,{GST},Calendula,B5,not a date,50,25,4,,,\n"
               f"INV-2,02/04/2026,29ZZZZZ1234Z1Z1,Calendula,B6,12/2028,50,25,4,,,\n"
               f"INV-3,02/04/2026,,Calendula,B7,12/2028,50,25,4,,,\n"
               f"INV-4,02/04/2026,99AAAAA0000A1Z9,Calendula,B8,12/2028,50,25,4,,,\n"
               f"INV-5,bad,{GST},Calendula,B9,12/2028,50,25,4,,,\n")
    call("grn no permission", "POST", grn, who="reader", files=file)
    call("grn bad supplier", "POST", grn, files=file, data={"supplierId": core.new_id()})
    call("grn wrong supplier", "POST", grn, files=file, data={"supplierId": twin_supplier})
    call("grn import", "POST", grn, files=file)
    call("grn again", "POST", grn, files=file)
    call("grn form supplier", "POST", grn, data={"supplierId": str(acme)}, files=csv(
        "g.csv", head.replace("GSTIN", "Party") + "INV-9,,x,Arnica 30,B9,12/2029,100,50,3,,,\n"))
    call("grn bad columns", "POST", grn, files=csv("g.csv", "Item,Batch\nx,y\n"))
    call("grn header cell", "POST", grn, files=csv(
        "g.csv", "Invoice No,GST,Item,Batch,Expiry,Rate,Qty\n"
                 f"INV-7,{GST},Arnica 30,B1,12/2028,5,1\nINV-8,xx,Arnica 30,B1,12/2028,5,1\n"))
    call.rows(engine, "grn rows", 'SELECT code, "supplierInvoiceNo", "totalValue", "lineCount",'
              ' "chargedQty", "freeQty" FROM pharmacy_goods_receipts WHERE "tenantId" = :t'
              ' ORDER BY code')
    call.rows(engine, "batch rows", 'SELECT "batchNo", "expiryDate", mrp, "purchasePrice",'
              ' "stockQty" FROM pharmacy_medicine_batches WHERE "tenantId" = :t ORDER BY "batchNo"')
    assert arnica
    return untagged(call.log, tag)


def untagged(value, tag):
    if isinstance(value, (list, tuple)):
        return [untagged(v, tag) for v in value]
    if isinstance(value, dict):
        return {k: untagged(v, tag) for k, v in value.items()}
    return value.replace(tag, "TAG") if isinstance(value, str) else value


@pytest.fixture(scope="module")
def app():
    return core.app_fixture()


@pytest.fixture(scope="module")
def ours(app):
    return core.results_of(run, app)


def test_works(ours):
    for step in ("sup import", "sup xlsx", "bill import", "credit import", "grn import"):
        assert ours[step][0] == 201, (step, ours[step])
    assert ours["sup import"][1]["data"]["createdCount"] >= 2
    assert ours["grn import"][1]["data"]["receipts"]


def test_matches_nestjs(app, ours):
    core.compare(run, app, ours)
