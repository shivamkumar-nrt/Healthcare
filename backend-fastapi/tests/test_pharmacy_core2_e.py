"""Suppliers, outside doctors, prescriber options and the GSTIN lookup, against NestJS."""

import base64

import pytest

from tests.pharmacy_core import app_fixture, compare, results_of
from tests.pharmacy_support import Recorder, _user, clinic, insert
from tests.test_pharmacy_core2_b import other_headers

BASE = "/api/v1/pharmacy"
MISSING = "00000000-0000-4000-8000-000000000000"


@pytest.fixture(scope="module")
def app():
    return app_fixture()


def run(client, engine):
    c, other = clinic(engine), clinic(engine)
    t = c["tenant"]
    call = Recorder(client, BASE, c)
    stranger = other_headers(other)
    _user(engine, c, "Nobody", "nobody", ("tenant:pharmacy.costs:read",))
    for step, method, path in (
            ("list", "GET", "/suppliers"), ("export", "GET", "/suppliers/export"),
            ("options", "GET", "/suppliers/options"), ("create", "POST", "/suppliers"),
            ("delete", "DELETE", f"/suppliers/{MISSING}"), ("doctors", "GET", "/outside-doctors"),
            ("doctor create", "POST", "/outside-doctors"),
            ("prescribers", "GET", "/prescribers/options"),
            ("gstin", "GET", "/suppliers/gstin-lookup/x")):
        call(f"nobody {step}", method, path, who="nobody")

    call("gstin bad", "GET", "/suppliers/gstin-lookup/abc")
    call("gstin unset", "GET", "/suppliers/gstin-lookup/22aaaaa0000a1z5")

    call("empty", "GET", "/suppliers")
    call("bad", "POST", "/suppliers", json={})
    call("bad types", "POST", "/suppliers", json={
        "name": "a", "contactPerson": 1, "phone": "12", "email": "x", "address": 4,
        "drugLicenseValidUpto": "soon", "status": "Gone", "rating": -1, "totalOrders": 1.5,
        "creditDays": 400, "creditLimit": "5", "isActive": "y", "zz": 1, "lastOrderDate": 3})
    call("blank name", "POST", "/suppliers", json={"name": "   "})
    one = call("create", "POST", "/suppliers", json={
        "name": " Med, Pharma ", "phone": "+91 98765 43210", "email": "A@b.com",
        "gstin": "22AAAAA0000A1Z5", "paymentTerms": "2/10 Net 45", "rating": 4.567,
        "creditLimit": 1000.5, "drugLicenseValidUpto": "2027-01-31T10:00:00Z",
        "lastOrderDate": "2026-02-03", "drugLicense": 'DL "1"'})["data"]["id"]
    two = call("create two", "POST", "/suppliers", json={
        "name": "Zeta", "paymentTerms": "cod", "status": "Inactive", "address": "  "})["data"]["id"]
    call("create three", "POST", "/suppliers", json={"name": "Alpha", "creditDays": 7,
                                                     "paymentTerms": "whenever"})
    call("dup gstin", "POST", "/suppliers", json={"name": "Copy", "gstin": "22AAAAA0000A1Z5"})
    call("dup contact", "POST", "/suppliers",
         json={"name": "Copy", "email": "a@B.COM", "phone": "9876543210"})
    call("list", "GET", "/suppliers")
    call("list sorted", "GET", "/suppliers?sortBy=name:ASC&limit=2&search=a")
    call("list filtered", "GET", "/suppliers?filter.status=Inactive")
    exported = call("export", "GET", "/suppliers/export?sortBy=name:ASC&limit=1")["data"]
    call.note("csv", base64.b64decode(exported["base64"]).decode())
    call("options", "GET", "/suppliers/options")
    call("options include", "GET", "/suppliers/options?includeInactive=true")
    call("options extra", "GET", "/suppliers/options?x=1")
    call("get", "GET", f"/suppliers/{one}")
    call("get bad", "GET", "/suppliers/abc")
    call("get none", "GET", f"/suppliers/{MISSING}")
    call("get foreign", "GET", f"/suppliers/{one}", who=stranger)
    call("put bad both", "PUT", "/suppliers/abc", json={})
    call("put bad id", "PUT", "/suppliers/abc", json={"name": "Qq"})
    call("put none", "PUT", f"/suppliers/{MISSING}", json={"name": "Qq"})
    call("put foreign", "PUT", f"/suppliers/{one}", who=stranger, json={"name": "Qq"})
    call("put name only", "PUT", f"/suppliers/{one}", json={"name": "Med Pharma"})
    call("get after put", "GET", f"/suppliers/{one}")
    call("put clash", "PUT", f"/suppliers/{two}",
         json={"name": "Zeta", "gstin": "22AAAAA0000A1Z5"})
    call("put some", "PUT", f"/suppliers/{two}", json={
        "name": "Zeta", "email": "z@z.in", "rating": 3, "creditLimit": 0, "totalOrders": 5,
        "lastOrderDate": "2026-01-01", "isActive": True})
    call("delete bad", "DELETE", "/suppliers/abc")
    call("delete foreign", "DELETE", f"/suppliers/{one}", who=stranger)
    call("delete", "DELETE", f"/suppliers/{two}")
    call("get deleted", "GET", f"/suppliers/{two}")
    call("list after", "GET", "/suppliers")
    call("put gstin", "PUT", f"/suppliers/{two}",
         json={"name": "Zeta", "gstin": "27AAAAA0000A1Z5", "isActive": False, "rating": 2.5,
               "totalOrders": 9, "lastOrderDate": "2025-12-12"})
    call("revive", "POST", "/suppliers", json={"name": "Zeta again", "gstin": "27AAAAA0000A1Z5"})
    call("get revived", "GET", f"/suppliers/{two}")

    call("doctors empty", "GET", "/outside-doctors")
    call("doctor bad", "POST", "/outside-doctors", json={})
    call("doctor blank", "POST", "/outside-doctors", json={"name": "  ", "phone": "1" * 31})
    call("doctor types", "POST", "/outside-doctors",
         json={"name": 1, "notes": 2, "isActive": True})
    doctor = call("doctor create", "POST", "/outside-doctors", json={
        "name": " Dr A ", "registrationNo": " MH1 ", "clinicName": "City", "notes": " n "})
    doctor = doctor["data"]["id"]
    second = call("doctor two", "POST", "/outside-doctors",
                  json={"name": "Dr B", "registrationNo": ""})["data"]["id"]
    call("doctor clash", "POST", "/outside-doctors", json={"name": "C", "registrationNo": "mh1"})
    for day, kind in (("2026-03-01", "Sale"), ("2026-03-05", "Sale")):
        insert(engine, "pharmacy_pos_sales", tenantId=t, code=f"{day}{kind}", invoiceDate=day,
               outsideDoctorId=doctor, kind=kind, customerType="walkin", customerName="W", paymentMethod="Cash",
               createdBy=c["users"]["director"])
    call("doctors", "GET", "/outside-doctors")
    call("doctors search", "GET", "/outside-doctors?search=%20cit%20")
    call("doctors query bad", "GET", f"/outside-doctors?search={'a' * 81}&x=1")
    call("doctor patch bad both", "PATCH", "/outside-doctors/abc",
         json={"isActive": "n", "name": ""})
    call("doctor patch bad id", "PATCH", "/outside-doctors/abc", json={})
    call("doctor patch none", "PATCH", f"/outside-doctors/{MISSING}", json={})
    call("doctor patch foreign", "PATCH", f"/outside-doctors/{doctor}", who=stranger, json={})
    call("doctor patch clash", "PATCH", f"/outside-doctors/{second}",
         json={"registrationNo": "MH1"})
    call("doctor patch same", "PATCH", f"/outside-doctors/{doctor}",
         json={"registrationNo": "mh1", "qualification": " MD ", "clinicName": None})
    call("doctor patch null name", "PATCH", f"/outside-doctors/{doctor}", json={"name": None})
    call("doctor off", "PATCH", f"/outside-doctors/{second}", json={"isActive": False})
    call("doctors active", "GET", "/outside-doctors")
    call("doctors all", "GET", "/outside-doctors?includeInactive=true")
    call("doctors one", "GET", "/outside-doctors?includeInactive=1")

    for kind, role, licence, first in (("doc", "Senior Doctor", " L1 ", "Zed"),
                                       ("derm", "Dermatologist", "L2", "Amy"),
                                       ("pharm", "Pharmacist", "L3", "Bob"),
                                       ("nolic", "Doctor", "", "Cy"),
                                       ("noname", "Doctor two", "L4", "")):
        user = _user(engine, c, role, kind, ())
        insert(engine, "user_profiles", userId=user, firstName=first, lastName="",
               licenseNo=licence)
    call.names |= {v: f"<{k}>" for k, v in c["users"].items()}
    call("prescribers", "GET", "/prescribers/options")
    call("prescribers foreign", "GET", "/prescribers/options", who=stranger)
    return call.log


def test_suppliers(app):
    ours = results_of(run, app)
    for step in ("list", "export", "options", "get", "doctors", "prescribers"):
        assert ours[step][0] == 200, (step, ours[step])
    compare(run, app, ours)
