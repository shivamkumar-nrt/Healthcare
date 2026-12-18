"""Appointments and invoices for the portal tests."""

import uuid

from tests.portal_support import one, run_sql


def appointment(engine, clinic, who, day, start="10:00", *, status="scheduled",
                doctor="doctor", **columns) -> str:
    values = {"tenantId": clinic["tenant"], "patientId": who["id"], "doctorId": clinic[doctor],
              "departmentId": clinic["department"], "branchId": clinic["branch"],
              "appointmentDate": day, "startTime": start, "endTime": "23:00", "status": status,
              **columns}
    names = ", ".join(f'"{key}"' for key in values)
    marks = ", ".join(f":{key}" for key in values)
    return one(engine, f"INSERT INTO appointments ({names}) VALUES ({marks})", **values)


def invoice(engine, clinic, who, when, *, items=(("Consultation", 500),), **columns) -> str:
    values = {"tenantId": clinic["tenant"], "patientId": who["id"],
              "invoiceNumber": f"INV-{uuid.uuid4().hex[:10]}", "invoiceDate": when,
              "subtotal": 500, "total": 500, "amountDue": 500, "status": "pending", **columns}
    names = ", ".join(f'"{key}"' for key in values)
    marks = ", ".join(f":{key}" for key in values)
    made = one(engine, f"INSERT INTO patient_invoices ({names}) VALUES ({marks})", **values)
    for order, (description, amount) in enumerate(items):
        one(engine, 'INSERT INTO patient_invoice_items ("tenantId", "invoiceId", description, qty,'
                    ' rate, amount, "sortOrder") VALUES (:t, :i, :d, 1, :a, :a, :o)',
            t=clinic["tenant"], i=made, d=description, a=amount, o=len(items) - order)
    return made


def number_of(engine, invoice_id: str) -> str:
    return run_sql(engine, 'SELECT "invoiceNumber" FROM patient_invoices WHERE id = :i',
                   i=invoice_id)[0][0]
