"""Wallet top-up, cold chain, revenue share, refund and write-off reports, ageing, margin,
counselling and substitutions, compared with NestJS."""

import pytest

from tests.pharmacy_core import app_fixture, compare, results_of
from tests.pharmacy_support import Recorder, clinic, insert, medicine

BASE = "/api/v1/pharmacy"


@pytest.fixture(scope="module")
def app():
    return app_fixture()


def seed(engine, c):
    t = c["tenant"]
    patient = insert(engine, "patients", fullName="Ann Ray")
    m1 = medicine(engine, t, "Aspirin", "A1", sideEffects="Nausea", storageCondition="2-8 C",
                  salesUnitLabel="Tab", unitsPerPurchaseUnit=10, purchaseUnitLabel="Strip")
    m2 = medicine(engine, t, "Brufen", "B1", stockQty=5, sellingPrice=12)
    m3 = medicine(engine, t, "Calpol", "C1", stockQty=0)
    supplier = insert(engine, "pharmacy_suppliers", tenantId=t, code="S1", name="Sup")
    b1 = insert(engine, "pharmacy_medicine_batches", tenantId=t, medicineId=m1, batchNo="B-1",
                expiryDate="2030-01-31", stockQty=40, purchasePrice=2.5,
                receivedAt="2026-01-10 10:00:00", supplierId=supplier)
    b2 = insert(engine, "pharmacy_medicine_batches", tenantId=t, medicineId=m2, batchNo="B-2",
                expiryDate="2029-01-31", stockQty=7, purchasePrice=4)
    sale = insert(engine, "pharmacy_pos_sales", tenantId=t, code="POS-1", kind="Sale",
                  branchId=c["branch"], customerType="patient", customerName="Ann", patientId=patient,
                  paymentMethod="Cash", subtotal=100, gstAmount=12, totalAmount=112,
                  taxableValue=100, createdBy=c["users"]["director"], invoiceDate="2026-03-02",
                  invoiceNumber="INV-1", pharmacistName="Phil", createdAt="2026-03-02 10:00:00")
    for med, batch, qty, value in ((m1, b1, 10, 60), (m2, b2, 2, 40), (m3, None, 1, 7)):
        insert(engine, "pharmacy_pos_sale_items", saleId=sale, medicineId=med, batchId=batch,
               medicineCode="x", medicineName=f"Item {value}", qty=qty, unitPrice=value / qty,
               subtotal=value, taxableValue=value, gstAmount=value * 0.12,
               totalAmount=value * 1.12)
    for number, total, refunded, day in (("CN-1", 56, 10, "2026-03-05"),
                                         ("CN-2", 20, 20, "2026-03-06"),
                                         ("CN-3", 30.5, 0, "2026-03-04")):
        insert(engine, "pharmacy_credit_notes", tenantId=t, noteNumber=number,
               financialYear="2025-26", noteDate=day, saleId=sale, patientId=patient,
               branchId=c["branch"], customerName="Ann", totalAmount=total,
               taxableValue=total - 1, refundedAmount=refunded,
               createdByUserId=c["users"]["director"])
    for code, batch, med, cost, status in (("WO-1", b1, m1, 25, "Approved"),
                                           ("WO-2", b2, m2, 40, "Approved"),
                                           ("WO-3", b1, m1, 9, "Pending")):
        insert(engine, "pharmacy_write_offs", tenantId=t, code=code, medicineId=med,
               batchId=batch, batchNo="B", medicineName="Aspirin", quantity=10, totalCost=cost,
               status=status, requestedByUserId=c["users"]["director"],
               approvedAt="2026-03-09 11:00:00")
    room = insert(engine, "pharmacy_storage_locations", tenantId=t, branchId=c["branch"],
                  nodeType="Room", code="FR", fullCode="FR", name="Fridge", minCelsius=2,
                  maxCelsius=8, isRefrigerated=True)
    room2 = insert(engine, "pharmacy_storage_locations", tenantId=t, branchId=c["north"],
                   nodeType="Room", code="F2", fullCode="F2", name="Fridge 2", minCelsius=2,
                   maxCelsius=8)
    bare = insert(engine, "pharmacy_storage_locations", tenantId=t, branchId=c["branch"],
                  nodeType="Room", code="DR", fullCode="DR", name="Dry")
    return dict(patient=patient, m1=m1, m2=m2, m3=m3, supplier=supplier, b1=b1, b2=b2,
                sale=sale, room=room, room2=room2, bare=bare)


def run(client, engine):
    c, other = clinic(engine), clinic(engine)
    s = seed(engine, c)
    call = Recorder(client, BASE, c, {v: f"<{k}>" for k, v in s.items()})
    missing = "00000000-0000-4000-8000-000000000000"
    stranger = scenario_headers(other)

    wallet = f"/wallet/{s['patient']}/top-up"
    call("top", "POST", wallet, json={"amount": "500.50", "reference": "R1", "note": "n"})
    call("top2", "POST", wallet, json={"amount": 20})
    call("top bad", "POST", wallet, json={"amount": 0, "note": 4, "x": 1})
    call("top empty", "POST", wallet, json={})
    call("top bad both", "POST", "/wallet/x/top-up", json={"amount": -1})
    call("top bad id", "POST", "/wallet/x/top-up", json={"amount": 1})
    call("top nobody", "POST", wallet, who="clerk", json={})

    temp = f"/storage-locations/{s['room']}/temperature"
    call("temp ok", "POST", temp, json={"celsius": "4.5", "readingAt": "2026-03-01T09:00:00Z",
                                        "notes": " fine "})
    call("temp high", "POST", temp, json={"celsius": 12})
    call("temp low", "POST", temp, json={"celsius": -1, "actionTaken": "  "})
    call("temp acted", "POST", temp, json={"celsius": 9.25, "actionTaken": "moved",
                                           "readingAt": "2026-03-02"})
    call("temp now", "POST", temp, json={"celsius": 3})
    call("temp no band", "POST", f"/storage-locations/{s['bare']}/temperature",
         json={"celsius": 3})
    call("temp missing", "POST", f"/storage-locations/{missing}/temperature",
         json={"celsius": 3})
    call("temp bad both", "POST", "/storage-locations/x/temperature",
         json={"celsius": 99, "readingAt": "no", "actionTaken": 1, "y": 2})
    call("temp bad id", "POST", "/storage-locations/x/temperature", json={"celsius": 3})
    call("logs", "GET", "/temperature-logs")
    call("logs filtered", "GET", f"/temperature-logs?storageLocationId={s['room']}"
                                 "&dateFrom=2026-03-01&dateTo=2026-03-01")
    call("logs bad", "GET", "/temperature-logs?storageLocationId=x&dateFrom=y&z=1")
    call("logs foreign", "GET", "/temperature-logs", who=stranger)
    call("gaps", "GET", "/cold-chain/gaps")

    terms = {"partnerName": " Partner ", "includeTax": False, "netOfDiscounts": True,
             "netOfReturns": True, "deductCogs": True, "slabsAreMarginal": True,
             "slabs": [{"uptoAmount": 20, "percent": 10}, {"percent": "12.5"}],
             "settlementPeriod": "Monthly", "paymentDueDays": "15",
             "effectiveFrom": "2026-03-01"}
    path = "/revenue-share/agreements"
    first = call("agree", "POST", path, json=terms)["data"]["id"]
    second = call("agree flat", "POST", path, json={
        **terms, "slabsAreMarginal": False, "deductCogs": False, "includeTax": True,
        "minimumGuarantee": 500, "effectiveFrom": "2026-01-01", "effectiveTo": "2026-02-01",
        "slabs": [{"uptoAmount": 1000, "percent": 5}], "branchId": c["branch"],
        "notes": " x "})["data"]["id"]
    call.names.update({first: "<first>", second: "<second>"})
    call("agree update", "POST", path, json={**terms, "id": first, "isActive": False,
                                              "partnerName": "Renamed"})
    call("agree again", "POST", path, json={**terms, "id": first, "isActive": True})
    call("agree unknown", "POST", path, json={**terms, "id": missing})
    call("agree open", "POST", path, json={**terms, "slabs": [{"percent": 1}, {"percent": 2}]})
    call("agree zero", "POST", path, json={**terms, "slabs": [{"uptoAmount": 0, "percent": 1}]})
    call("agree same", "POST", path, json={**terms, "slabs": [
        {"uptoAmount": 5, "percent": 1}, {"uptoAmount": 5, "percent": 2}]})
    call("agree ends", "POST", path, json={**terms, "effectiveTo": "2026-01-01"})
    call("agree bad", "POST", path, json={"slabs": [{"percent": 101, "uptoAmount": "a", "q": 1}],
                                           "settlementPeriod": "Yearly", "paymentDueDays": 400,
                                           "id": "x", "partnerName": 3})
    call("agree empty", "POST", path, json={})
    call("agree none", "POST", path, json={**terms, "slabs": []})
    call("agree list", "GET", path)
    call("agree list foreign", "GET", path, who=stranger)
    period = "dateFrom=2026-03-01&dateTo=2026-03-31"
    call("statement", "GET", f"/revenue-share/statement?agreementId={first}&{period}")
    call("statement flat", "GET", f"/revenue-share/statement?agreementId={second}&{period}")
    call("statement clerk", "GET", f"/revenue-share/statement?agreementId={first}&{period}",
         who="clerk")
    call("statement missing", "GET", f"/revenue-share/statement?agreementId={missing}&{period}")
    call("statement bad", "GET", "/revenue-share/statement?dateTo=a")

    call("refunds", "GET", "/reports/outstanding-refunds")
    call("refunds range", "GET", "/reports/outstanding-refunds?dateFrom=2026-03-05&dateTo=2026-03-05")
    call("refunds bad", "GET", "/reports/outstanding-refunds?dateFrom=a&branchId=1")
    call("refunds foreign", "GET", "/reports/outstanding-refunds", who=stranger)
    call("unclaimed", "GET", "/reports/unclaimed-write-offs")
    call("unclaimed none", "GET", "/reports/unclaimed-write-offs?dateFrom=2030-01-01")
    call("ageing", "GET", "/reports/inventory-ageing?dateTo=2026-04-01")
    call("ageing warehouse", "GET", f"/reports/inventory-ageing?warehouseId={missing}")
    call("ageing bad", "GET", "/reports/inventory-ageing?warehouseId=1&dateTo=x&q=1")
    call("margin", "GET", f"/reports/margin?{period}")
    call("margin now", "GET", "/reports/margin")
    call("margin branch", "GET", f"/reports/margin?{period}&branchId={c['north']}")
    call("margin bad", "GET", "/reports/margin?branchId=x&dateFrom=y")
    call("margin clerk foreign branch", "GET", f"/reports/margin?branchId={c['branch']}",
         who="clerk")
    call("sheet", "GET", f"/pos/sales/{s['sale']}/counselling")
    call("sheet missing", "GET", f"/pos/sales/{missing}/counselling")
    call("sheet bad", "GET", "/pos/sales/x/counselling")
    call("sheet foreign", "GET", f"/pos/sales/{s['sale']}/counselling", who=stranger)
    call("sheet clerk", "GET", f"/pos/sales/{s['sale']}/counselling", who="clerk")

    subs = "/substitutions"
    pair = {"prescribedMedicineId": s["m1"], "substituteMedicineId": s["m2"]}
    made = call("sub", "POST", subs, json={**pair, "notes": " ok "})["data"]["id"]
    call.names[made] = "<sub>"
    call("sub back", "POST", subs, json={"prescribedMedicineId": s["m3"],
                                         "substituteMedicineId": s["m1"], "isBidirectional": True})
    call("sub again", "POST", subs, json={**pair, "isBidirectional": True})
    call("sub self", "POST", subs, json={**pair, "substituteMedicineId": s["m1"]})
    call("sub unknown", "POST", subs, json={**pair, "substituteMedicineId": missing})
    call("sub bad", "POST", subs, json={"notes": 4, "isBidirectional": "maybe", "q": 1})
    call("sub list", "GET", subs)
    call("sub list one", "GET", f"{subs}?prescribedMedicineId={s['m3']}&includeInactive=true")
    call("sub list bad", "GET", f"{subs}?prescribedMedicineId=x&includeInactive=yes&a=b")
    call("options", "GET", f"{subs}/options?prescribedMedicineId={s['m1']}")
    call("options none", "GET", f"{subs}/options?prescribedMedicineId={missing}")
    call("options bad", "GET", f"{subs}/options")
    call("withdraw", "DELETE", f"{subs}/{made}")
    call("withdraw again", "DELETE", f"{subs}/{made}")
    call("withdraw missing", "DELETE", f"{subs}/{missing}")
    call("withdraw bad", "DELETE", f"{subs}/x")
    call("withdraw foreign", "DELETE", f"{subs}/{made}", who=stranger)
    call("sub list after", "GET", f"{subs}?includeInactive=false")
    call("sub foreign", "GET", subs, who=stranger)

    journal(engine, call, c)
    return call.log


def scenario_headers(found):
    return scenario.headers(found, "director")


def journal(engine, call, c):
    with engine.connect() as conn:
        rows = conn.execute(text(
            'SELECT action::text, "entityType", "oldData", "newData" FROM activity_logs WHERE'
            ' "tenantId" = :t ORDER BY "createdAt", id'), {"t": c["tenant"]}).all()
    call.note("journal", [list(r) for r in rows])


from sqlalchemy import text  # noqa: E402

from tests import scenario  # noqa: E402


@pytest.fixture(scope="module")
def ours(app):
    return results_of(run, app)


def test_reaches_the_routes(ours):
    for step in ("top", "temp ok", "logs", "gaps", "agree", "agree list", "statement", "refunds",
                 "unclaimed", "ageing", "margin", "sheet", "sub", "sub list", "options",
                 "withdraw"):
        assert ours[step][0] in (200, 201), (step, ours[step])


def test_matches_nest(app, ours):
    compare(run, app, ours)
