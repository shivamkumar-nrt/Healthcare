"""The appointment reads, alone and against NestJS (both read one seeded clinic)."""

import json
import os
import uuid
from datetime import UTC, date, datetime, timedelta

import httpx
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import text

from tests import scenario
from tests.clinic_grants import clinic_with
from tests.harness import differences
from tests.test_appointments import doctor, patient
from tests.test_tax_rates import app, pytestmark  # noqa: F401  (shared fixture and skip)

GRANTS = tuple("tenant:" + s for s in (
    "opd.appointment:booking", "opd.consultation:emr", "opd.consultation:view",
    "finance.billing:payment", "finance.billing:invoice", "diagnostics.laboratory:orders",
    "diagnostics.laboratory:results", "procedure.workflow:read", "nav.opd.referrals:read"))
TODAY = datetime.now(UTC).date().isoformat()
FUTURE = "2027-03-01"  # a Monday


def insert(c, table, returning=True, **values):
    names = ", ".join(f'"{k}"' for k in values)
    binds = []
    for key, value in values.items():
        if isinstance(value, (dict,)) or (isinstance(value, list) and key in _JSON):
            values[key] = json.dumps(value)
            binds.append(f"CAST(:{key} AS jsonb)")
        else:
            binds.append(f":{key}")
    sql = f"INSERT INTO {table} ({names}) VALUES ({', '.join(binds)})"
    if not returning:
        c.execute(text(sql), values)
        return None
    return str(c.execute(text(sql + " RETURNING id"), values).scalar())


_JSON = ("items", "sharedWithUserIds", "exercises", "advisedProcedures", "additionalServices",
         "procedures")


def visit(c, ids, day, start="10:00", status="scheduled", **extra):
    hours, minutes = map(int, start.split(":"))
    end = f"{(hours * 60 + minutes + 15) // 60:02d}:{(minutes + 15) % 60:02d}"
    values = {"tenantId": ids["tenant"], "patientId": ids["patient"], "doctorId": ids["asha"],
              "departmentId": ids["dept"], "branchId": ids["branch"], "appointmentDate": day,
              "startTime": start, "endTime": end, "status": status, **extra}
    return insert(c, "appointments", **values)


def seed(engine) -> tuple[dict, dict]:
    clinic, other = clinic_with(engine, *GRANTS), clinic_with(engine, *GRANTS)
    t = clinic["tenant"]
    ids = {"tenant": t, "branch": clinic["branch"]}
    with engine.begin() as c:
        ids["dept"] = insert(c, "departments", tenantId=t, name="Skin", type="Clinical")
        ids["second"] = insert(c, "branches", tenantId=t, name="Annex", code=uuid.uuid4().hex[:6])
        ids["asha"] = doctor(c, clinic, "Asha", "Rao", branch=ids["branch"], departmentId=ids["dept"],
                             consultationFee=750.5, specialization="Derm", experience="12",
                             language="English")
        ids["ben"] = doctor(c, clinic, "Ben", "Iyer", role="Senior Doctor", branch=ids["branch"],
                            departmentId=ids["dept"])
        ids["nurse"] = doctor(c, clinic, "Nia", "Nurse", role="Nurse")
        ids["foreign"] = doctor(c, other, "Far", "Away")
        role = c.execute(text('SELECT "roleId" FROM users WHERE id = :u'), {"u": ids["asha"]}).scalar()
        c.execute(text('INSERT INTO role_permissions ("roleId", "permissionId") SELECT :r, p."permissionId"'
                       ' FROM role_permissions p JOIN users u ON u."roleId" = p."roleId" WHERE u.id = :d'),
                  {"r": role, "d": clinic["users"]["director"]})
        ids["patient"] = patient(c, clinic, "Pat One", patientNumber=f"P-{uuid.uuid4().hex[:6]}",
                                 phone="9999900001", email="pat@example.test", gender="Female",
                                 dateOfBirth="1990-05-17")
        ids["quiet"] = patient(c, clinic, "Quiet Two", patientNumber=f"P-{uuid.uuid4().hex[:6]}")

        ids["past"] = visit(c, ids, "2026-01-05", status="completed", tokenNumber="T-001",
                            reason="Follow-up for rash", notes="Consult type: New • itchy")
        ids["older"] = visit(c, ids, "2025-12-01", status="no_show", doctorId=ids["ben"],
                             reason="Emergency walk-in")
        ids["today"] = visit(c, ids, TODAY, "00:05", "checked_in", tokenNumber="T-001", reason="Acne")
        ids["now"] = visit(c, ids, TODAY, "00:30", "in_consultation", tokenNumber="T-002",
                           doctorId=ids["ben"], patientId=ids["quiet"], reason="x booking")
        ids["video"] = visit(c, ids, TODAY, "09:00", "completed", tokenNumber="T-003",
                             visitType="Teleconsultation")
        ids["future"] = visit(c, ids, FUTURE, "10:00", "confirmed", tokenNumber="T-001")
        ids["annex"] = visit(c, ids, FUTURE, "11:00", branchId=ids["second"])
        ids["surgery"] = visit(c, ids, FUTURE, "12:00", visitType="Surgery")

        ids["rx"] = insert(
            c, "appointment_prescriptions", tenantId=t, appointmentId=ids["past"],
            patientId=ids["patient"], doctorId=ids["asha"], diagnosis=["Eczema"],
            additionalNotes="Better.\n\n[START_CONSULTATION_SYMPTOMS]\nitch\n red \n\n"
                            "[START_CONSULTATION_EXAMINATION]\ndry skin",
            followUpDate="2026-02-01", prescribedAt="2026-01-05T10:20:00Z", advice="  Moisturise ",
            generalInstructions="Avoid sun", plannedProcedures=["Peel", " peel "],
            procedureInstructions="Gentle", followUpTests=["CBC"],
            exercises=[{"name": "Walk", "frequency": "daily", "duration": "10m"}, {"detail": "no"}],
            aiState={"transcript": ["hello", 3], "reportReady": True, "reportProgress": 100,
                     "reportPayload": {"consultationDraft": {"chiefComplaint": "itch",
                                                             "planOfCare": {"next_step": ["a", 2, True]},
                                                             "empty": ""}},
                     "suggestions": [{"medication": "Cetirizine", "dosage": "10mg"}, {}, 4],
                     "requestDebug": {"generatedAt": "x", "transcript": "y", "prompts": [{}]}})
        insert(c, "appointment_prescriptions", tenantId=t, appointmentId=ids["today"],
               patientId=ids["patient"], doctorId=ids["asha"])
        for order, name in ((1, "Second"), (0, "First")):
            insert(c, "appointment_prescription_items", prescriptionId=ids["rx"], medication=name,
                   dosage="1", sortOrder=order)
        insert(c, "appointment_vitals", tenantId=t, appointmentId=ids["past"], patientId=ids["patient"],
               bp="120/80", pulse=72, temp=98.6, spo2=99, weight=60, height=165.5, respiratoryRate=16,
               painScore=2, recordedByUserId=ids["nurse"])
        for order, name, source in ((1, "Dressing", "custom"), (0, "Peel", "procedure")):
            insert(c, "appointment_services", tenantId=t, appointmentId=ids["past"], name=name,
                   source=source, unitPrice=100, amount=200, quantity=2, sortOrder=order)
        insert(c, "appointment_meetings", tenantId=t, appointmentId=ids["video"], provider="manual",
               status="created", joinUrl="https://example.test/m")
        insert(c, "appointment_doctor_notes", tenantId=t, appointmentId=ids["past"],
               patientId=ids["patient"], authorUserId=ids["asha"], items=[" point ", ""],
               sharedWithUserIds=[clinic["users"]["director"]])
        invoice = insert(c, "patient_invoices", tenantId=t, patientId=ids["patient"],
                         appointmentId=ids["past"], invoiceNumber=f"INV-{uuid.uuid4().hex[:8]}",
                         invoiceDate="2026-01-05T10:00:00Z", status="paid", total=500, subtotal=550,
                         discount=50, amountPaid=500, paymentMethod="Cash", branchId=ids["branch"])
        insert(c, "patient_invoice_items", tenantId=t, invoiceId=invoice, description="Consultation Fee",
               serviceType="consultation_fee", qty=1, rate=550, amount=550)
        insert(c, "patient_payments", tenantId=t, invoiceId=invoice, amount=500, method="Cash",
               status="completed", paidAt="2026-01-05T10:05:00Z", transactionReference=" R1 ")
        insert(c, "patient_invoices", tenantId=t, patientId=ids["patient"], appointmentId=ids["future"],
               invoiceNumber=f"INV-{uuid.uuid4().hex[:8]}", invoiceDate="2026-03-01T10:00:00Z",
               status="pending", total=750.5, amountDue=750.5, paymentDeadlineAt="2030-01-01T00:00:00Z")
        ids["lab"] = f"LAB-{uuid.uuid4().hex[:8]}"
        insert(c, "lab_orders", id=ids["lab"], tenantId=t, patientId=ids["patient"], doctorId=ids["asha"],
               consultationId=ids["past"], orderDate="2026-01-05", status="Completed",
               totalAmount=300, notes="", clinicalNotes=" why ", reportFileUrl="/public/uploads/a.pdf")
        test = insert(c, "lab_tests", id=f"T-{uuid.uuid4().hex[:8]}", tenantId=t, name="CBC",
                      shortName="CBC", category="Blood", department="Path", sampleType="Blood",
                      sampleVolume="1ml", containerType="EDTA")
        item = insert(c, "lab_order_items", orderId=ids["lab"], testId=test, testName=" CBC ",
                      shortName="CBC", status="Completed")
        insert(c, "lab_result_entries", orderItemId=item, paramName="Hb", value="13")
        ids["room"] = None
        ids["catalog"] = insert(
            c, "procedure_catalog", tenantId=t, departmentId=ids["dept"], code="PL1", name="Peel",
            category="Skin", estimatedDurationMinutes=30, baseCost=1200)
        ids["booking"] = insert(
            c, "procedure_bookings", tenantId=t, appointmentId=ids["past"], patientId=ids["patient"],
            doctorId=ids["asha"], branchId=ids["branch"], bookingType="package",
            sourceSnapshot={"name": "Glow", "procedures": [
                {"procedureId": ids["catalog"], "procedureName": "Peel", "count": 2}]},
            scheduledDate="2026-01-12", scheduledTime="10:00")
        insert(c, "procedure_scheduled_cases", tenantId=t, patientId=ids["patient"], doctorId=ids["asha"],
               branchId=ids["branch"], procedureId=ids["catalog"], scheduledDate="2026-01-10",
               scheduledTime="09:00:00"[:5], sourceAppointmentId=ids["past"], roomLabel="R1",
               procedureBookingId=ids["booking"], packageItemIndex=1, totalCost=600,
               additionalServices=[{"name": " Mask ", "amount": "50"}, {"name": ""}])
        insert(c, "procedure_scheduled_cases", tenantId=t, patientId=ids["patient"], doctorId=ids["ben"],
               branchId=ids["branch"], procedureId=ids["catalog"], scheduledDate=FUTURE,
               scheduledTime="10:00", consultantId=ids["asha"], durationMinutes=20)

        ids["schedule"] = insert(c, "schedules", tenantId=t, doctorId=ids["asha"],
                                 departmentId=ids["dept"], branchId=ids["branch"])
        session = insert(c, "schedule_sessions", scheduleId=ids["schedule"], day="Monday",
                         startTime="09:00", endTime="11:00", type="OPD", slotDuration=15,
                         maxPatientsPerSlot=1)
        insert(c, "schedule_session_breaks", sessionId=session, type="lunch", startTime="09:30",
               endTime="09:45")
        insert(c, "user_branch_assignments", tenantId=t, userId=ids["asha"], branchId=ids["branch"])
        insert(c, "schedule_leave_requests", tenantId=t, doctorId=ids["asha"], startDate="2027-03-08",
               endDate="2027-03-08", leaveType="Sick", reason="x", status="Approved")
        insert(c, "clinic_holidays", tenantId=t, name="Day", startDate="2025-03-15", endDate="2025-03-15",
               holidayType="Public", repeatsAnnually=True)

        ids["referral"] = insert(
            c, "appointment_referrals", tenantId=t, referralNumber="REF-2026-0001",
            patientId=ids["patient"], sourceAppointmentId=ids["past"], sourceDoctorId=ids["asha"],
            sourceDepartmentId=ids["dept"], sourceBranchId=ids["branch"], targetDoctorId=ids["ben"],
            referralType="Internal", referralDate="2026-01-05", reason="second opinion")
        insert(c, "appointment_referrals", tenantId=t, referralNumber="REF-2026-0002",
               patientId=ids["patient"], sourceDoctorId=ids["asha"], sourceDepartmentId=ids["dept"],
               sourceBranchId=ids["second"], targetDoctorName="Dr Out", referralType="External-Out",
               status="Completed", referralDate="2026-01-07")
        for offset, (action, new, old) in enumerate((
                ("CREATE", {"status": "scheduled", "appointmentDate": "2026-01-05",
                            "startTime": "10:00"}, None),
                ("UPDATE", {"operation": "update"}, None),
                ("UPDATE", {"operation": "reschedule", "startTime": "10:00"}, {}),
                ("STATUS_CHANGE", {"status": "completed"}, {"status": "in_consultation"}))):
            insert(c, "activity_logs", tenantId=t, actorUserId=ids["asha"], actorNamespace="user",
                   action=action, entityType="appointment", entityId=ids["past"],
                   newData=new, oldData=old if old else {},
                   createdAt=datetime(2026, 1, 1) + timedelta(hours=offset))
    clinic["users"]["asha"] = ids["asha"]
    return clinic, ids


def steps(ids: dict) -> list[tuple]:
    a, past, today, future = "/appointments", ids["past"], ids["today"], ids["future"]
    missing = "00000000-0000-4000-8000-000000000001"
    one = f"{a}/{past}"
    journey = f"{a}/{today}/patient-journey"
    found = [
        "meta/doctors", "meta/patients", "meta/patients?q=pat&limit=1", "meta/patients?limit=0",
        "meta/patients?zz=1", "meta/patients?limit=99",
        f"meta/availability?doctorId={ids['asha']}&branchId={ids['branch']}&appointmentDate={FUTURE}",
        f"meta/availability?doctorId={ids['asha']}&branchId={ids['branch']}&appointmentDate={FUTURE}"
        f"&durationMinutes=30&excludeAppointmentId={future}",
        f"meta/availability?doctorId={ids['asha']}&branchId={ids['branch']}&appointmentDate=2027-03-08",
        f"meta/availability?doctorId={ids['asha']}&branchId={ids['branch']}&appointmentDate=2027-03-15",
        f"meta/availability?doctorId={ids['ben']}&branchId={ids['branch']}&appointmentDate={FUTURE}",
        f"meta/availability?doctorId={ids['asha']}&branchId={ids['second']}&appointmentDate={FUTURE}",
        f"meta/availability?doctorId={ids['nurse']}&branchId={ids['branch']}&appointmentDate={FUTURE}",
        f"meta/availability?doctorId={ids['foreign']}&branchId={ids['branch']}&appointmentDate={FUTURE}",
        "meta/availability", "meta/availability?doctorId=1&branchId=2&appointmentDate=no&visitType=Z",
        "", "?limit=2&page=2", "?sortBy=patient.fullName:DESC&sortBy=startTime:ASC&search=Quiet",
        "?filter.status=$in:completed,no_show", "?filter.visitType=Surgery",
        f"?filter.doctorId={ids['ben']}&includeAllDoctors=true", f"?filter.branchId={ids['second']}",
        "?consultationType=Follow-up", "?consultationType=New%20Visit", "?consultationType=urgent",
        f"?filter.appointmentDate=$gte:{TODAY}&filter.appointmentDate=$lte:{FUTURE}",
        "export", "export?limit=2&filter.status=completed",
        "dashboard", f"dashboard?appointmentDate={FUTURE}", "dashboard?appointmentDate=bad&x=1",
        "queue", "queue?search=t-00", f"queue?doctorId={ids['ben']}",
        f"queue?appointmentDate={FUTURE}&branchId={ids['branch']}",
        "queue/display", f"queue/display?branchId={ids['branch']}&nextLimit=1", "queue/display?nextLimit=11",
        "referrals", "referrals?sortBy=referralDate&sortOrder=ASC&limit=1&page=2",
        "referrals?status=Completed&search=out", "referrals?status=Nope&page=0",
        f"referrals/{ids['referral']}", f"referrals/{missing}", "referrals/abc",
        "follow-ups", "prescriptions/board", f"prescriptions/board?appointmentDate={FUTURE}",
        f"patients/{ids['patient']}/procedure-notes", "patients/abc/procedure-notes",
    ]
    result = [(f"/{path}" if path and not path.startswith("?") else path) for path in found]
    result = [a + path for path in result]
    for visit_id in (past, today, future, ids["video"]):
        result += [f"{a}/{visit_id}"]
    result += [one + suffix for suffix in (
        "/status-history", "/patient-sidebar-history", "/referrals", "/prescription", "/procedures",
        "/procedures/carried-forward", "/billing", "/doctor-note", "/services",
        "/patient-journey/procedure-notes")]
    result += [f"{a}/{today}/patient-sidebar-history", f"{a}/{today}/procedures/carried-forward",
               f"{a}/{today}/prescription", f"{a}/{today}/doctor-note", f"{a}/{future}/billing",
               f"{a}/{missing}", f"{a}/abc", f"{a}/{missing}/billing", f"{a}/{missing}/referrals"]
    for name in ("appointments", "doctors", "notes", "ai-summaries", "invoices", "lab-orders",
                 "prescriptions", "procedures"):
        result += [f"{journey}/{name}", f"{journey}/{name}?limit=1&page=2"]
    result += [f"{journey}/appointments?filter.status=completed&search=rash",
               f"{journey}/doctors?search=ben", f"{journey}/notes?sortBy=appointmentDate:ASC",
               f"{journey}/prescriptions?sortBy=createdAt:ASC"]
    plain = [(path, path, "director") for path in result]
    others = [
        ("doctor list", a, "asha"), ("doctor list all", f"{a}?includeAllDoctors=true", "asha"),
        ("doctor queue", f"{a}/queue", "asha"), ("doctor board", f"{a}/prescriptions/board", "asha"),
        ("doctor note", f"{one}/doctor-note", "asha"), ("doctor notes", f"{journey}/notes", "asha"),
    ]
    others += [(f"refused {path}", f"{a}{path}", "nobody") for path in (
        "", "/dashboard", "/queue", "/referrals", "/follow-ups", "/meta/doctors", f"/{past}",
        f"/{past}/billing", f"/{past}/patient-journey/invoices")]
    others += [("foreign", f"{a}/{past}", "other"), ("foreign journey", f"{journey}/notes", "other")]
    return plain + others


def run(client, clinic, other, ids) -> dict:
    results = {}
    for name, path, who in steps(ids):
        if who == "other":
            headers = scenario.headers(other, "director")
        elif who == "asha":
            headers = scenario.headers(clinic, "asha", role="Doctors")
        else:
            headers = scenario.headers(clinic, who)
        response = client.get("/api/v1" + path, headers=headers)
        body = response.json()
        if isinstance(body.get("data"), dict) and "generatedAt" in body["data"]:
            body["data"]["generatedAt"] = "<now>"
        results[name] = (response.status_code, body)
    return results


@pytest.fixture(scope="module")
def seeded(app):  # noqa: F811
    clinic, ids = seed(app.state.engine)
    return clinic, clinic_with(app.state.engine, *GRANTS), ids


@pytest.fixture(scope="module")
def ours(app, seeded):  # noqa: F811
    return run(TestClient(app, raise_server_exceptions=False), *seeded)


def test_reads_answer(ours, seeded):
    ids = seeded[2]
    refused = {k: v[0] for k, v in ours.items() if k.startswith("refused")}
    assert set(refused.values()) == {403}, refused
    assert ours["foreign"][0] == 404
    failed = {k: v for k, v in ours.items() if v[0] >= 500}
    assert not failed, failed
    assert ours["/appointments"][0] == 200 and ours["/appointments"][1]["data"]
    detail = ours[f"/appointments/{ids['past']}"][1]["data"]
    assert detail["fee"] == 500 and detail["paymentStatus"] == "Paid"


@pytest.mark.skipif(not os.environ.get("NEST_URL"), reason="NEST_URL not set")
def test_same_reads_as_nestjs(seeded, ours):
    with httpx.Client(base_url=os.environ["NEST_URL"], timeout=60) as client:
        theirs = run(client, *seeded)
    report = differences([(k, *v) for k, v in theirs.items()], ours)
    statuses = {k: v[0] for k, v in theirs.items()}
    print(sorted(set(statuses.values())), "\n" + "\n".join(f"NON200 {s} {theirs[k][1]['message'][:90]} :: {k[:110]}" for k, s in statuses.items() if s != 200))
    assert not report, report
