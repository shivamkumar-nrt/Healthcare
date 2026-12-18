"""Customers, doctor and supplier profiles, against FastAPI and the live NestJS."""

import pytest

from tests import pharmacy_core as core
from tests.test_pharmacy_core_gstr import sale
from tests.test_pharmacy_core_stores import stocked


def seed(engine, clinic, tag):
    tenant = clinic["tenant"]
    medicine, _ = stocked(engine, clinic, "Arnica", "W1")
    patients = []
    for index, name in enumerate(("Asha Rao", "Bina Das", "Chitra Iyer")):
        patient = core.add(engine, "patients", patientNumber=f"{tag}-{index}", fullName=name,
                           phone=f"+91 90000 0000{index}", normalizedPhone=f"919000{tag}{index}")
        core.add(engine, "patient_tenant_links", patientId=patient, tenantId=tenant)
        patients.append(patient)
    doctor = core.new_id()
    role = core.add(engine, "roles", name=f"Doctor {tag}", tenantId=tenant, scope="tenant")
    core.add(engine, "users", id=doctor, email=f"doc-{tag}@example.test", password="x",
             tenantId=tenant, roleId=role, userType="TENANT", isActive=True)
    core.add(engine, "user_profiles", userId=doctor, firstName="Dev", lastName="Menon",
             licenseNo=" KMC-1 ")
    for number, patient, day, total, due in (
            ("P-1", patients[0], "2025-05-01", 100, 0), ("P-2", patients[0], "2025-06-02", 60, 10),
            ("P-3", patients[1], "2025-04-03", 500, 500), ("P-4", patients[2], None, 20, 0)):
        sale(engine, clinic, medicine, number, (("3004", 12, total, 0, f"Line {number}"),),
             patientId=patient, customerType="patient", invoiceDate=day, totalAmount=total,
             dueAmount=due, doctorId=doctor)
    supplier = core.add(engine, "pharmacy_suppliers", tenantId=tenant, code="S1", name="Acme",
                        creditLimit=150, creditDays=30, paymentTerms="Net 30",
                        drugLicenseValidUpto="2027-01-31")
    bare = core.add(engine, "pharmacy_suppliers", tenantId=tenant, code="S2", name="Bare")
    for code, day, status, paid, due in (("B1", "2025-05-02", "Unpaid", 0, "2025-06-01"),
                                         ("B2", "2025-05-03", "Partial", 40, "2099-01-01"),
                                         ("B3", "2025-05-04", "Cancelled", 0, None)):
        core.add(engine, "pharmacy_supplier_bills", tenantId=tenant, code=code,
                 supplierId=supplier, supplierBillNo=f"X-{code}", billDate=day, dueDate=due,
                 totalAmount=100, paidAmount=paid, status=status, createdBy=core.new_id())
    for code, day, status, received in (("PO1", "2025-05-05", "Received", 3),
                                        ("PO2", "2025-06-05", "Ordered", 0)):
        order = core.add(engine, "pharmacy_purchase_orders", tenantId=tenant, supplierId=supplier,
                         code=code, orderDate=day, status=status, createdBy=core.new_id(),
                         totalAmount=34.5, createdAt=f"{day} 10:00:00")
        core.add(engine, "pharmacy_purchase_order_items", tenantId=tenant, purchaseOrderId=order,
                 medicineId=medicine, medicineName="Arnica", qty=3, receivedQty=received,
                 unitPrice=11.5, amount=34.5)
    core.add(engine, "pharmacy_purchase_returns", tenantId=tenant, noteNumber="DN/1",
             financialYear="2025-26", noteDate="2025-05-09", supplierId=supplier,
             totalAmount=12, createdByUserId=core.new_id())
    return doctor, supplier, bare


def run(client, engine):
    clinic, other = core.clinic(engine), core.clinic(engine)
    call = core.Calls(client, clinic)
    tag = core.new_id()[-6:]
    doctor, supplier, bare = seed(engine, clinic, tag)

    call("customers", "GET", "/customers")
    call("customers page", "GET", "/customers?limit=2&page=9&sortBy=name")
    call("customers bought", "GET", "/customers?sortBy=bought&sortOrder=ASC&hasDues=false")
    call("customers dues", "GET", "/customers?hasDues=true&sortBy=outstanding")
    call("customers search", "GET", "/customers?search=%20asha%20")
    call("customers digits", "GET", f"/customers?search=000{tag}1")
    call("customers recent", "GET", "/customers?visitedWithinDays=3650")
    call("customers none", "GET", "/customers?search=zzz")
    call("customers foreign", "GET", "/customers", clinic=other)
    call("customers bad", "GET", "/customers?page=0&limit=500&sortBy=x&sortOrder=up&hasDues=x"
                                 "&visitedWithinDays=1.5&branchId=1")
    call("customers reader", "GET", "/customers", who="reader")

    call("doctor", "GET", f"/doctors/{doctor}/profile")
    call("doctor bad", "GET", "/doctors/x/profile")
    call("doctor missing", "GET", f"/doctors/{core.new_id()}/profile")
    call("doctor foreign", "GET", f"/doctors/{doctor}/profile", clinic=other)
    call("doctor reader", "GET", f"/doctors/{doctor}/profile", who="reader")

    for name, path in (("profile", "profile"), ("exposure", "credit-exposure"),
                       ("history", "purchase-history")):
        base = f"/suppliers/{supplier}/{path}"
        call(name, "GET", base)
        call(f"{name} bare", "GET", f"/suppliers/{bare}/{path}")
        call(f"{name} bad id", "GET", f"/suppliers/x/{path}")
        call(f"{name} missing", "GET", f"/suppliers/{core.new_id()}/{path}")
        call(f"{name} foreign", "GET", base, clinic=other)
        call(f"{name} reader", "GET", base, who="reader")
    call("exposure amount", "GET", f"/suppliers/{supplier}/credit-exposure?amount=5")
    call("exposure bad", "GET", "/suppliers/x/credit-exposure?amount=-1&zz=1")
    call("exposure bad amount", "GET", f"/suppliers/{supplier}/credit-exposure?amount=-1")
    call("history dated", "GET",
         f"/suppliers/{supplier}/purchase-history?dateFrom=2025-06-01&dateTo=2025-06-30")
    call("history bad", "GET", f"/suppliers/{supplier}/purchase-history?dateFrom=soon&zz=1")
    return untagged(call.log, tag)


def untagged(value, tag):
    """The patient numbers carry a per-run tag."""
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
    for step in ("customers", "customers dues", "customers search", "doctor", "profile",
                 "exposure", "history", "history dated"):
        assert ours[step][0] == 200, (step, ours[step])
    assert len(ours["customers"][1]["data"]) == 3


def test_matches_nestjs(app, ours):
    core.compare(run, app, ours)
