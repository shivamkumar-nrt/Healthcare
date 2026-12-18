"""The GRN register, the recall trace, entitlements and the wallet, against both servers."""

import pytest

from tests import pharmacy_core as core
from tests.test_pharmacy_core_gstr import sale
from tests.test_pharmacy_core_stores import stocked


def seed(engine, clinic, tag):
    tenant = clinic["tenant"]
    medicine, (batch, _) = stocked(engine, clinic, "Arnica", "W1")
    core.sql(engine, 'UPDATE pharmacy_medicines SET "purchaseUnitLabel" = \'Strip\','
                     ' "unitsPerPurchaseUnit" = 10 WHERE id = :i', i=medicine)
    supplier = core.add(engine, "pharmacy_suppliers", tenantId=tenant, code="S1", name="Acme")
    order = core.add(engine, "pharmacy_purchase_orders", tenantId=tenant, supplierId=supplier,
                     code="PO-77", orderDate="2025-05-01", createdBy=core.new_id())
    receiver = core.new_id()
    first = core.add(engine, "pharmacy_goods_receipts", tenantId=tenant, code="G1",
                     supplierId=supplier, receiptDate="2025-05-02", purchaseOrderId=order,
                     supplierInvoiceNo="INV-9", supplierInvoiceDate="2025-05-01", chargedQty=10,
                     freeQty=2, totalValue=118, lineCount=1, receivedBy=receiver, notes="ok")
    core.add(engine, "pharmacy_goods_receipts", tenantId=tenant, code="G2", supplierId=supplier,
             receiptDate="2025-06-02", totalValue=12.5)
    core.add(engine, "pharmacy_goods_receipt_items", tenantId=tenant, goodsReceiptId=first,
             medicineId=medicine, medicineName="Arnica", batchId=batch, batchNo="B1",
             expiryDate="2028-01-31", chargedQty=10, freeQty=2, unitPrice=11.8, amount=118,
             gstPercent=12)
    patient = core.add(engine, "patients", patientNumber=f"{tag}-1", fullName="Asha Rao")
    core.add(engine, "patient_tenant_links", patientId=patient, tenantId=tenant)
    sold = sale(engine, clinic, medicine, "P-1", (("3004", 12, 100, 6, "Arnica"),),
                patientId=patient, customerType="patient", customerMobile="90000",
                totalAmount=112)
    core.sql(engine, 'UPDATE pharmacy_pos_sale_items SET "batchId" = :b WHERE "saleId" = :s',
             b=batch, s=sold)
    store = core.add(engine, "pharmacy_department_stores", tenantId=tenant, name="Ward", code="WD",
                     branchId=clinic["branch"])
    core.add(engine, "pharmacy_consumptions", tenantId=tenant, departmentStoreId=store,
             medicineId=medicine, batchId=batch, batchNo="B1", medicineName="Arnica", qty=3,
             consumedByUserId=core.sql(engine, "SELECT id FROM users LIMIT 1"),
             consumedAt="2025-05-05 10:00:00")
    package = core.add(engine, "patient_packages", tenantId=tenant, patientId=patient,
                       packageName="Glow", sittingsPurchased=4, purchaseDate="2025-05-01",
                       expiryDate="2027-05-01")
    for amount, source, day in ((500, "TopUp", "2025-05-01"), (-120.5, "Sale", "2025-05-02")):
        core.add(engine, "patient_wallet_entries", tenantId=tenant, patientId=patient,
                 amount=amount, source=source, runningBalance=amount,
                 createdAt=f"{day} 10:00:00")
    return medicine, batch, first, patient, package


def run(client, engine):
    clinic = core.clinic(engine, "tenant:pharmacy.billing:payment")
    other = core.clinic(engine)
    call = core.Calls(client, clinic)
    tag = core.new_id()[-6:]
    medicine, batch, first, patient, package = seed(engine, clinic, tag)
    grn = "/goods-receipts"

    call("grn", "GET", grn)
    call("grn search", "GET", f"{grn}?search=%20po-77%20")
    call("grn dated", "GET", f"{grn}?dateFrom=2025-06-01&dateTo=2025-06-30&limit=1")
    call("grn limit", "GET", f"{grn}?limit=1")
    call("grn empty", "GET", grn, clinic=other)
    call("grn bad", "GET", f"{grn}?supplierId=1&dateFrom=x&limit=0&zz=1")
    call("grn reader", "GET", grn, who="reader")
    call("next", "GET", f"{grn}/next-number")
    call("next bad", "GET", f"{grn}/next-number?pharmacyId=1&receiptDate=x")
    core.add(engine, "pharmacy_pos_settings", tenantId=clinic["tenant"], grnPrefix="PUR/",
             grnStartNumber=50, grnYearlySeries=True, grnBranchSeries=True)
    call("next series", "GET", f"{grn}/next-number?receiptDate=2025-02-01")
    call("one", "GET", f"{grn}/{first}")
    call("one bad", "GET", f"{grn}/x")
    call("one missing", "GET", f"{grn}/{core.new_id()}")
    call("one foreign", "GET", f"{grn}/{first}", clinic=other)

    trace = "/recall/trace"
    call("trace", "GET", f"{trace}?batchId={batch}")
    call("trace number", "GET", f"{trace}?batchNo=B1")
    call("trace none", "GET", trace)
    call("trace missing", "GET", f"{trace}?batchNo=zz")
    call("trace foreign", "GET", f"{trace}?batchId={batch}", clinic=other)
    call("trace bad", "GET", f"{trace}?batchId=x&zz=1")
    call("trace reader", "GET", f"{trace}?batchNo=B1", who="reader")

    items = "/package-entitlements"
    body = {"patientPackageId": package, "medicineId": medicine, "includedQty": "5",
            "notes": " bundle "}
    call("ent empty", "GET", f"{items}/{patient}")
    call("ent bad", "POST", items, json={"patientPackageId": "x", "includedQty": 0, "notes": 1})
    call("ent reader", "POST", items, who="reader", json=body)
    call("ent add", "POST", items, json=body)
    call("ent again", "POST", items, json={**body, "includedQty": 7, "notes": ""})
    core.sql(engine, 'UPDATE pharmacy_package_entitlements SET "claimedQty" = 2'
                     ' WHERE "tenantId" = :t', t=clinic["tenant"])
    call("ent reduce", "POST", items, json={**body, "includedQty": 1})
    call("ent list", "GET", f"{items}/{patient}")
    call("ent foreign", "GET", f"{items}/{patient}", clinic=other)
    call("ent bad id", "GET", f"{items}/x")

    call("wallet", "GET", f"/wallet/{patient}")
    call("wallet foreign", "GET", f"/wallet/{patient}", clinic=other)
    call("wallet bad", "GET", "/wallet/x")
    call("wallet reader", "GET", f"/wallet/{patient}", who="reader")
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
    for step in ("grn", "grn search", "next", "next series", "one", "trace", "trace number",
                 "ent add", "ent list", "wallet"):
        assert ours[step][0] in (200, 201), (step, ours[step])
    assert ours["ent list"][1]["data"]


def test_matches_nestjs(app, ours):
    core.compare(run, app, ours)
