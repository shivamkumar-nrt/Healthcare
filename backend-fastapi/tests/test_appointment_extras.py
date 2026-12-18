"""Doctor notes, service lines, courses, follow-ups and referrals, alone and against NestJS."""

import os
import uuid

import httpx
import pytest
from fastapi.testclient import TestClient

from tests.harness import differences
from tests.test_appointment_reads import insert
from tests.test_appointment_writes import MONDAY, Run
from tests.test_tax_rates import app, pytestmark  # noqa: F401  (shared fixture and skip)


def run(client, engine) -> list:
    r = Run(client, engine)
    ids, call = r.ids, r.call
    t = ids["tenant"]
    with engine.begin() as c:
        for key, active in (("peel", True), ("retired", False)):
            ids[key] = insert(
                c, "procedure_catalog", tenantId=t, departmentId=ids["dept"],
                code=uuid.uuid4().hex[:6], name=key.title(), category="Skin",
                estimatedDurationMinutes=30, baseCost=1200, isActive=active,
                taxTreatment="taxable", gstPercent=12, priceIncludesGst=True)
            r.names[ids[key]] = f"<{key}>"

    def book(step, start, patient="patient", day=MONDAY, **extra):
        data = call(step, "POST", "", json={
            "patientId": ids[patient], "doctorId": ids["asha"], "departmentId": ids["dept"],
            "branchId": ids["branch"], "appointmentDate": day, "startTime": start, **extra})
        return data["id"]

    first = book("first", "09:00", reason="Acne")
    second = book("second", "09:15", "second_patient")
    dropped = book("dropped", "09:30")
    call("drop", "PATCH", f"/{dropped}/status",
         json={"status": "cancelled", "cancellationReason": "x"})
    one = f"/{first}"
    director = r.clinic["users"]["director"]

    call("note refused", "PUT", one + "/doctor-note", "nobody", json={"items": []})
    call("note bad", "PUT", one + "/doctor-note",
         json={"items": [1, "x" * 1001], "sharedWithUserIds": ["a"], "zz": 1})
    call("note missing items", "PUT", one + "/doctor-note", json={})
    call("note empty", "PUT", one + "/doctor-note", json={"items": ["  "]})
    note = {"items": [" point ", "", "two"],
            "sharedWithUserIds": [ids["ben"], ids["ben"], director, str(uuid.uuid4())]}
    call("note new", "PUT", one + "/doctor-note", json=note)
    call("note same", "PUT", one + "/doctor-note", json=note)
    call("note changed", "PUT", one + "/doctor-note", json={"items": ["three"]})
    call("note removed", "PUT", one + "/doctor-note", json={"items": []})
    call("note kept", "PUT", one + "/doctor-note", json={"items": ["kept"]})
    call("note dropped visit", "PUT", f"/{dropped}/doctor-note", json={"items": ["a"]})

    call("service empty", "POST", one + "/services", json={})
    call("service bad", "POST", one + "/services",
         json={"name": "", "quantity": 0, "unitPrice": 1.234, "zz": 1})
    call("service bad catalog", "POST", one + "/services",
         json={"procedureCatalogId": "x", "name": 5, "quantity": 100})
    call("service unknown", "POST", one + "/services",
         json={"procedureCatalogId": str(uuid.uuid4())})
    call("service retired", "POST", one + "/services",
         json={"procedureCatalogId": ids["retired"]})
    call("service blank", "POST", one + "/services", json={"name": "  ", "unitPrice": 5})
    call("service closed", "POST", f"/{dropped}/services", json={"name": "A", "unitPrice": 5})
    lines = call("service custom", "POST", one + "/services",
                 json={"name": " Dressing ", "quantity": 3, "unitPrice": 33.33})
    call("service peel", "POST", one + "/services",
         json={"procedureCatalogId": ids["peel"], "name": "ignored", "quantity": 2})
    lines = call("service free", "POST", one + "/services", json={"name": "Free", "unitPrice": 0})
    for line in lines:
        r.names.setdefault(line["id"], f"<{line['name']}>")
    r.rows("bill after adds",
           'SELECT i.status::text, i.subtotal, i.tax, i.total, i."amountDue", l.description,'
           ' l.qty, l.rate, l.amount, l."taxableAmount", l."cgstAmount", l."sgstAmount"'
           ' FROM patient_invoices i JOIN patient_invoice_items l ON l."invoiceId" = i.id'
           ' WHERE i."tenantId" = :t ORDER BY i."createdAt", l."sortOrder", l.description')
    by_name = {line["name"]: line["id"] for line in lines}
    r.sql('UPDATE patient_invoices SET discount = 100 WHERE "appointmentId" = :id', id=first)
    call("service remove bad", "DELETE", one + "/services/x")
    call("service remove unknown", "DELETE", f"{one}/services/{uuid.uuid4()}")
    call("service remove", "DELETE", f"{one}/services/{by_name['Dressing']}")

    call("series bad", "POST", one + "/series",
         json={"frequency": "yearly", "interval": 13, "occurrences": 1})
    call("series empty", "POST", one + "/series", json={})
    call("series dropped", "POST", f"/{dropped}/series",
         json={"frequency": "daily", "occurrences": 2})
    # 2027-03-08 is leave and 2027-03-15 a holiday, so two weeks are skipped.
    call("series", "POST", one + "/series", json={"frequency": "weekly", "occurrences": 4})
    call("series again", "POST", one + "/series", json={"frequency": "daily", "occurrences": 2})
    call("series monthly", "POST", f"/{second}/series",
         json={"frequency": "monthly", "interval": 2, "occurrences": 3})

    for key, visit in (("rx", first), ("rx2", second)):
        with engine.begin() as c:
            insert(c, "appointment_prescriptions", tenantId=t, appointmentId=visit,
                   patientId=ids["patient" if key == "rx" else "second_patient"],
                   doctorId=ids["asha"], followUpDate="2027-04-05", followUpTests=["CBC", "TSH"])
    two = f"/follow-ups/{first}"
    call("follow bad", "PATCH", two,
         json={"followUpDate": "soon", "followUpTime": "9", "status": "x", "zz": 1})
    call("follow missing", "PATCH", f"/follow-ups/{uuid.uuid4()}", json={})
    call("follow none", "PATCH", f"/follow-ups/{dropped}", json={})
    call("follow status only", "PATCH", two, json={"status": "scheduled"})
    call("follow clear", "PATCH", two, json={"followUpDate": None})
    call("follow taken time", "PATCH", two,
         json={"followUpDate": "2027-04-05", "followUpTime": "13:15"})
    booked = call("follow book", "PATCH", two, json={"followUpDate": "2027-04-05"})
    call("follow move", "PATCH", two,
         json={"followUpDate": "2027-04-06", "followUpTime": "10:00"})
    call("follow first free", "PATCH", f"/follow-ups/{second}",
         json={"followUpDate": "2027-04-07"})
    call("follow sunday", "PATCH", two, json={"followUpDate": "2027-04-11", "followUpTime": ""})
    call("follow done", "PATCH", two, json={"status": "completed"})
    assert booked is not None

    referral = {
        "patientId": ids["patient"], "sourceDoctorId": ids["asha"],
        "sourceDepartmentId": ids["dept"], "sourceBranchId": ids["branch"],
        "referralType": "Internal"}
    call("refer empty", "POST", "/referrals", json={})
    call("refer bad", "POST", "/referrals", json={
        **referral, "targetDoctorEmail": "no", "targetDoctorPhone": "abc", "urgency": "x",
        "referralDate": "x", "reason": 3, "zz": 1})
    call("refer self", "POST", "/referrals", json={**referral, "targetDoctorId": ids["asha"]})
    call("refer past", "POST", "/referrals",
         json={**referral, "targetAppointmentDate": "2020-01-01"})
    call("refer wrong visit", "POST", "/referrals",
         json={**referral, "sourceAppointmentId": second})
    call("refer dropped visit", "POST", "/referrals",
         json={**referral, "sourceAppointmentId": dropped})
    made = call("refer", "POST", "/referrals", json={
        **referral, "targetDoctorId": ids["ben"], "reason": " Rash ", "urgency": "Urgent",
        "targetDoctorEmail": "", "diagnosis": "  "})
    outward = call("refer out", "POST", "/referrals", json={
        **referral, "referralType": "External-Out", "targetDoctorName": "Dr Far",
        "targetHospitalName": "City", "targetDoctorPhone": "+91 99999-00000"})
    call("refer from visit in", "POST", one + "/referrals",
         json={"referralType": "External-In"})
    call("refer from visit bad", "POST", one + "/referrals",
         json={"referralType": "Internal", "patientId": ids["patient"]})
    call("refer from visit", "POST", one + "/referrals",
         json={"referralType": "Internal", "targetDoctorId": ids["ben"]})
    path = f"/referrals/{made['id']}"
    call("edit self", "PATCH", path, json={"targetDoctorId": ids["asha"]})
    call("edit text", "PATCH", path, json={"notes": " n ", "diagnosis": "d", "reason": None})
    call("edit nothing", "PATCH", path, json={})
    call("edit reassign", "PATCH", path, json={"targetDoctorId": None,
                                               "targetDoctorName": "Dr Out"})
    call("edit back", "PATCH", path, json={"targetDoctorId": ids["ben"]})
    call("edit missing", "PATCH", f"/referrals/{uuid.uuid4()}", json={})
    call("status bad", "PATCH", path + "/status", json={"status": "x", "feedbackNotes": 4})
    call("status no reason", "PATCH", path + "/status", json={"status": "Declined"})
    call("status jump", "PATCH", path + "/status", json={"status": "Completed"})
    call("status same", "PATCH", path + "/status", json={"status": "Pending"})
    call("accept", "PATCH", path + "/status", json={"status": "Accepted"})
    call("complete", "PATCH", path + "/status",
         json={"status": "Completed", "feedbackNotes": " seen "})
    call("decline", "PATCH", f"/referrals/{outward['id']}/status",
         json={"status": "Declined", "feedbackNotes": "full"})
    call("referrals of visit", "GET", one + "/referrals")

    r.sql('UPDATE appointment_prescriptions SET "prescribedAt" = \'2027-01-02T03:04:05Z\','
          ' "prescribedByUserId" = :u WHERE "appointmentId" = :id', u=ids["asha"], id=first)
    r.sql('INSERT INTO patient_payments ("tenantId", "invoiceId", amount, method, status,'
          ' "paidAt", "transactionReference", notes) SELECT "tenantId", id, 10, \'Cash\','
          ' \'completed\', \'2027-01-02T20:00:00Z\', \'R1\', \' n \' FROM patient_invoices'
          ' WHERE "appointmentId" = :id', id=first)
    call("record refused", "GET", one + "/consultation-record", "nobody")
    call("record missing", "GET", f"/{uuid.uuid4()}/consultation-record")
    call("record", "GET", one + "/consultation-record")
    call("record dropped", "GET", f"/{dropped}/consultation-record")
    visit = r.sql('SELECT "followUpAppointmentId" AS id FROM appointment_prescriptions'
                  ' WHERE "appointmentId" = :id', id=first)[0]["id"]
    call("record of follow up", "GET", f"/{visit}/consultation-record")

    for name, query in (
            ("appointment rows",
             'SELECT status::text, "tokenNumber", "appointmentDate"::text, "startTime",'
             ' "endTime", "visitType"::text, reason, notes, "seriesIndex",'
             ' ("seriesId" IS NOT NULL) AS series, ("rescheduledFromAppointmentId" IS NOT NULL)'
             ' AS moved FROM appointments WHERE "tenantId" = :t ORDER BY "createdAt"'),
            ("series rows",
             'SELECT frequency::text, "interval", "occurrenceCount", "startDate"::text,'
             ' "endDate"::text, status::text, "createdByUserId" FROM appointment_series'
             ' WHERE "tenantId" = :t ORDER BY "createdAt"'),
            ("note rows", 'SELECT items::text, "sharedWithUserIds"::text, "authorUserId" FROM'
                          ' appointment_doctor_notes WHERE "tenantId" = :t ORDER BY items::text'),
            ("service rows",
             'SELECT source::text, name, quantity, "unitPrice", amount, "sortOrder" FROM'
             ' appointment_services WHERE "tenantId" = :t ORDER BY "createdAt"'),
            ("invoice rows",
             'SELECT status::text, subtotal, discount, tax, total, "amountDue" FROM'
             ' patient_invoices WHERE "tenantId" = :t ORDER BY "createdAt"'),
            ("follow rows",
             'SELECT "followUpDate"::text, "followUpTime", "followUpStatus"::text,'
             ' "followUpAppointmentId" IS NOT NULL AS booked FROM appointment_prescriptions'
             ' WHERE "tenantId" = :t ORDER BY "createdAt"'),
            ("referral rows",
             'SELECT "referralNumber" IS NOT NULL AS numbered, status::text, urgency::text,'
             ' "targetDoctorId", "targetDoctorName", "targetDoctorEmail", diagnosis, reason,'
             ' notes, "feedbackNotes", ("completedDate" IS NOT NULL) AS done,'
             ' "sourceAppointmentId" FROM appointment_referrals WHERE "tenantId" = :t'
             ' ORDER BY "createdAt"'),
            ("notices", 'SELECT title, message, type::text, "entityType", "userId" FROM'
                        ' notifications WHERE "tenantId" = :t'
                        ' ORDER BY "entityType", title, message, "userId"'),
            ("activity", 'SELECT action::text, "entityType", "oldData"::text AS old,'
                         ' "newData"::text AS new FROM activity_logs WHERE "tenantId" = :t'
                         ' ORDER BY "createdAt"')):
        r.rows(name, query)
    return r.log


@pytest.fixture(scope="module")
def results(app):  # noqa: F811
    log = run(TestClient(app, raise_server_exceptions=False), app.state.engine)
    return {step: (status, body) for step, status, body in log}


def test_extras_answer(results):
    assert results["note new"][0] == 200, results["note new"]
    assert results["service custom"][0] == 201, results["service custom"]
    assert results["series"][0] == 201, results["series"]
    assert results["follow book"][0] == 200, results["follow book"]
    assert results["refer"][0] == 201, results["refer"]
    assert results["complete"][0] == 200, results["complete"]
    record = results["record"][1]["data"]
    assert record["invoice"]["payments"] and record["followUpAppointment"] and record["referrals"]
    assert results["record of follow up"][1]["data"]["followUpOf"]
    assert results["record refused"][0] == 403
    assert not {k: v for k, v in results.items() if v[0] >= 500}


@pytest.mark.skipif(not os.environ.get("NEST_URL"), reason="NEST_URL not set")
def test_same_extras_as_nestjs(app, results):  # noqa: F811
    with httpx.Client(base_url=os.environ["NEST_URL"], timeout=60) as client:
        theirs = run(client, app.state.engine)
    report = differences(theirs, results)
    print("\n".join(f"STEP {k} {s} {str(b.get('message'))[:90] if isinstance(b, dict) else len(b)}"
                    for k, s, b in theirs))
    assert not report, report
