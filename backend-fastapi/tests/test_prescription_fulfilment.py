"""The clinical views of pharmacy dispensing, against NestJS. Nothing here calls out."""

import os
import uuid

import httpx
from fastapi.testclient import TestClient
from sqlalchemy import text

from tests import scenario
from tests.grants import DeepRecorder
from tests.harness import differences, director_clinic
from tests.tenant_grants import grant
from tests.test_tax_rates import app, pytestmark  # noqa: F401  (shared fixture and skip)

PLAN = ("opd.consultation.emr", "opd.consultation.view", "pharmacy.dispensing.issue")


def _clinic(engine):
    clinic = director_clinic(engine, "opd.consultation", ("emr", "view"), PLAN)
    grant(engine, {"users": clinic["users"]}, {"pharmacy.dispensing": ("issue",)}, "reader")
    return clinic


def _seed(engine, clinic) -> dict:
    t, branch = clinic["tenant"], clinic["branch"]
    tag = uuid.uuid4().hex[:6]
    names = {t: "<t>", tag: "<tag>"}
    ids = {}
    with engine.begin() as c:
        def one(sql, **p):
            if ":t" in sql:
                p["t"] = t
            return scenario._one(c, sql, **p)

        def run(sql, **p):
            c.execute(text(sql), {"t": t, **p})

        user = one('INSERT INTO users (email, password, "userType", "tenantId") VALUES'
                   " (:e, 'unused', 'TENANT', :t)", e=f"doc-{tag}@example.test")
        dept = one('INSERT INTO departments (name, "tenantId") VALUES (\'Skin\', :t)')
        for key, name in (("patient", "Asha"), ("stranger", "Nobody")):
            ids[key] = one('INSERT INTO patients ("fullName", "patientNumber") VALUES (:n, :no)',
                           n=name, no=f"{tag}{key[0]}")
            names[ids[key]] = f"<{key}>"
        run('INSERT INTO patient_tenant_links ("patientId", "tenantId") VALUES (:p, :t)',
            p=ids["patient"])

        def appointment(key, clock):
            ids[key] = one('INSERT INTO appointments ("tenantId", "patientId", "doctorId",'
                           ' "departmentId", "branchId", "appointmentDate", "startTime", "endTime",'
                           ' "prescriptionStatus") VALUES (:t, :p, :d, :dp, :b, \'2026-07-01\', :s,'
                           " '23:00', 'prescribed')", p=ids["patient"], d=user, dp=dept, b=branch,
                           s=clock)
            names[ids[key]] = f"<{key}>"

        def prescription(key, visit):
            ids[key] = one('INSERT INTO appointment_prescriptions ("tenantId", "appointmentId",'
                           ' "patientId", "doctorId") VALUES (:t, :a, :p, :d)', a=ids[visit],
                           p=ids["patient"], d=user)
            names[ids[key]] = f"<{key}>"

        for key, clock in (("full", "09:00"), ("bare", "10:00"), ("none", "11:00")):
            appointment(key, clock)
        prescription("rx", "full")
        prescription("rxBare", "bare")

        def medicine(key, name, generic, strength, unit, purchase, per, pack, active=True):
            ids[key] = one('INSERT INTO pharmacy_medicines ("tenantId", code, name, "genericName",'
                           ' strength, "salesUnitLabel", "purchaseUnitLabel",'
                           ' "unitsPerPurchaseUnit", "packSize", category, manufacturer, mrp,'
                           ' "purchasePrice", "sellingPrice", "isActive") VALUES (:t, :c, :n, :g,'
                           " :s, :u, :pu, :per, :ps, 'x', 'x', 1, 1, 1, :a)", c=f"{key}-{tag}",
                           n=name, g=generic, s=strength, u=unit, pu=purchase, per=per, ps=pack,
                           a=active)
            names[ids[key]] = f"<{key}>"

        medicine("amox", "Amoxil", "Amoxicillin", "500mg", "Tablet", "Strip", 10, "10x10")
        medicine("cream", "Fucidin", "Fusidic acid", "2%", "Tube", "", 1, "20GM")
        medicine("syrup", "Zyrtec", "Cetirizine", "5mg", "Bottle", "Box", 1, "100ML")
        medicine("subst", "Mox Forte", "Amoxicillin trihydrate", "500mg", "Tablet", "Strip", 15, "15")
        medicine("gone", "Oldcin", "Oldcin", "1mg", "Tablet", "", 1, "", active=False)

        lines = (
            (0, "Amoxil", "1 tab", "1-0-1", "7 Days", None, None, "amox", 2, "2099-01-01", None),
            (1, "Fusidic acid", "apply", "BD", "2 weeks", None, "1 tube", None, None, None, "x2"),
            (2, "Zyrtec 5mg", "5 ml", "0-0-1", "10 days", "Syrup", None, None, None, None, "nil"),
            (3, "Oldcin", "1 tab", "SOS", "5 days", None, None, "gone", None, None, None),
            (4, "Unknown balm", None, None, None, None, "3", None, None, None, None),
            (5, "cetirizine", "1 tab", "as needed", "5 days", None, None, None, 0, None, None),
        )
        for order, medication, dosage, frequency, duration, kind, quantity, med, count, until, refills in lines:
            names[one('INSERT INTO appointment_prescription_items ("prescriptionId", "sortOrder",'
                      ' medication, dosage, frequency, duration, type, quantity, "medicineId",'
                      ' "refillCount", "refillValidUntil", refills, instructions) VALUES (:p, :o,'
                      " :m, :do, :f, :du, :ty, :q, :med, :c, :u, :r, 'after food')",
                      p=ids["rx"], o=order, m=medication, do=dosage, f=frequency, du=duration,
                      ty=kind, q=quantity, med=ids.get(med), c=count, u=until, r=refills)] = f"<line{order}>"
    return {"names": names, "ids": ids, "user": user, "tag": tag}


def _sell(engine, clinic, data):
    """A first hand-over: tablets partly by substitution, the tube in full, some returned."""
    t, ids, tag, user = clinic["tenant"], data["ids"], data["tag"], data["user"]
    with engine.begin() as c:
        def one(sql, **p):
            return scenario._one(c, sql, t=t, **p) if ":t" in sql else scenario._one(c, sql, **p)

        for i, (med, qty) in enumerate((("amox", 4), ("amox", 2), ("subst", 5), ("cream", 1))):
            one('INSERT INTO pharmacy_stock_transactions ("tenantId", "medicineId", type, quantity,'
                ' "previousStock", "newStock", "createdBy", code, "referenceType", "referenceId")'
                " VALUES (:t, :m, 'Dispensed', :q, 50, 40, :u, :c, 'Prescription', :r)",
                m=ids[med], q=qty, u=user, c=f"TX{i}-{tag}", r=ids["full"])

        def sale(code, when, invoice_date, consultation, kind="Sale"):
            made = one('INSERT INTO pharmacy_pos_sales ("tenantId", code, kind, "customerType",'
                       ' "patientId", "customerName", "paymentMethod", "createdBy", "createdAt",'
                       ' "invoiceDate", "invoiceNumber", "consultationId", "prescriptionId",'
                       ' "doctorName") VALUES (:t, :c, :k, \'patient\', :p, \'Asha\', \'Cash\', :u,'
                       " :w, :i, :n, :con, :rx, 'Dr A')", c=code, k=kind, p=ids["patient"], u=user,
                       w=when, i=invoice_date, n=f"{code}-{tag}" if invoice_date else None,
                       con=consultation, rx=ids["rx"] if consultation else None)
            data["names"][made] = f"<{code}>"
            return made

        def item(sale_id, med, name, qty, original=None, original_name=None):
            made = one('INSERT INTO pharmacy_pos_sale_items ("saleId", "medicineId", qty,'
                       ' "unitPrice", "medicineCode", "medicineName", strength,'
                       ' "substitutedForMedicineId", "substitutedForName") VALUES (:s, :m, :q, 9,'
                       " 'c', :n, '500mg', :o, :on)", s=sale_id, m=ids[med], q=qty, n=name,
                       o=ids.get(original), on=original_name)
            data["names"][made] = f"<{name}{qty}>"
            return made

        first = sale("S-1", "2026-07-02 10:00", "2026-07-02", ids["full"])
        swapped = item(first, "subst", "Mox Forte", 5, "amox", "Amoxil")
        item(first, "amox", "Amoxil", 6)
        second = sale("S-2", "2026-07-03 22:00", None, ids["full"])
        item(second, "cream", "Fucidin", 1)
        walk_in = sale("S-3", "2026-07-01 10:00", "2026-07-01", None)
        item(walk_in, "syrup", "Zyrtec", 2)
        item(sale("S-4", "2026-07-04 10:00", "2026-07-04", None, "Adjustment"), "syrup", "Adjusted", 9)
        note = one('INSERT INTO pharmacy_credit_notes ("tenantId", "createdByUserId", "noteDate",'
                   ' "saleId", "noteNumber", "financialYear", "customerName") VALUES (:t, :u,'
                   " '2026-07-05', :s, :n, '26-27', 'Asha')", u=user, s=first, n=f"CN-{tag}")
        run = ('INSERT INTO pharmacy_credit_note_items ("tenantId", "creditNoteId", "medicineId",'
               ' qty, "medicineName", "saleItemId") VALUES (:t, :n, :m, :q, \'r\', :i)')
        c.execute(text(run), {"t": t, "n": note, "m": ids["subst"], "q": 2, "i": swapped})


def run(client, engine):
    clinic, other = _clinic(engine), _clinic(engine)
    unplanned = director_clinic(engine, "opd.consultation", ("emr",), ())
    data = _seed(engine, clinic)
    foreign = _seed(engine, other)
    ids = data["ids"]
    call = DeepRecorder(client, "/api/v1", clinic, names=data["names"])

    def fulfilment(step, key="full", **kwargs):
        target = ids.get(key, key)
        call(step, "GET", f"/appointments/{target}/prescription/fulfilment", **kwargs)

    def dispensed(step, query="", target=None, **kwargs):
        call(step, "GET", f"/patients/{target or ids['patient']}/dispensed-medications{query}",
             **kwargs)

    def stored(step):
        with engine.connect() as c:
            rows = c.execute(text(
                'SELECT i."sortOrder", e.qty, e.source, e.basis, length(e."inputHash"),'
                ' e."updatedAt" > e."createdAt" FROM pharmacy_rx_qty_estimates e JOIN'
                ' appointment_prescription_items i ON i.id = e."prescriptionItemId"'
                ' WHERE e."tenantId" = :t ORDER BY 1'), {"t": clinic["tenant"]})
            call.log.append((step, 0, [list(r) for r in rows]))

    fulfilment("nothing dispensed")
    stored("stored first")
    fulfilment("read again")
    dispensed("nothing sold")
    _sell(engine, clinic, data)
    fulfilment("part dispensed")
    stored("stored after dispensing")
    # A reworded line keeps its reading once something was handed over.
    with engine.begin() as c:
        c.execute(text('UPDATE appointment_prescription_items SET duration = \'3 days\' WHERE'
                       ' "prescriptionId" = :p AND "sortOrder" IN (0, 2)'), {"p": ids["rx"]})
        c.execute(text('INSERT INTO prescription_reorder_requests ("tenantId", "patientId",'
                       ' "prescriptionId", status, "requestedAt") VALUES (:t, :p, :rx, \'Pending\','
                       " '2026-07-06 12:00')"),
                  {"t": clinic["tenant"], "p": ids["patient"], "rx": ids["rx"]})
    fulfilment("reworded and reorder")
    stored("stored after rewording")
    fulfilment("no lines", "bare")
    fulfilment("no lines upper", ids["bare"].upper())
    fulfilment("no prescription", "none")
    fulfilment("unknown visit", str(uuid.uuid4()))
    fulfilment("foreign visit", foreign["ids"]["full"])
    fulfilment("bad id", "abc")
    dispensed("sold")
    dispensed("limit two", "?limit=2")
    for i, query in enumerate(("?limit=0", "?limit=-3", "?limit=x", "?limit=1&limit=2", "?limit=",
                               "?limit=0.5", "?limit=900", "?other=1")):
        dispensed(f"limit odd {i}", query)
    dispensed("bad patient id", target="abc")
    dispensed("unlinked patient", target=ids["stranger"])
    dispensed("foreign patient", target=foreign["ids"]["patient"])
    fulfilment("pharmacy counter", who=scenario.headers(clinic, "reader"))
    for label, who in (("nobody", "nobody"), ("unplanned", scenario.headers(unplanned, "director")),
                       ("subdomain", scenario.headers(clinic, "director", subdomain=other["slug"])),
                       ("no token", {})):
        fulfilment(f"{label} fulfilment", who=who)
        dispensed(f"{label} dispensed", who=who)
    with engine.connect() as c:
        status = c.execute(text('SELECT "prescriptionStatus" FROM appointments WHERE id = :i'),
                           {"i": ids["full"]}).scalar_one()
    call.log.append(("status untouched", 0, [str(status)]))
    return call.log


def _results(client, engine):
    return {step: (status, body) for step, status, body in run(client, engine)}


def test_prescription_fulfilment(app):
    results = _results(TestClient(app, raise_server_exceptions=False), app.state.engine)
    for step in ("nothing dispensed", "part dispensed", "reworded and reorder", "no lines",
                 "sold", "limit two", "pharmacy counter"):
        assert results[step][0] == 200, (step, results[step])
    lines = results["part dispensed"][1]["data"]["lines"]
    assert [line["dispensedQty"] for line in lines][:2] == [9, 1], lines
    if os.environ.get("NEST_URL"):
        with httpx.Client(base_url=os.environ["NEST_URL"], timeout=60) as nest:
            found = differences(run(nest, app.state.engine), results)
        assert not found, found
