"""POST pharmacy/medicines/import (template and stock register), against both servers."""

import io

import openpyxl
import pytest

from tests import pharmacy_core as core


def csv(name, text):
    return {"file": (name, text.encode(), "text/csv")}


def xlsx(rows, name="f.xlsx"):
    book = openpyxl.Workbook()
    for row in rows:
        book.active.append(row)
    out = io.BytesIO()
    book.save(out)
    return {"file": (name, out.getvalue(),
                     "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")}


HEAD = ("name,genericName,category,manufacturer,batchNo,mrp,purchasePrice,expiryDate,stockQty,"
        "unitsPerPurchaseUnit,hsnCode,gstPercent,mfgDate,isActive,barcode,supplierId\n")
REGISTER = ("Product Name (without pack),HSN,GST,Pack Size,Unit,Current Stock,M.R.P.,Purchase Price,"
            "Sales Price,Company,Batch,MFG,EXP,Supplier,Inv.No,Inv.Date\n")


def run(client, engine):
    clinic = core.clinic(engine, "tenant:pharmacy.billing:payment")
    other = core.clinic(engine)
    t = clinic["tenant"]
    call = core.Calls(client, clinic)
    tag = core.new_id()[-6:]
    url = "/medicines/import"

    call("no permission", "POST", url, who="reader",
         files=csv("m.csv", HEAD))
    call("not multipart", "POST", url, json={})
    call("no file", "POST", url, files={"f": (None, "x")})
    call("bad ext", "POST", url, files=csv("m.txt", "a"))
    call("empty", "POST", url, files=csv("m.csv", ""))
    call("no header", "POST", url, files=csv("m.csv", "a,b\n1,2\n"))
    call("no rows", "POST", url, files=csv("m.csv", HEAD))
    call("missing columns", "POST", url, files=csv("m.csv", "name,genericName,category,manufacturer,"
                                                            "batchNo,mrp,purchasePrice,expiry,qty,x,y,z\n1\n"))

    supplier = core.add(engine, "pharmacy_suppliers", tenantId=t, code="S1", name="Acme Pharma")
    file = csv("m.csv", HEAD +
               f"Para {tag} 500,Paracetamol,Tablet,Cipla,B1,35,18,2027-12-31,10,10,3004,12,2026-01-01,true,BC{tag},{supplier}\n"
               f"Cough {tag},Dex,Syrup,Sun,B2,100,60,31/12/2028,5,1,3004,5,,,,\n"
               f"X,Y,Z,M,B3,1,1,2027-01-01,1,1,,,,,,\n"
               f"Frac {tag},F,Tablet,Cipla,B4,30,15,12/2027,10.4,10,,,,,,\n"
               f"Frac2 {tag},F,Tablet,Cipla,B5,30,15,12/2027,10.12,10,,,,,,\n"
               f"Nan {tag},F,Tablet,Cipla,B6,abc,15,12/2027,1,1,,,,,,\n"
               f"BadDate {tag},F,Tablet,Cipla,B7,30,15,45/13/2027,1,1,,,,,,\n"
               f"NoDate {tag},F,Tablet,Cipla,B8,30,15,,1,1,,,,,,\n"
               f"Hsn {tag},F,Tablet,Cipla,B9,30,15,2027-01-01,1,1,12,,,,,\n"
               f"BadSup {tag},F,Tablet,Cipla,B10,30,15,2027-01-01,1,1,,,,,,not-a-uuid\n"
               f"NoBatch {tag},F,Tablet,Cipla,,30,15,2027-01-01,1,1,,,,,,\n"
               f"Dup {tag},F,Tablet,Cipla,B11,30,15,2027-01-01,0,1,,,,yes,BC{tag},\n"
               f"Serial {tag},F,Tablet,Cipla,B12,30,15,46000,2,1,,,,,,\n"
               f"MY {tag},F,Tablet,Cipla,B13,30,15,6/27,2,1,,,,,,\n"
               f"Mfg {tag},F,Tablet,Cipla,B14,30,15,2027-01-01,2,1,,,2028-01-01,,,\n"
               ",,,,,,,,,,,,,,,\n")
    call("import", "POST", url, files=file)
    call("import again", "POST", url, files=file)
    call("update stock", "POST", url, files=csv(
        "u.csv", HEAD + f"Para {tag} 500,Paracetamol,Tablet,Cipla,B1,40,20,2028-12-31,3,10,3004,12,,,,\n"
                        f"Para {tag} 500,Paracetamol,Tablet,Cipla,B1N,40,20,2028-12-31,1,10,3004,12,,,,\n"))
    call("foreign", "POST", url, clinic=other, files=csv(
        "u.csv", HEAD + f"Para {tag} 500,Paracetamol,Tablet,Cipla,B1,40,20,2028-12-31,3,10,,,,,,\n"))
    call("xlsx", "POST", url, files=xlsx([
        ["Item Name", "Generic", "Type", "Company", "Batch", "MRP", "Rate", "Expiry", "Qty"],
        [f"Xl {tag}", "G", "Tablet", "Cipla", "X1", 10, 5, "12/2029", 4],
        [f"Xl {tag}", "G", "Tablet", "Cipla", "X1", 10, 5, "12/2029", 6]]))
    call("xlsx title block", "POST", url, files=xlsx([
        ["Closing stock"], [],
        ["name", "genericName", "category", "manufacturer", "batchNo", "mrp", "purchasePrice",
         "expiryDate", "stockQty"],
        [f"Tb {tag}", "G", "Tablet", "Cipla", "T1", 10, 5, "2029-01-31", 4]]))
    call("warehouse field", "POST", url, data={"warehouseId": core.new_id()}, files=csv(
        "w.csv", HEAD + f"Wh {tag},F,Tablet,Cipla,W1,30,15,2027-01-01,1,1,,,,,,\n"))

    # stock register
    file = csv("r.csv", REGISTER +
               f"Dolo {tag} 650,3004,0.12,1*15,STRI,13.13,30.5,20,28,Micro Labs,D1,01-Jan-26,01-Oct-27,Acme Pharma,I-1,01/05/2026\n"
               f"Dolo {tag} 650,3004,0.12,1*15,STRI,2,30.5,20,28,Micro Labs,D2,  -   -,01-Nov-27,Unknown Co,I-2,\n"
               f"Cream {tag},3304,18,30GM,TUBE,4,100,60,90,Himalaya,C1,,10/2028,,,\n"
               f"Service {tag},9983,18,1,PCS,1,100,60,90,Co,S1,,10/2028,,,\n"
               f"Neg {tag},3004,5,1,PCS,-4,100,60,90,Co,N1,,10/2028,,,\n"
               f"NoBatch {tag},3004,5,1,PCS,4,100,60,90,Co,,,10/2028,,,\n"
               f",,,,,,,,,,,,,,,\n"
               f",3004,5,1,PCS,4,100,60,90,Co,Q1,,10/2028,,,\n"
               f"BadStock {tag},3004,5,1*10,STRI,1.12,100,60,90,Co,Z1,,10/2028,,,\n"
               f"BadExp {tag},3004,5,1,PCS,1,100,60,90,Co,Z2,,soon,,,\n"
               f"NoMrp {tag},3004,5,1,PCS,1,,60,90,Co,Z3,,10/2028,,,\n"
               f"NoCo {tag},3004,5,1,PCS,1,10,6,9,,Z4,,10/2028,,,\n"
               f"Caps {tag} CAP,3004,5,10CAP,CAP,3,10,6,9,Co,Z5,,10/2028,,,\n"
               f"BadMfg {tag},3004,5,1,PCS,1,10,6,9,Co,Z6,zz,10/2028,,,\n"
               f"Total,,,,,,,,,,,,,,,\n")
    call("register", "POST", url, files=file)
    call("register again", "POST", url, files=file)
    call("register xlsx", "POST", url, files=xlsx([
        ["Stock report"], REGISTER.strip().split(","),
        [f"Xr {tag}", "3004", 0.05, "1*10", "TAB", 3.1, 20, 10, 18, "Co", "R1", None, "10/2029",
         None, None, None]]))

    call.rows(engine, "medicine rows", 'SELECT name, code, strength, "packSize", "batchNo", "expiryDate",'
              ' "stockQty", mrp, "purchasePrice", "sellingPrice", "gstPercent", "hsnCode", status::text,'
              ' "isActive", barcode, "unitsPerPurchaseUnit", "salesUnitLabel", "purchaseUnitLabel",'
              ' "itemCategory", category, "supplierId", "dosageForm", "looseSaleAllowed"'
              ' FROM pharmacy_medicines WHERE "tenantId" = :t ORDER BY name')
    call.rows(engine, "batch rows", 'SELECT m.name, b."batchNo", b."expiryDate", b."mfgDate", b.mrp,'
              ' b."purchasePrice", b."sellingPrice", b."stockQty", b."supplierId"'
              ' FROM pharmacy_medicine_batches b JOIN pharmacy_medicines m ON m.id = b."medicineId"'
              ' WHERE b."tenantId" = :t ORDER BY m.name, b."batchNo"')
    call.rows(engine, "ledger rows", 'SELECT "batchNo", type::text, quantity, "previousStock", "newStock",'
              ' "unitPrice", "referenceType", reason, notes FROM pharmacy_stock_transactions'
              ' WHERE "tenantId" = :t ORDER BY notes, "batchNo", type::text, quantity')
    call.rows(engine, "master rows", 'SELECT kind::text, name FROM pharmacy_master_records'
              ' WHERE "tenantId" = :t ORDER BY kind::text, name')
    call.journal(engine)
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
    for step in ("import", "update stock", "xlsx", "register"):
        assert ours[step][0] == 201, (step, ours[step])
    assert ours["import"][1]["data"]["createdCount"] >= 5
    assert ours["update stock"][1]["data"]["updatedCount"] >= 1
    assert ours["register"][1]["data"]["createdCount"] >= 3


def test_matches_nestjs(app, ours):
    core.compare(run, app, ours)
