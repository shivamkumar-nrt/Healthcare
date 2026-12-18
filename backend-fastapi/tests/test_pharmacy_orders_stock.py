"""Transfers, the stock ledger, balances, adjustments and exports, against both servers."""

import base64
import re
from datetime import date, timedelta

import pytest

from tests import pharmacy_core as core

TODAY = date.today()
MULTI = "tenant:pharmacy:multi-location"


def export(data):
    """The CSV without its date in the name."""
    if not isinstance(data, dict) or "base64" not in data:
        return data
    return [re.sub(r"\d{4}-\d\d-\d\d\.csv", "<day>.csv", data["fileName"]),
            base64.b64decode(data["base64"]).decode()]


STATE = (
    ("db transfers", 'SELECT code, status, quantity, "receivedQty", "discrepancyNote", reason, notes,'
                  ' "cancelReason", "sourceWarehouseId" IS NOT NULL, "sourcePharmacyId" IS NOT NULL,'
                  ' "receivedAt" IS NOT NULL, "receivedBy" IS NOT NULL FROM'
                  ' pharmacy_stock_transfers WHERE "tenantId" = :t ORDER BY code'),
    ("db balances", 'SELECT x."batchNo", b."locationType", b."stockQty", p.name, w.name FROM'
                 ' pharmacy_stock_balances b JOIN pharmacy_medicine_batches x ON x.id = b."batchId"'
                 ' LEFT JOIN pharmacy_locations p ON p.id = b."pharmacyId" LEFT JOIN'
                 ' pharmacy_warehouses w ON w.id = b."warehouseId" WHERE b."tenantId" = :t'
                 ' ORDER BY x."batchNo", b."locationType", p.name, w.name'),
    ("db batches", 'SELECT "batchNo", "stockQty", mrp, "purchasePrice", "expiryDate" FROM'
                ' pharmacy_medicine_batches WHERE "tenantId" = :t ORDER BY "batchNo"'),
    ("db medicines", 'SELECT code, "stockQty", status FROM pharmacy_medicines WHERE "tenantId" = :t'
                  ' ORDER BY code'),
    ("db ledger", 'SELECT code, type, quantity, "previousStock", "newStock", "unitPrice", amount,'
               ' "referenceType", "referenceCode", reason, notes, "batchNo", "fefoOverrideReason",'
               ' "pharmacyId" IS NOT NULL, "warehouseId" IS NOT NULL, "sourcePharmacyId"'
               ' IS NOT NULL, "destinationPharmacyId" IS NOT NULL FROM'
               ' pharmacy_stock_transactions WHERE "tenantId" = :t ORDER BY code'),
    ("db notices", 'SELECT title, message, type, "entityType", "actionLabel", "actionUrl" FROM'
                ' notifications WHERE "tenantId" = :t ORDER BY title, message'),
)


def scrub(value):
    """Who and when differ between the two runs."""
    if isinstance(value, dict):
        return {k: scrub(v) for k, v in value.items()}
    if isinstance(value, list):
        return [scrub(v) for v in value]
    if isinstance(value, str):
        value = re.sub(r"[a-z]+-[0-9a-f]{8}@example\.test", "<email>", value)
        value = re.sub(r"[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}", "<uuid>",
                       value) if "\n" in value else value
        return re.sub(r"\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z", "<time>", value)
    return value


def run(client, engine):
    clinic = core.clinic(engine, MULTI)
    other = core.clinic(engine, MULTI)
    tenant, branch = clinic["tenant"], clinic["branch"]

    def place(table, name, **values):
        return core.add(engine, table, tenantId=tenant, name=name, code=name[:8].upper(),
                        **values)

    shop_a = place("pharmacy_locations", "Shop A", branchId=branch, stockMode="independent")
    shop_b = place("pharmacy_locations", "Shop B", branchId=branch, stockMode="independent")
    shop_off = place("pharmacy_locations", "Shop Off", branchId=branch, stockMode="independent",
                     isActive=False)
    godown = place("pharmacy_warehouses", "Central", isDefault=True, branchId=branch)
    core.add(engine, "pharmacy_gst_profiles", tenantId=tenant, legalName="Legal",
             tradeName="Trade", addressLine="1 Road", drugLicense20="DL20")
    medicines = []
    for code, name, price, pack in (("M1", "Arnica", 2, 10), ("M2", "Belladonna", 40, 1),
                                    ("M3", "Calendula", 7, 1)):
        medicines.append(core.add(
            engine, "pharmacy_medicines", tenantId=tenant, code=code, name=name,
            genericName=name, category="Tablet", manufacturer="X", batchNo="",
            expiryDate="2028-01-31", unitsPerPurchaseUnit=pack, salesUnitLabel="Tablet",
            purchaseUnitLabel="Strip" if pack > 1 else "unit", purchasePrice=price,
            mrp=price * 2, sellingPrice=price * 2, gstPercent=12, reorderLevel=5,
            minStockLevel=0, maxStockLevel=0, stockQty=0))
    arnica, bella, calendula = medicines
    stock = 0

    def batch(medicine, number, days, qty, shop=None, warehouse=None):
        found = core.add(engine, "pharmacy_medicine_batches", tenantId=tenant, medicineId=medicine,
                         batchNo=number, expiryDate=str(TODAY + timedelta(days)), stockQty=qty,
                         purchasePrice=2, mrp=5, sellingPrice=4)
        core.add(engine, "pharmacy_stock_balances", tenantId=tenant, medicineId=medicine,
                 batchId=found, locationType="pharmacy" if shop else "warehouse", stockQty=qty,
                 **({"pharmacyId": shop} if shop else {"warehouseId": warehouse}))
        core.sql(engine, 'UPDATE pharmacy_medicines SET "stockQty" = "stockQty" + :q'
                         ' WHERE id = :m', q=qty, m=medicine)
        return found

    batch(arnica, "A-EARLY", 60, 30, shop=shop_a)
    batch(arnica, "A-LATE", 400, 20, shop=shop_a)
    batch(bella, "B-ONE", 200, 12, shop=shop_a)
    batch(bella, "B-GODOWN", 200, 9, warehouse=godown)
    del stock
    call = core.Calls(client, clinic, names={
        shop_a: "<a>", shop_b: "<b>", shop_off: "<off>", godown: "<godown>", arnica: "<arnica>",
        bella: "<bella>", calendula: "<calendula>"})
    nothing = core.new_id()

    # ledger and balances, empty and filtered
    call("tx list", "GET", "/stock-transactions")
    call("tx foreign", "GET", "/stock-transactions", clinic=other)
    call("tx reader", "GET", "/stock-transactions", who="reader")
    call("tx bad filter", "GET", "/stock-transactions?filter.type=Nope&limit=0")
    call("med tx bad", "GET", "/medicines/x/stock-transactions")
    call("med tx missing", "GET", f"/medicines/{nothing}/stock-transactions")
    call("med tx foreign", "GET", f"/medicines/{arnica}/stock-transactions", clinic=other)
    call("balances", "GET", "/stock-balances")
    call("balances medicine", "GET", f"/stock-balances?medicineId={arnica}&pharmacyId={shop_a}")
    call("balances bad", "GET", "/stock-balances?medicineId=x&locationType=moon&warehouseId=y")
    call("balances missing medicine", "GET", f"/stock-balances?medicineId={nothing}")
    call("balances missing pharmacy", "GET", f"/stock-balances?pharmacyId={nothing}")
    call("balances inactive pharmacy", "GET", f"/stock-balances?pharmacyId={shop_off}")
    call("balances warehouse", "GET", f"/stock-balances?warehouseId={godown}")
    call("balances reader", "GET", "/stock-balances", who="reader")
    call("balances foreign", "GET", "/stock-balances", clinic=other)

    # adjustments (location is not required while one pharmacy is run)
    adjust = f"/medicines/{arnica}/stock-adjustments"
    call("adj bad both", "POST", "/medicines/x/stock-adjustments", json={})
    call("adj bad body", "POST", adjust, json={
        "type": "Nope", "quantity": 1.5, "direction": "up", "batchId": "x", "batchNo": "y" * 121,
        "expiryDate": "no", "mrp": -1, "unitPrice": -1, "referenceType": "Z", "reason": 5})
    call("adj bad id", "POST", "/medicines/x/stock-adjustments",
         json={"type": "Stock In", "quantity": 1})
    call("adj missing", "POST", f"/medicines/{nothing}/stock-adjustments",
         json={"type": "Stock In", "quantity": 1})
    call("adj foreign", "POST", adjust, json={"type": "Stock In", "quantity": 1}, clinic=other)
    call("adj reader", "POST", adjust, json={"type": "Stock In", "quantity": 1}, who="reader")
    call("adj approval", "POST", adjust, json={"type": "Adjustment", "quantity": 1})
    call("adj zero", "POST", adjust, json={"type": "Stock In", "quantity": 0})
    call("adj direction", "POST", adjust,
         json={"type": "Stock Out", "quantity": 1, "direction": "decrease"})
    call("adj in no batch", "POST", adjust, json={"type": "Stock In", "quantity": 3})
    call("adj in no expiry", "POST", adjust,
         json={"type": "Stock In", "quantity": 3, "batchNo": "N-1"})
    call("adj in other medicine batch", "POST", f"/medicines/{calendula}/stock-adjustments",
         json={"type": "Stock In", "quantity": 3, "batchNo": "N-1"})
    call("adj in empty medicine", "POST", f"/medicines/{calendula}/stock-adjustments",
         json={"type": "Stock In", "quantity": 3})
    call("adj in new batch", "POST", adjust, json={
        "type": "Stock In", "quantity": 4, "batchNo": " N-1 ", "expiryDate": str(TODAY + timedelta(500)),
        "mfgDate": "2025-01-01", "mrp": 9, "unitPrice": 3, "supplierInvoiceNo": "I-1",
        "reason": "found", "notes": "n", "referenceType": "Audit", "referenceCode": "AU-1"})
    call("adj in two batches", "POST", adjust, json={"type": "Returned", "quantity": 1})
    call("adj out", "POST", adjust, json={"type": "Write Off", "quantity": 5, "reason": "broken"})
    call("adj out override", "POST", adjust, json={
        "type": "Dispensed", "quantity": 2, "fefoOverrideReason": "Damaged pack",
        "reason": "sealed late"})
    call("adj out too many", "POST", adjust, json={"type": "Stock Out", "quantity": 999})
    call("adj out batch", "POST", adjust, json={
        "type": "Expired Removal", "quantity": 1, "batchId": core.new_id()})
    call("adj out single", "POST", f"/medicines/{bella}/stock-adjustments",
         json={"type": "Vial Opened", "quantity": 3})

    # ledger after movements
    call("tx after", "GET", "/stock-transactions?sortBy=quantity:ASC&sortBy=code:ASC")
    call("tx type", "GET", "/stock-transactions?filter.type=$in:Write Off,Dispensed&sortBy=code:ASC")
    call("tx search", "GET", "/stock-transactions?search=broken")
    call("tx reader after", "GET", "/stock-transactions?sortBy=code:ASC&limit=3", who="reader")
    call("med tx after", "GET", f"/medicines/{arnica}/stock-transactions?sortBy=code:ASC")
    call("med tx reader", "GET", f"/medicines/{arnica}/stock-transactions?sortBy=code:ASC",
         who="reader")
    exported = call("tx export", "GET", "/stock-transactions/export?sortBy=code:ASC")
    call.log[-1] = ("tx export", call.log[-1][1], export(exported))
    exported = call("tx export reader", "GET", "/stock-transactions/export?sortBy=code:ASC",
                    who="reader")
    call.log[-1] = ("tx export reader", call.log[-1][1], export(exported))
    call("tx export foreign", "GET", "/stock-transactions/export", clinic=other)

    # medicine export (the static route must beat /medicines/:id)
    exported = call("med export", "GET", "/medicines/export?sortBy=code:ASC")
    call.log[-1] = ("med export", call.log[-1][1], export(exported))
    exported = call("med export reader", "GET", "/medicines/export?sortBy=code:ASC", who="reader")
    call.log[-1] = ("med export reader", call.log[-1][1], export(exported))
    call("med export bad", "GET", "/medicines/export?warehouseId=x")
    call("med export foreign", "GET", "/medicines/export", clinic=other)

    # transfers
    body = {"medicineId": arnica, "sourcePharmacyId": shop_a, "destinationPharmacyId": shop_b,
            "quantity": 5, "reason": "restock", "notes": " box "}
    call("transfer empty", "POST", "/pharmacies/transfers", json={})
    call("transfer bad", "POST", "/pharmacies/transfers", json={
        "medicineId": "x", "sourceWarehouseId": 1, "destinationPharmacyId": "y", "quantity": 0,
        "fefoOverrideReason": "Nope", "reason": "z" * 501, "notes": 3})
    call("transfer off", "POST", "/pharmacies/transfers", json=body)
    core.sql(engine, 'UPDATE pharmacy_pos_settings SET "enableMultiplePharmacies" = true'
                     ' WHERE "tenantId" = :t', t=tenant)
    call("transfer reader", "POST", "/pharmacies/transfers", json=body, who="reader")
    call("transfer foreign", "POST", "/pharmacies/transfers", json=body, clinic=other)
    call("transfer both", "POST", "/pharmacies/transfers",
         json={**body, "sourceWarehouseId": godown})
    call("transfer no destination", "POST", "/pharmacies/transfers",
         json={**body, "destinationPharmacyId": nothing})
    call("transfer inactive", "POST", "/pharmacies/transfers",
         json={**body, "destinationPharmacyId": shop_off})
    call("transfer no medicine", "POST", "/pharmacies/transfers",
         json={**body, "medicineId": nothing})
    call("transfer no source", "POST", "/pharmacies/transfers",
         json={k: v for k, v in body.items() if k != "sourcePharmacyId"})
    call("transfer godown off", "POST", "/pharmacies/transfers", json={
        **{k: v for k, v in body.items() if k != "sourcePharmacyId"}, "sourceWarehouseId": godown})
    call("transfer same", "POST", "/pharmacies/transfers", json={**body, "destinationPharmacyId": shop_a})
    call("transfer spans", "POST", "/pharmacies/transfers", json={**body, "quantity": 31})
    call("transfer short", "POST", "/pharmacies/transfers", json={**body, "quantity": 999})
    call("transfer bad batch", "POST", "/pharmacies/transfers",
         json={**body, "batchId": core.new_id()})
    first = call("transfer", "POST", "/pharmacies/transfers", json=body)
    second = call("transfer two", "POST", "/pharmacies/transfers", json={
        **body, "medicineId": bella, "quantity": 12, "reason": None, "notes": None})
    third = call("transfer three", "POST", "/pharmacies/transfers",
                 json={**body, "quantity": 2, "notes": None})
    call("in transit", "GET", "/transfers/in-transit")
    call("in transit filtered", "GET", f"/transfers/in-transit?destinationPharmacyId={shop_b}"
                                       f"&sourcePharmacyId={shop_a}")
    call("in transit bad", "GET", "/transfers/in-transit?destinationPharmacyId=x")
    call("in transit reader", "GET", "/transfers/in-transit", who="reader")
    call("in transit foreign", "GET", "/transfers/in-transit", clinic=other)

    # challan: compare status and headers only
    for step, path, who, owner in (
            ("challan", f"/transfers/{first['id']}/challan", "director", None),
            ("challan bad", "/transfers/x/challan", "director", None),
            ("challan missing", f"/transfers/{nothing}/challan", "director", None),
            ("challan reader", f"/transfers/{first['id']}/challan", "reader", None),
            ("challan foreign", f"/transfers/{first['id']}/challan", "director", other)):
        response = client.request("GET", core.BASE + path, headers=core.scenario.headers(
            owner or clinic, who))
        call.log.append((step, response.status_code, {
            "type": response.headers.get("content-type", "")[:15],
            "disposition": re.sub(r"challan-[A-Z]+-\d+", "challan-<code>",
                                  response.headers.get("content-disposition", "")),
            "pdf": response.content[:4].decode("latin-1") if response.status_code == 200
            else call.clean(response.json())}))

    # receive and cancel
    receive = f"/transfers/{first['id']}/receive"
    call("receive bad both", "POST", "/transfers/x/receive", json={})
    call("receive bad id", "POST", "/transfers/x/receive", json={"receivedQty": 1})
    call("receive bad body", "POST", receive, json={"receivedQty": -1, "discrepancyNote": "q" * 501})
    call("receive missing", "POST", f"/transfers/{nothing}/receive", json={"receivedQty": 1})
    call("receive foreign", "POST", receive, json={"receivedQty": 1}, clinic=other)
    call("receive reader", "POST", receive, json={"receivedQty": 1}, who="reader")
    call("receive too many", "POST", receive, json={"receivedQty": 6})
    call("receive short no note", "POST", receive, json={"receivedQty": 3})
    call("receive short", "POST", receive, json={"receivedQty": 3, "discrepancyNote": " lost "})
    call("receive again", "POST", receive, json={"receivedQty": 3, "discrepancyNote": "x"})
    call("cancel received", "POST", f"/transfers/{first['id']}/cancel", json={"reason": "no"})
    cancel = f"/transfers/{second['id']}/cancel"
    call("cancel bad both", "POST", "/transfers/x/cancel", json={})
    call("cancel bad body", "POST", cancel, json={"reason": 5})
    call("cancel no reason", "POST", cancel, json={})
    call("cancel blank", "POST", cancel, json={"reason": "   "})
    call("cancel missing", "POST", f"/transfers/{nothing}/cancel", json={"reason": "r"})
    call("cancel foreign", "POST", cancel, json={"reason": "r"}, clinic=other)
    call("cancel reader", "POST", cancel, json={"reason": "r"}, who="reader")
    call("cancel", "POST", cancel, json={"reason": " wrong shop "})
    call("cancel again", "POST", cancel, json={"reason": "again"})
    call("receive full", "POST", f"/transfers/{third['id']}/receive", json={"receivedQty": 2})
    call("receive zero", "POST", f"/transfers/{third['id']}/receive", json={"receivedQty": 0})

    # multi-location adjustments need a place
    call("adj place none", "POST", adjust, json={"type": "Stock In", "quantity": 1,
                                                 "batchNo": "N-1"})
    call("adj place both", "POST", adjust, json={
        "type": "Stock In", "quantity": 1, "warehouseId": godown, "pharmacyId": shop_a})
    call("adj place godown off", "POST", adjust,
         json={"type": "Stock In", "quantity": 1, "warehouseId": godown, "batchNo": "N-1"})
    call("adj place inactive", "POST", adjust,
         json={"type": "Stock In", "quantity": 1, "pharmacyId": shop_off, "batchNo": "N-1"})
    call("adj place pharmacy", "POST", adjust, json={
        "type": "Write Off", "quantity": 1, "pharmacyId": shop_b, "batchId": core.new_id()})
    call("adj place in", "POST", adjust, json={
        "type": "Stock In", "quantity": 2, "pharmacyId": shop_b, "batchNo": "N-1",
        "expiryDate": str(TODAY + timedelta(500))})
    core.sql(engine, 'UPDATE pharmacy_pos_settings SET "warehouseManagementEnabled" = true,'
                     ' "warehouseMode" = \'godown\' WHERE "tenantId" = :t', t=tenant)
    call("transfer godown mode", "POST", "/pharmacies/transfers", json=body)
    call("transfer from godown", "POST", "/pharmacies/transfers", json={
        "medicineId": bella, "sourceWarehouseId": godown, "destinationPharmacyId": shop_b,
        "quantity": 4})
    call("adj godown", "POST", f"/medicines/{bella}/stock-adjustments",
         json={"type": "Write Off", "quantity": 1, "warehouseId": godown})
    core.sql(engine, 'UPDATE pharmacy_pos_settings SET "warehouseMode" = \'hub\''
                     ' WHERE "tenantId" = :t', t=tenant)
    call("transfer hub", "POST", "/pharmacies/transfers", json=body)
    call("transfer hub godown", "POST", "/pharmacies/transfers", json={
        "medicineId": bella, "sourceWarehouseId": godown, "destinationPharmacyId": shop_b,
        "quantity": 4})

    call("balances after", "GET", "/stock-balances")
    call("balances after reader", "GET", "/stock-balances", who="reader")
    call("in transit after", "GET", "/transfers/in-transit")
    call("tx final", "GET", "/stock-transactions?sortBy=code:ASC&limit=100")
    call("tx final reader", "GET", "/stock-transactions?sortBy=code:ASC&limit=100", who="reader")
    for step, statement in STATE:
        call.rows(engine, step, statement)
    call.journal(engine)
    return [(step, status, scrub(body)) for step, status, body in call.log]


@pytest.fixture(scope="module")
def app():
    return core.app_fixture()


@pytest.fixture(scope="module")
def ours(app):
    return core.results_of(run, app)


def test_statuses(ours):
    for step in ("tx list", "med tx after", "balances", "adj in new batch", "adj out",
                 "tx export", "med export", "transfer", "in transit", "challan", "receive short",
                 "cancel", "receive full"):
        assert ours[step][0] in (200, 201), (step, ours[step])


def test_same_as_nest(app, ours):
    core.compare(run, app, ours)
