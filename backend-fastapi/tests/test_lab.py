"""The lab module, alone and against NestJS. Setup: see test_tax_rates.py.

No report is ever sent to an AI provider or a real message gateway: both servers
run with no keys, so only the refusals and failures are exercised.
"""

import base64
import os
import re
import uuid
from datetime import date

import httpx
import pytest
from fastapi.testclient import TestClient

from tests import scenario
from tests.harness import differences
from tests.ipd_util import World, Ipd, _role, add, run_sql, statuses
from tests.test_tax_rates import app, pytestmark  # noqa: F401  (shared fixture and skip)

ORDERS = "tenant:diagnostics.laboratory:orders"
RESULTS = "tenant:diagnostics.laboratory:results"
SLUGS = (ORDERS, RESULTS, "tenant:patient.registration:documents",
         "tenant:opd.consultation:emr", "tenant:opd.consultation:view")
PLAN = ("diagnostics.laboratory.orders", "diagnostics.laboratory.results",
        "patient.registration.documents", "opd.consultation.emr", "opd.consultation.view")
PDF = b"%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n"
PNG = base64.b64decode(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5E"
    "rkJggg==")


class LabWorld(World):
    def __init__(self, engine):
        self.engine = engine
        clinic = scenario.seed(engine, features=PLAN)
        self.clinic, self.tenant = clinic, clinic["tenant"]
        tag = self.tag = uuid.uuid4().hex[:8]
        code = re.sub(r"[^A-Z0-9]+", "-", clinic["slug"].upper())[:12].strip("-")
        self.names = {self.tenant: "<tenant>", code: "<CODE>", tag: "<tag>"}
        self.branch = self.alias(add(engine, "branches", tenantId=self.tenant, name="Main",
                                     code=tag, isPrimary=True), "main")
        self.roles = {"Director": _role(engine, self.tenant, "Director", SLUGS)}
        self.director = self.user("director", "Director", "Dana", "Director", slugs=SLUGS)
        self.doctor = self.user("doctor", "Doctor", "Asha", "Rao", slugs=SLUGS)
        self.doctor2 = self.user("doctor2", "Doctor2", "Vik", "Sen", slugs=SLUGS)
        self.user("orderer", "Orderer", "Omar", "Ali", slugs=(ORDERS,))
        self.user("verifier", "Verifier", "Vera", "Nair", slugs=(RESULTS,))
        self.user("clerk", "Clerk", "Cara", "Dsouza",
                  slugs=("tenant:patient.registration:documents",))


# Which order a set of tests comes back in is PostgreSQL's choice, in both servers.
_JOINED = [(re.compile(rf"(?:{any_of})(?:{sep}(?:{any_of}))+"), sep) for any_of, sep in (
    ("Complete Count|Liver Function|Thyroid, TSH", ", "),
    ("CBC|LIVE|THYR", "; "), ("Complete Count|Liver Function|Thyroid, TSH", "; "),
    ("Blood|Serum", r" \+ "), ("EDTA|SST", r" \+ "))]


class Lab(Ipd):
    def __init__(self, client, world):
        super().__init__(client, world, "/api/v1/lab")
        self.samples: dict = {}
        self.sent: dict = {}

    def _clean(self, value):
        if isinstance(value, list) and value and all(
                isinstance(v, dict) and "testId" in v for v in value):
            value = sorted(value, key=lambda v: v["testId"])
        if isinstance(value, dict) and "pendingReportItems" in value:
            # "test" is the order's first item, and items have no defined order
            value = {**value, "pendingReportItems": sorted(
                ({**v, "test": v["test"] if v["test"] == "Pending test" else "<an item>"}
                 for v in value["pendingReportItems"]), key=lambda v: v["id"])}
        if isinstance(value, dict) and "tatByCategory" in value:
            value = {**value, **{key: sorted(value[key], key=str) for key in (
                "tatByCategory", "testCategoryDistribution")}}
        if isinstance(value, list) and value and all(
                isinstance(v, dict) and "paramName" in v for v in value):
            value = sorted(value, key=lambda v: v["paramName"])
        if isinstance(value, dict) and "testNames" in value:
            value = {**value, "testNames": sorted(value["testNames"])}
        if isinstance(value, str):
            for pattern, sep in _JOINED:
                value = pattern.sub(lambda m: sep.replace("\\", "").join(
                    sorted(re.split(sep, m[0]))), value)
            value = re.sub(r"(SMP|BC)-\d{8}-\d+", self._sample, value)
            value = re.sub(r"INV-\d{8}-\d+", "<invoice>", value)
            value = re.sub(r"[0-9a-f]{20}\.(pdf|png|jpg)", r"<file>.\1", value)
        return super()._clean(value)

    def _sample(self, match):
        number = match[0].split("-", 1)[1]
        return f"<{match[1]} {self.samples.setdefault(number, len(self.samples) + 1)}>"

    def __call__(self, step, method, path="", who="director", sort=None, **kwargs):
        headers = scenario.headers(self.clinic, who) if isinstance(who, str) else who
        response = self.client.request(method, self.base + path, headers=headers, **kwargs)
        if response.headers.get("content-type", "").startswith("application/pdf"):
            self.log.append((step, response.status_code, {
                "disposition": self._clean(response.headers["content-disposition"]),
                "pdf": response.content[:5] == b"%PDF-"}))
            return None
        body = response.json()
        if os.environ.get("SHOW") == "1" and response.status_code >= 500 or os.environ.get("SHOW") == step:
            print(step, response.status_code, response.text[:400])
        shown = self._clean(body)
        data = shown.get("data")
        if isinstance(data, dict) and "contentBase64" in data:
            csv = base64.b64decode(data["contentBase64"]).decode()
            lines = self._clean(csv).split("\r\n")
            data["contentBase64"] = lines[:1] + sorted(lines[1:])
        if sort:
            data.sort(key=lambda row: str(row[sort]))
        self.log.append((step, response.status_code, shown))
        return body

    def table(self, step, sql):
        found = run_sql(self.world.engine, sql, t=self.world.tenant)
        self.log.append((step, 0, sorted(
            (self._clean([None if v is None else sorted(v) if isinstance(v, list) else str(v)
                          for v in row]) for row in found),
            key=repr)))


def _test_body(name, **extra):
    return {"name": name, "shortName": name[:4], "category": "Haematology", "department": "Path",
            "sampleType": "Blood", "sampleVolume": "2 mL", "containerType": "EDTA", "price": 300,
            "cost": "100", "tatHours": 6, "parameters": [
                {"name": "Hb", "unit": "g/dL", "refRangeMale": "13–17",
                 "refRangeFemale": "12-15"},
                {"name": "Count", "unit": "/uL", "refRangeMale": "4,000–10,000",
                 "refRangeFemale": ""}], **extra}


def run(client, engine):
    w, other = LabWorld(engine), LabWorld(engine)
    call = Lab(client, w)
    theirs = Lab(client, other)
    nothing = str(uuid.uuid4())
    tax = add(engine, "tax_rates", tenantId=w.tenant, name="GST 5", ratePercent=5)
    w.alias(tax, "tax")
    asha = w.patient("Asha Patient", phone="9876500001", email=f"asha-{w.tag}@example.test")
    ben = w.patient("Ben Patient", gender="Male", dateOfBirth="1990-01-01")
    stranger = other.patient("Stranger")

    # -- empty lists, pickers --
    call("dashboard empty", "GET", "/dashboard")
    call("patients", "GET", "/meta/patients")
    call("doctors", "GET", "/meta/doctors")
    call("categories empty", "GET", "/meta/categories")
    call("sample types empty", "GET", "/meta/sample-types")
    for name, path in (("tests", "/tests"), ("orders", "/orders"), ("samples", "/samples"),
                       ("results", "/results")):
        call(f"{name} empty", "GET", path)
        call(f"{name} export empty", "GET", f"{path}/export")

    # -- report settings --
    call("settings default", "GET", "/report-settings")
    for label, body in {
        "empty": {}, "wrong": {"reportColor": 1, "labName": 2, "logoUrl": 3, "showWatermark": 4,
                               "labEmail": "x", "labPhone": "abc", "zz": 1},
        "long": {"reportColor": "#12345g", "labName": "n" * 151, "labEmail": "a" * 260},
        "foreign logo": {"reportColor": "#AABBCC", "logoUrl": "/public/uploads/other.png"},
    }.items():
        call(f"settings {label}", "PUT", "/report-settings", json=body)
    call("settings save", "PUT", "/report-settings", json={
        "reportColor": "#AABBCC", "labName": " City Lab ", "labEmail": "lab@example.test",
        "labPhone": "+91 98765 00000", "showWatermark": True})
    saved = call("settings logo", "PUT", "/report-settings", json={
        "reportColor": "#aabbcc", "logoUrl": "data:image/png;base64," +
        base64.b64encode(PNG).decode()})
    logo = saved["data"]["logoUrl"]
    call.names[logo] = "<logo>"
    call("settings keep logo", "PUT", "/report-settings",
         json={"reportColor": "#aabbcc", "logoUrl": logo, "labName": ""})
    call("settings drop logo", "PUT", "/report-settings",
         json={"reportColor": "#aabbcc", "logoUrl": ""})

    # -- tests --
    for label, body in {
        "empty": {}, "types": {
            "name": 1, "shortName": "a", "category": "c" * 121, "price": "x", "cost": -1,
            "tatHours": 9000, "instructions": 2, "isActive": "y", "panelTests": [1],
            "reportFormat": "Video", "parameters": [{"name": "", "unit": 2}, 3],
            "taxRateId": "nope", "zz": 1},
        "list": _test_body("Bad", panelTests="x", parameters="x", tatHours=1.5),
    }.items():
        call(f"test create {label}", "POST", "/tests", json=body)
    call("test unknown tax", "POST", "/tests", json=_test_body("Taxless", taxRateId=nothing))
    cbc = call("test create", "POST", "/tests", json=_test_body(
        " Complete Count ", shortName=" cbc ", instructions=" fast "))["data"]["id"]
    lft = call("test create taxed", "POST", "/tests", json=_test_body(
        "Liver Panel", category="Biochemistry", sampleType="Serum", containerType="SST",
        price=450.5, taxRateId=tax, isPanel=True, panelTests=["a", "b"]))["data"]["id"]
    tsh = call("test create plain", "POST", "/tests", json=_test_body(
        "Thyroid, TSH", category="Hormones", price=200, parameters=[
            {"name": "TSH", "unit": "mIU/L", "refRangeMale": "<4.5", "refRangeFemale": ""}],
        isActive=False, reportFormat="Descriptive"))["data"]["id"]
    for label, query in {
        "by name": "?sortBy=name:ASC", "search": "?search=liv&sortBy=name:ASC",
        "filter": "?filter.category=Hormones", "active": "?filter.isActive=true&sortBy=price:DESC",
        "panel": "?filter.isPanel=$eq:true", "page": "?sortBy=name:ASC&limit=2&page=2",
        "type": "?filter.sampleType=$in:Serum,Urine",
    }.items():
        call(f"tests {label}", "GET", f"/tests{query}")
    call("tests export", "GET", "/tests/export?sortBy=name:ASC")
    call("test get", "GET", f"/tests/{lft}")
    call("test bad id", "GET", "/tests/abc")
    call("test missing", "GET", "/tests/TEST-NONE-001")
    call("test bad id and body", "PUT", "/tests/abc", json={"zz": 1})
    call("test status bad id and body", "PATCH", "/tests/abc/status", json={})
    call("test update bad id", "PUT", "/tests/abc", json=_test_body("Fine"))
    call("test update same", "PUT", f"/tests/{cbc}", json=_test_body(
        "Complete Count", shortName="cbc"))
    call("test update", "PUT", f"/tests/{lft}", json=_test_body(
        "Liver Function", price=500, category="Biochemistry", sampleType="Serum",
        containerType="SST", taxRateId=None))
    call("test update retax", "PUT", f"/tests/{lft}", json=_test_body(
        "Liver Function", price=500, category="Biochemistry", sampleType="Serum",
        containerType="SST", taxRateId=tax))
    call("test status on", "PATCH", f"/tests/{tsh}/status", json={"isActive": True})
    call("test status types", "PATCH", f"/tests/{tsh}/status", json={"isActive": "no"})
    call("categories", "GET", "/meta/categories")
    call("sample types", "GET", "/meta/sample-types")
    foreign_test = theirs("foreign test create", "POST", "/tests",
                          json=_test_body("Theirs"))["data"]["id"]
    call("foreign test get", "GET", f"/tests/{foreign_test}")
    call("foreign test update", "PUT", f"/tests/{foreign_test}", json=_test_body("Mine"))
    call("foreign test status", "PATCH", f"/tests/{foreign_test}/status", json={"isActive": True})

    # -- orders --
    base = {"patientId": asha, "doctorId": w.doctor, "tests": [{"testId": cbc}, {"testId": lft}]}
    for label, body in {
        "empty": {}, "types": {
            "patientId": "x", "doctorId": 2, "consultationId": 3, "admissionId": "a",
            "branchId": "b", "orderDate": "tomorrow", "priority": "Now", "tests": [],
            "discount": -1, "paymentStatus": "Maybe", "notes": 1, "clinicalNotes": 1, "zz": 1},
        "lines": {**base, "tests": [{"testId": "x", "y": 1}, {}]},
        "tests text": {**base, "tests": "x", "discount": "abc"},
        "twice": {**base, "tests": [{"testId": cbc}, {"testId": cbc}]},
        "unknown test": {**base, "tests": [{"testId": foreign_test}]},
        "foreign patient": {**base, "patientId": stranger},
        "foreign doctor": {**base, "doctorId": other.doctor},
        "discount": {**base, "discount": 5000},
    }.items():
        call(f"order create {label}", "POST", "/orders", json=body)
    first = call("order create", "POST", "/orders", json={
        **base, "discount": "50", "notes": " n ", "clinicalNotes": " c ",
        "priority": "STAT"})["data"]
    a = first["id"]
    second = call("order create paid", "POST", "/orders", json={
        "patientId": ben, "doctorId": w.doctor2, "tests": [{"testId": tsh}],
        "paymentStatus": "Paid", "consultationId": f" {nothing} ", "orderDate": "2026-12-01",
        "branchId": w.branch})["data"]
    b = second["id"]
    call("order create text visit", "POST", "/orders", json={
        "patientId": ben, "doctorId": w.doctor2, "tests": [{"testId": tsh}],
        "consultationId": "visit-x"})
    c = call("order create third", "POST", "/orders", json={
        "patientId": ben, "doctorId": w.doctor, "tests": [{"testId": cbc}]})["data"]["id"]
    foreign_order = theirs("foreign order create", "POST", "/orders", json={
        "patientId": stranger, "doctorId": other.doctor,
        "tests": [{"testId": foreign_test}]})["data"]["id"]
    for label, query in {
        "all": "", "search": f"?search={b}", "status": "?filter.status=Pending&sortBy=createdAt:ASC",
        "patient": f"?filter.patientId={ben}", "priority": "?filter.priority=STAT",
        "date": "?filter.orderDate=$lt:2026-12-02", "total": "?sortBy=totalAmount:ASC&limit=1",
    }.items():
        call(f"orders {label}", "GET", f"/orders{query}")
    call("orders export", "GET", "/orders/export")
    call("order get", "GET", f"/orders/{a}")
    call("order bad id", "GET", "/orders/abc")
    call("order foreign", "GET", f"/orders/{foreign_order}")
    call("order bad id and body", "PUT", "/orders/abc", json={"zz": 1})
    call("order update foreign", "PUT", f"/orders/{foreign_order}", json=base)
    call("order update", "PUT", f"/orders/{a}", json={
        **base, "tests": [{"testId": cbc}, {"testId": tsh}], "discount": 20,
        "consultationId": "", "notes": "changed"})
    call("order update back", "PUT", f"/orders/{a}", json={**base, "discount": 20})
    call("order update people", "PUT", f"/orders/{c}", json={
        "patientId": asha, "doctorId": w.doctor2, "tests": [{"testId": cbc}],
        "orderDate": "2026-12-10", "priority": "Urgent", "paymentStatus": "Partial"})
    call("order update discount", "PUT", f"/orders/{c}", json={
        "patientId": ben, "doctorId": w.doctor, "tests": [{"testId": cbc}], "discount": 999})

    # -- the report before anything is verified --
    call("pdf early", "GET", f"/orders/{a}/report/pdf")
    call("send early", "POST", f"/orders/{a}/report/send", json={})
    call("send types", "POST", f"/orders/abc/report/send",
         json={"recipients": ["me", 1, 2]})
    call("send types 2", "POST", f"/orders/{a}/report/send", json={"recipients": "patient"})
    call("ack early", "POST", f"/orders/{a}/acknowledge", json={})
    call("ack types", "POST", "/orders/abc/acknowledge", json={"note": 5, "zz": 1})

    # -- samples and order status --
    listed = call("samples", "GET", "/samples", sort="labOrderId")["data"]
    sample = {s["labOrderId"]: s["id"] for s in listed}
    call("sample get", "GET", f"/samples/{sample[a]}")
    call("sample bad", "GET", "/samples/abc")
    call("sample missing", "GET", "/samples/SMP-19990101-001")
    call("sample bad id and body", "PATCH", "/samples/abc/status", json={"zz": 1})
    call("sample types bad", "PATCH", f"/samples/{sample[a]}/status", json={
        "status": "Gone", "collectionSite": "Roof", "collectedBy": 1, "temperature": "t" * 41,
        "volume": 2, "notes": 3, "rejectionReason": 4})
    call("sample transit early", "PATCH", f"/samples/{sample[a]}/status",
         json={"status": "In Transit"})
    call("results before sample", "PUT", f"/results/{a}", json={
        "tests": [{"testId": cbc, "results": [{"paramName": "Hb", "value": "5"}]}]})
    call("results blank pending", "PUT", f"/results/{a}", json={
        "tests": [{"testId": cbc, "results": [{"paramName": "Hb", "value": " "}]}]})
    call("order jump", "PATCH", f"/orders/{a}/status", json={"status": "Completed"})
    call("order status types", "PATCH", "/orders/abc/status",
         json={"status": "Done", "labObservations": 1})
    call("order status foreign", "PATCH", f"/orders/{foreign_order}/status",
         json={"status": "Cancelled"})
    call("sample collect", "PATCH", f"/samples/{sample[a]}/status", json={
        "status": "Collected", "collectedBy": "Nurse Jo", "temperature": "4C",
        "volume": "5 mL", "notes": "left arm", "collectionSite": "Home Collection"})
    call("order after collect", "GET", f"/orders/{a}")
    call("sample processing", "PATCH", f"/samples/{sample[a]}/status",
         json={"status": "Processing", "rejectionReason": None})
    call("order after processing", "GET", f"/orders/{a}")
    call("order cancel", "PATCH", f"/orders/{c}/status",
         json={"status": "Cancelled", "labObservations": " gone "})
    call("cancelled results", "PUT", f"/results/{c}", json={"tests": []})
    call("cancelled outside", "POST", f"/orders/{c}/external-tests", json={"testIds": [cbc]})
    call("order collect status", "PATCH", f"/orders/{b}/status",
         json={"status": "Sample Collected"})
    call("order collect again", "PATCH", f"/orders/{b}/status",
         json={"status": "Sample Collected"})
    call("sample reject", "PATCH", f"/samples/{sample[b]}/status", json={
        "status": "Rejected", "rejectionReason": " clotted ", "notes": "redo"})
    call("samples filtered", "GET", "/samples?filter.status=Rejected&sortBy=status:ASC",
         sort="labOrderId")
    call("samples search", "GET", "/samples?search=Asha")
    call("samples export", "GET", "/samples/export")

    # -- results and verification --
    call("sheet", "GET", f"/results/{a}")
    call("sheet bad", "GET", "/results/abc")
    call("sheet foreign", "GET", f"/results/{foreign_order}")
    call("results bad id and body", "PUT", "/results/abc", json={"zz": 1})
    call("results types", "PUT", f"/results/{a}", json={
        "tests": [{"testId": "x", "results": [{"paramName": "", "value": 1}]}, 4],
        "labObservations": 1})
    call("results unknown test", "PUT", f"/results/{a}", json={
        "tests": [{"testId": tsh, "results": [{"paramName": "Hb", "value": "1"}]}]})
    call("verify nothing", "PATCH", f"/results/{a}/verify")
    call("verify types", "PATCH", "/results/abc/verify", json={"testIds": [1], "zz": 1})
    call("verify unknown", "PATCH", f"/results/{a}/verify", json={"testIds": [tsh, "q"]})
    call("verify missing", "PATCH", f"/results/{a}/verify", json={"testIds": [cbc]})
    call("results save", "PUT", f"/results/{a}", json={"labObservations": " ok ", "tests": [
        {"testId": cbc, "results": [{"paramName": "Hb", "value": "7"},
                                     {"paramName": "Count", "value": "11,000"},
                                     {"paramName": "Extra", "value": "n/a"}]},
        {"testId": lft, "results": [{"paramName": "Hb", "value": ""}]}]})
    call("verify one", "PATCH", f"/results/{a}/verify", json={"testIds": [cbc]})
    call("pdf interim", "GET", f"/orders/{a}/report/pdf")
    call("send interim", "POST", f"/orders/{a}/report/send", json={"recipients": ["doctor"]})
    call("results after verify", "PUT", f"/results/{a}", json={"tests": [
        {"testId": cbc, "results": [{"paramName": "Hb", "value": "99"}]}]})
    call("verify again", "PATCH", f"/results/{a}/verify", json={"testIds": [cbc]})
    call("verify none left", "PATCH", f"/results/{a}/verify", json={})
    call("remove with results", "PUT", f"/orders/{a}", json={
        **base, "tests": [{"testId": tsh}]})
    add(engine, "notification_settings", tenantId=w.tenant, channelEnabled={
        "email": True, "sms": True, "whatsapp": True, "push": True})
    call("results second", "PUT", f"/results/{a}", json={"tests": [
        {"testId": lft, "results": [{"paramName": "Hb", "value": "14"}]}]})
    call("verify rest", "PATCH", f"/results/{a}/verify")
    call("verify all done", "PATCH", f"/results/{a}/verify")
    call("results listed", "GET", "/results")
    call("results export", "GET", "/results/export")
    call("finalised edit", "PUT", f"/orders/{a}", json={**base, "tests": [{"testId": cbc}]})
    call("finalised edit same", "PUT", f"/orders/{a}", json=base)
    call("pdf final", "GET", f"/orders/{a}/report/pdf")
    call("send both", "POST", f"/orders/{a}/report/send", json={})
    call("ack", "POST", f"/orders/{a}/acknowledge", json={"note": " seen "}, who="doctor")
    call("ack again", "POST", f"/orders/{a}/acknowledge", json={}, who="doctor")
    call("delivered", "PATCH", f"/orders/{a}/status",
         json={"status": "Delivered", "labObservations": "handed over"})
    call("send delivered", "POST", f"/orders/{a}/report/send", json={"recipients": []})
    call("outside finalised", "POST", f"/orders/{a}/external-tests", json={"testIds": [cbc]})

    # -- report files --
    for label, path in (("upload", f"/orders/{b}/report/upload"),
                        ("extract", f"/results/{b}/ai-extract")):
        call(f"{label} not multipart", "POST", path, json={})
        call(f"{label} no file", "POST", path, files={"a": (None, "b")})
        call(f"{label} text", "POST", path, files={"file": ("a.txt", b"x", "text/plain")})
        call(f"{label} empty", "POST", path, files={"file": ("a.pdf", b"", "application/pdf")})
    for label, path in (("upload", "/orders/abc/report/upload"),
                        ("extract", "/results/abc/ai-extract")):
        call(f"{label} bad id", "POST", path, files={"file": ("a.pdf", PDF, "application/pdf")})
    call("upload", "POST", f"/orders/{b}/report/upload",
         files={"file": (" r.pdf ", PDF, "application/pdf")})
    call("upload foreign", "POST", f"/orders/{foreign_order}/report/upload",
         files={"file": ("r.pdf", PDF, "application/pdf")})
    call("extract", "POST", f"/results/{b}/ai-extract",
         files={"file": ("r.png", PNG, "image/png")})
    call("extract foreign", "POST", f"/results/{foreign_order}/ai-extract",
         files={"file": ("r.png", PNG, "image/png")})

    # -- outside labs --
    d = call("order outside", "POST", "/orders", json={
        "patientId": asha, "doctorId": w.doctor,
        "tests": [{"testId": cbc}, {"testId": lft}, {"testId": tsh}], "discount": 100})["data"]["id"]
    out = f"/orders/{d}/external-tests"
    call("outside types", "POST", "/orders/abc/external-tests",
         json={"testIds": [], "externalLabName": 1})
    call("outside blank", "POST", out, json={"testIds": [" "]})
    call("outside unknown", "POST", out, json={"testIds": ["nope"]})
    call("outside", "POST", out, json={"testIds": [f" {cbc} ", cbc], "externalLabName": " SRL "})
    call("outside again", "POST", out, json={"testIds": [cbc]})
    call("outside pending results", "PUT", f"/results/{d}", json={"tests": [
        {"testId": cbc, "results": [{"paramName": "Hb", "value": "14"}]}]})
    call("revert not outside", "DELETE", f"/orders/{d}/external-report/{lft}")
    call("revert bad", "DELETE", f"/orders/abc/external-report/{'x' * 25}")
    call("revert foreign", "DELETE", f"/orders/{foreign_order}/external-report/{foreign_test}")
    call("revert", "DELETE", f"/orders/{d}/external-report/{cbc}")
    call("outside all", "POST", out, json={"testIds": [cbc, lft, tsh]})
    call("revert one", "DELETE", f"/orders/{d}/external-report/{lft}")

    imports = f"/orders/{d}/external-report"
    file = {"file": ("scan.pdf", PDF, "application/pdf")}
    call("import not multipart", "POST", imports, json={})
    call("import no file", "POST", imports, files={"testIds": (None, cbc)})
    call("import bad date", "POST", imports, files=file,
         data={"testIds": cbc, "reportDate": "5/12/2026"})
    call("import no tests", "POST", imports, files=file)
    call("import unknown", "POST", imports, files=file, data={"testIds": "nope"})
    call("import bad type", "POST", imports, data={"testIds": cbc},
         files={"file": ("a.csv", b"a,b", "text/csv")})
    call("import exe", "POST", imports, data={"testIds": cbc},
         files={"file": ("a.exe", b"MZ", "application/pdf")})
    call("import", "POST", imports, files=file, data={
        "testIds": f"{cbc}, {tsh}", "externalLabName": " Dr Lal ", "reportDate": "2026-12-05"})
    reports = call("order reports", "GET", f"/orders/{d}/external-reports")["data"]
    call("order reports foreign", "GET", f"/orders/{foreign_order}/external-reports")
    call("patient reports", "GET", f"/patients/{asha}/external-reports")
    call("patient reports bad", "GET", "/patients/abc/external-reports")
    call("patient reports foreign", "GET", f"/patients/{stranger}/external-reports")
    document = reports[0]["id"]
    link = f"/orders/{d}/external-report/link"
    call("link types", "POST", "/orders/abc/external-report/link",
         json={"documentId": 1, "testIds": "x", "reportDate": "x", "zz": 1})
    call("link foreign doc", "POST", link, json={"documentId": nothing, "testIds": [lft]})
    call("link", "POST", link, json={"documentId": document, "testIds": [lft]})
    gone = add(engine, "file_manager_files", tenantId=w.tenant, name="x.pdf",
               storagePath="/public/uploads/patients/none/x.pdf", mimeType="application/pdf", size=1)
    lost = add(engine, "patient_documents", tenantId=w.tenant, patientId=asha, fileId=gone,
               documentType="EXTERNAL_LAB_REPORT", source="PATIENT_PORTAL", title="From home",
               externalLabName="Home Lab", reportDate=date(2026, 11, 30))
    w.alias(lost, "lost document")
    cached = add(engine, "patient_documents", tenantId=w.tenant, patientId=asha, fileId=gone,
                 documentType="EXTERNAL_LAB_REPORT", source="PATIENT_PORTAL", title="Read before",
                 aiExtraction={"source": "gemini", "tests": [
                     {"testId": tsh, "testName": "TSH", "results": [
                         {"paramName": "TSH", "value": "9"}]}]})
    w.alias(cached, "cached document")
    call("link unreadable", "POST", link, json={"documentId": lost, "testIds": [lft]})
    call("link cached", "POST", link, json={"documentId": cached, "testIds": [tsh]})
    generate = f"/patients/{asha}/external-reports"
    call("generate bad", "POST", "/patients/a/external-reports/b/generate")
    call("generate missing", "POST", f"{generate}/{nothing}/generate")
    call("generate unreadable", "POST", f"{generate}/{lost}/generate")
    call("generate", "POST", f"{generate}/{document}/generate")
    call("verify outside", "PATCH", f"/results/{d}/verify", json={"testIds": [cbc, lft]})
    call("outside verified", "POST", out, json={"testIds": [cbc]})
    call("revert verified", "DELETE", f"/orders/{d}/external-report/{cbc}")
    call("import verified", "POST", imports, files=file, data={"testIds": cbc})
    call("pdf outside", "GET", f"/orders/{d}/report/pdf")

    # -- switched off --
    run_sql(engine, 'UPDATE ai_reporting_settings SET "featureToggles" = \'{"lab_extraction":'
                    ' false}\' WHERE "tenantId" = :t', t=w.tenant)
    call("extract off", "POST", f"/results/{b}/ai-extract",
         files={"file": ("r.png", PNG, "image/png")})
    call("generate off", "POST", f"{generate}/{document}/generate")

    # -- who may do what --
    for who in ("orderer", "verifier", "clerk", "nobody"):
        for name, method, path, body in (
            ("dashboard", "GET", "/dashboard", None), ("patients", "GET", "/meta/patients", None),
            ("tests", "GET", "/tests?sortBy=name:ASC", None),
            ("test create", "POST", "/tests", {}), ("orders", "GET", "/orders", None),
            ("results", "GET", "/results", None), ("save", "PUT", f"/results/{b}", {}),
            ("send", "POST", f"/orders/{b}/report/send", {}),
            ("pdf", "GET", f"/orders/{a}/report/pdf", None),
            ("ack", "POST", f"/orders/{a}/acknowledge", {}),
            ("outside", "GET", f"/orders/{d}/external-reports", None),
            ("patient", "GET", f"/patients/{asha}/external-reports", None),
            ("generate", "POST", f"{generate}/{nothing}/generate", None),
        ):
            call(f"{who} {name}", method, path, who=who, **({} if body is None else {"json": body}))

    # -- the end state --
    call("dashboard", "GET", "/dashboard")
    call("patients after", "GET", "/meta/patients")
    for name, sql in {
        "orders": 'SELECT id, status, priority, "patientId", "doctorId", "consultationId",'
                  ' "branchId", "orderDate", subtotal, discount, "totalAmount", "paymentStatus",'
                  ' "labObservations", "collectedBy", "verifiedBy", "sampleCollectedDate",'
                  ' "completedDate", "deliveredDate" FROM lab_orders WHERE "tenantId" = :t',
        "samples": 'SELECT id, barcode, "sampleType", "containerType", status, "collectionSite",'
                   ' "collectedBy", temperature, volume, "rejectionReason", "testNames",'
                   ' "patientAge" FROM lab_samples WHERE "tenantId" = :t',
        "sample timeline": 'SELECT e."sampleId", e.status, e."performedBy", e.notes FROM'
                           ' lab_sample_timeline e JOIN lab_samples s ON s.id = e."sampleId"'
                           ' WHERE s."tenantId" = :t',
        "invoices": 'SELECT notes, status::text, subtotal, discount, tax, total, "amountPaid",'
                    ' "amountDue", "paymentMethod"::text, "branchId" FROM patient_invoices'
                    ' WHERE "tenantId" = :t',
        "invoice items": 'SELECT description, qty, rate, amount, "gstPercent", "taxTreatment"::text'
                         ' FROM patient_invoice_items WHERE "tenantId" = :t',
        "notifications": 'SELECT "userId", title, message, type::text, "entityType", "entityId",'
                         ' "actionLabel", "actionUrl" FROM notifications WHERE "tenantId" = :t',
        "patient notifications": 'SELECT "patientId", title, message, type::text, "entityType",'
                                 ' "entityId", "actionLabel", "actionUrl" FROM'
                                 ' patient_notifications WHERE "tenantId" = :t',
        "communications": 'SELECT "eventId", channel::text, status::text, reason,'
                          ' "recipientMasked", "templateSource", "deliveryMode", "entityType",'
                          ' "entityId" FROM communication_logs WHERE "tenantId" = :t',
        "documents": 'SELECT d.title, d.source::text, d."labOrderId", d."externalLabName",'
                     ' d."reportDate", d."aiExtraction", f.name, f."mimeType" FROM'
                     ' patient_documents d JOIN file_manager_files f ON f.id = d."fileId"'
                     ' WHERE d."tenantId" = :t',
        "ai usage": 'SELECT "userId", feature, purpose, "sourceEntityType", "sourceEntityId",'
                    ' provider, model, operation, status, "errorCode", "fileMimeType",'
                    ' "fileSizeBytes", "totalCharge" FROM ai_usage_events WHERE "tenantId" = :t',
    }.items():
        call.table(f"table {name}", sql)
    return call.log


@pytest.fixture(scope="module")
def results(app):
    return statuses(run(TestClient(app, raise_server_exceptions=False), app.state.engine))


def test_the_catalogue_and_orders(results):
    status, body = results["test create"]
    assert (status, body["statusCode"], body["data"]["id"]) == (201, 200, "TEST-<CODE>-001")
    for step in ("tests by name", "orders all", "order get", "samples", "sheet", "dashboard",
                 "patients", "doctors", "results listed", "order reports", "patient reports",
                 "settings default", "categories", "sample types", "sample get"):
        assert results[step][0] == 200, step
    assert results["order create"][1]["data"]["totalAmount"] == 750
    assert results["results listed"][1]["data"][0]["orderTimeline"] == []
    assert results["order foreign"][0] == 404 and results["foreign test get"][0] == 404


def test_reports_and_outside_labs(results):
    assert results["pdf final"][1]["pdf"] and results["pdf interim"][1]["pdf"]
    for step in ("upload", "outside", "revert", "import", "link", "verify rest", "send both"):
        assert results[step][0] in (200, 201), step
    assert results["table communications"][1] and results["table ai usage"][1]
    assert results["table invoices"][1] and results["table patient notifications"][1]


def test_permissions(results):
    assert results["nobody orders"][0] == 403 and results["verifier orders"][0] == 403
    assert results["orderer results"][0] == 403 and results["orderer orders"][0] == 200


@pytest.mark.skipif(not os.environ.get("NEST_URL"), reason="NEST_URL not set")
def test_matches_nestjs(app, results):
    with httpx.Client(base_url=os.environ["NEST_URL"], timeout=60) as nest:
        theirs = run(nest, app.state.engine)
    difference = differences(theirs, results)
    assert not difference, difference
