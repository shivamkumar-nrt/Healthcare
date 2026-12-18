"""Procedure records, sign-offs and the sitting detail screen, alone and against NestJS.

Besides the responses, the rows each run leaves behind (records, stock, equipment,
sittings, notices, journal) are compared. Setup: see test_tax_rates.py.
"""

import os
import uuid
from datetime import UTC, datetime

import httpx
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import text

from tests import scenario
from tests.grants import grant
from tests.harness import differences
from tests.test_procedure_workflow import DAY, Rec, seed, seed_visit
from tests.test_tax_rates import app, pytestmark  # noqa: F401  (shared fixture and skip)

RECORD = "tenant:procedure.record:record"
CONSULT = "tenant:procedure.record:consultation"
WORKFLOW = [f"tenant:procedure.workflow:{a}" for a in
            ("therapist-sign-off", "floor-sign-off", "create", "update", "read")]
_STAMPS = ("at", "lockedAt", "bookedAt", "engagedAt", "checkedOutAt", "invoiceDate",
           "stockCommittedAt")


class Stamped(Rec):
    """A time of this run reads "<now>"; one shifted by a zone stays visible."""

    def _clean(self, value):
        if isinstance(value, dict):
            # The people map is keyed by user id.
            value = {self.names.get(k, k): _recent(v) if k in _STAMPS else v
                     for k, v in value.items()}
        cleaned = super()._clean(value)
        if isinstance(cleaned, list) and cleaned and isinstance(cleaned[0], dict) \
                and "engagedAt" in cleaned[0]:  # the summaries have no order of their own
            cleaned.sort(key=lambda row: row["scheduledCaseId"])
        return cleaned


def _recent(value):
    if isinstance(value, str) and value.endswith("Z"):
        moment = datetime.fromisoformat(value[:-1]).replace(tzinfo=UTC)
        if abs((datetime.now(UTC) - moment).total_seconds()) < 900:
            return "<now>"
    return value


DUMPS = {
    "records": 'SELECT "patientId", "procedureScheduledCaseId", "appointmentId", "branchId",'
               ' "recordDate", "treatingDoctorId", "performedByStaffId", "assistedByStaffId",'
               ' "procedureCategory", diagnosis, "areaTreated", "concernZones",'
               ' "patientExpectation", "treatmentsTried", "timelineDriver", "fitzpatrickType",'
               ' "glogauType", "attachedReports", "areaFindings", "screeningFlags", "preNotes",'
               ' "preFlags", "procedureDetails", "immediateResponse", "postNotes", "postFlags",'
               ' "followUpPlan", consumables, "equipmentUsed", status,'
               ' "lockedAt" IS NULL, "stockCommittedAt" IS NULL,'
               ' "updatedAt" = "createdAt", jsonb_array_length(amendments),'
               " (SELECT string_agg(k, ',' ORDER BY k) FROM jsonb_object_keys(\"signOffs\") k)"
               ' FROM procedure_records WHERE "tenantId" = :t ORDER BY "createdAt", id',
    "cases": 'SELECT status::text FROM procedure_scheduled_cases WHERE "tenantId" = :t'
             ' ORDER BY "createdAt", "scheduledTime"',
    "holds": 'SELECT "resourceType"::text, status::text, "resourceLabel", quantity,'
             ' "releaseReason" FROM procedure_resource_reservations WHERE "tenantId" = :t'
             " ORDER BY 1, 2, 3, 4, 5",
    "consumables": 'SELECT code, "stockQty", status::text FROM procedure_consumables'
                   ' WHERE "tenantId" = :t ORDER BY code',
    "stock": 'SELECT code, type::text, quantity, "previousStock", "newStock", "unitPrice",'
             ' amount, "referenceType"::text, "referenceId", "referenceCode", reason, notes,'
             ' "createdBy" FROM procedure_consumable_stock_transactions WHERE "tenantId" = :t'
             " ORDER BY code",
    "equipment": 'SELECT code, status::text FROM procedure_equipment_assets'
                 ' WHERE "tenantId" = :t ORDER BY code',
    "notices": 'SELECT u."firstName", n.title, n.message, n.type::text, n."entityType",'
               ' n."entityId", n."actionLabel", n."actionUrl" FROM notifications n'
               ' JOIN user_profiles u ON u."userId" = n."userId" WHERE n."tenantId" = :t'
               ' AND n."deletedAt" IS NULL ORDER BY n."entityType", n.title, u."firstName",'
               " n.message",
    "journal": 'SELECT action::text, "entityType" FROM activity_logs WHERE "tenantId" = :t'
               ' ORDER BY "createdAt", id',
}


def dump(engine, call, tenant, names=tuple(DUMPS), label=""):
    for name in names:
        with engine.connect() as c:
            rows = c.execute(text(DUMPS[name]), {"t": tenant}).all()
        for index, row in enumerate(rows):
            values = [v if isinstance(v, (str, dict, list, int, float, type(None))) else str(v)
                      for v in row]
            call.log.append((f"{label}{name} row {index}", 0, call._clean(values)))
        call.log.append((f"{label}{name} size", 0, len(rows)))


def staff(engine, clinic, ids):
    """A floor manager, and users holding some of the record steps only."""
    t, branch = clinic["tenant"], clinic["branch"]
    tag = uuid.uuid4().hex[:8]
    grant(engine, clinic, "director", *WORKFLOW[:2], RECORD, CONSULT, "tenant:opd.consultation:emr")
    with engine.begin() as c:
        for who, role_name, first, keys in (
                ("floor", "Floor Manager", "Fay", (WORKFLOW[1], WORKFLOW[4])),
                ("limited", "Scribe", "Lee", (*WORKFLOW, RECORD)),
                ("unstepped", "Booker", "Uma", tuple(WORKFLOW))):
            role = scenario._one(c, 'INSERT INTO roles (name, "tenantId") VALUES (:n, :t)',
                                 n=role_name, t=t)
            user = scenario._one(
                c, 'INSERT INTO users (email, password, "userType", "tenantId", "roleId")'
                   " VALUES (:e, 'unused', 'TENANT', :t, :r)",
                e=f"{who}-{tag}@example.test", t=t, r=role)
            c.execute(text('INSERT INTO user_profiles ("userId", "firstName", "lastName",'
                           ' "branchId") VALUES (:u, :f, \'Nair\', :b)'),
                      {"u": user, "f": first, "b": branch})
            c.execute(text('INSERT INTO user_branch_assignments ("tenantId", "userId",'
                           ' "branchId") VALUES (:t, :u, :b)'), {"t": t, "u": user, "b": branch})
            ids[who] = clinic["users"][who] = user
            for key in keys:
                permission = c.execute(text("SELECT id FROM permissions WHERE slug = :s"),
                                       {"s": key}).scalar_one()
                c.execute(text('INSERT INTO role_permissions ("roleId", "permissionId")'
                               " VALUES (:r, :p)"), {"r": role, "p": str(permission)})


def run(client, engine):
    clinic, ids = seed(engine)
    other, foreign = seed(engine)
    staff(engine, clinic, ids)
    staff(engine, other, foreign)
    with engine.begin() as c:  # the doctor's signature needs the consultation feature
        c.execute(text('UPDATE subscriptions SET "entitlementSnapshot" = jsonb_set('
                       ' "entitlementSnapshot", \'{featureSlugs}\', "entitlementSnapshot"->'
                       " 'featureSlugs' || '[\"opd.consultation.emr\"]'::jsonb) WHERE"
                       ' "tenantId" IN (:a, :b)'), {"a": clinic["tenant"], "b": other["tenant"]})
    seed_visit(engine, clinic, ids)
    tenant, branch = clinic["tenant"], clinic["branch"]
    nothing = str(uuid.uuid4())
    names = {v: f"<{k}>" for k, v in ids.items()}
    names.update({v: f"<foreign-{k}>" for k, v in foreign.items()})
    names.update({branch: "<main>", tenant: "<tenant>", nothing: "<nothing>",
                  clinic["users"]["director"]: "<director>", str(DAY): "<day>",
                  datetime.now(UTC).date().isoformat(): "<today>",
                  other["branch"]: "<foreign-main>"})
    with engine.connect() as c:
        for key in ("patient", "patient2"):
            number = c.execute(text('SELECT "patientNumber" FROM patients WHERE id = :i'),
                               {"i": ids[key]}).scalar_one()
            names[number] = f"<{key}-number>"
    with engine.connect() as c:  # a user without a profile is named by email
        names[c.execute(text("SELECT email FROM users WHERE id = :u"),
                        {"u": clinic["users"]["director"]}).scalar_one()] = "<director-email>"
    call = Stamped(client, "/api/v1", clinic, names=names)
    theirs = scenario.headers(other, "director")
    records = "/procedure-records"

    def sitting(step, patient, procedure, doctor, at, **extra):
        data = call(step, "POST", "/procedures/scheduled", json={
            "patientId": ids[patient], "procedureId": ids[procedure], "doctorId": ids[doctor],
            "branchId": branch, "scheduledDate": str(DAY), "scheduledTime": at,
            **extra}).get("data") or {}
        names[data.get("id") or nothing + at] = f"<{step}>"
        return data.get("id") or nothing

    def made(step, body, who="director"):
        data = call(step, "POST", records, who=who, json=body).get("data") or {}
        names[data.get("id") or nothing + step] = f"<{step}>"
        return data.get("id") or nothing

    peel = sitting("sit peel", "patient", "peel", "therapist", "09:00", roomId=ids["room"],
                   plannedEquipment=[], status="Scheduled")
    graft = sitting("sit graft", "patient", "graft", "doctor", "11:00")
    spare = sitting("sit spare", "patient2", "plain", "consultant", "15:00")
    for index, status in enumerate(("Pre-Op", "Engaged")):
        call(f"sit status {index}", "PATCH", f"/procedures/scheduled/{peel}/status",
             json={"status": status, "consentStatus": "Signed"})

    # ── Empty reads and their refusals ──────────────────────────────────────
    patient = ids["patient"]
    for step, path in (
        ("list empty", f"?patientId={patient}"), ("list none", ""), ("list bad", "?patientId=x"),
        ("list twice", f"?patientId={patient}&patientId={patient}"),
        ("list foreign", f"?patientId={foreign['patient']}"),
        ("context empty", "/booking-context"),
        ("context types", "/booking-context?patientId=1&date=soon&scheduledCaseId=2&recordId="),
        ("context extra", f"/booking-context?patientId={patient}&zz=1"),
        ("context foreign", f"/booking-context?patientId={foreign['patient']}&date={DAY}"),
        ("context nothing", f"/booking-context?patientId={patient}"),
        ("context by date", f"/booking-context?patientId={patient}&date={DAY}"),
        ("context by case", f"/booking-context?patientId={patient}&scheduledCaseId={graft}"),
        ("context other case",
         f"/booking-context?patientId={patient}&scheduledCaseId={spare}"),
        ("context no day", f"/booking-context?patientId={patient}&date=2030-01-01"),
        ("context grouped",
         f"/booking-context?patientId={ids['patient2']}&scheduledCaseId={ids['grouped']}"),
        ("context packaged",
         f"/booking-context?patientId={patient}&scheduledCaseId={ids['packaged']}"),
        ("summaries none", "/case-summaries"), ("summaries blank", "/case-summaries?caseIds="),
        ("summaries bad", "/case-summaries?caseIds=a,b"),
        ("summaries many", "/case-summaries?caseIds=" + ",".join([nothing] * 101)),
        ("summaries extra", f"/case-summaries?caseIds={peel}&zz=1"),
        ("summaries unknown", f"/case-summaries?caseIds={nothing}"),
        ("summaries bare", f"/case-summaries?caseIds={peel}, {graft}&caseIds={peel}"),
        ("by case bad", "/by-case/abc"), ("by case missing", f"/by-case/{nothing}"),
        ("by case bare", f"/by-case/{peel}"), ("by case grouped", f"/by-case/{ids['grouped']}"),
        ("by case packaged", f"/by-case/{ids['packaged']}"),
        ("get bad", "/abc"), ("get missing", f"/{nothing}"),
    ):
        call(step, "GET", records + path)
    call("by case foreign", "GET", f"{records}/by-case/{peel}", who=theirs)
    for who in ("limited",):
        north = {**scenario.headers(clinic, who), "x-active-branch-id": ids["north"]}
        call("context elsewhere", "GET",
             f"{records}/booking-context?patientId={patient}&date={DAY}", who=north)

    # ── Create ──────────────────────────────────────────────────────────────
    base = {"patientId": patient, "procedureCategory": "Chemical Peel"}
    for label, body in {
        "empty": {},
        "types": {"patientId": 1, "procedureCategory": "c" * 81, "procedureScheduledCaseId": "x",
                  "appointmentId": 2, "recordDate": "soon", "treatingDoctorId": "y",
                  "diagnosis": "d", "areaTreated": [1], "concernZones": [1] * 31,
                  "patientExpectation": "e" * 2001, "treatmentsTried": 1,
                  "timelineDriver": "t" * 301, "fitzpatrickType": "VII", "glogauType": "V",
                  "attachedReports": 1, "areaFindings": 2, "screeningFlags": [], "preNotes": 1,
                  "preFlags": "x", "procedureDetails": 1, "immediateResponse": [1],
                  "postNotes": {}, "postFlags": 3, "followUpPlan": 4, "consumables": "c",
                  "equipmentUsed": 7, "zz": 1},
        "lines": {**base, "consumables": [
            {"productName": 1, "qty": -1.5, "batchNo": "b" * 81, "expiry": "x",
             "openedById": "1", "verifiedById": 2, "consumableId": "3", "unitCost": -1,
             "extra": 1}, 5],
            "equipmentUsed": [{"equipmentId": "1"}, {"label": 2}]},
        "not lists": {**base, "consumables": {"qty": 1}, "equipmentUsed": [[]]},
        "patient": {**base, "patientId": foreign["patient"]},
        "nulls": {**base, "recordDate": None},
        "null list": {**base, "diagnosis": None},
    }.items():
        call(f"create validation {label}", "POST", records, json=body)
    call("create unstepped", "POST", records, who="unstepped", json=base)
    call("create unstepped bad", "POST", records, who="unstepped", json={})

    consultation = {
        "concernZones": ["Cheek"], "patientExpectation": "Glow", "treatmentsTried": "",
        "timelineDriver": "Wedding", "fitzpatrickType": "IV", "glogauType": "",
        "attachedReports": "cbc", "areaFindings": "mild", "screeningFlags": {"Keloid": False}}
    limited = made("limited record", {**base, **consultation, "preNotes": "kept"}, "limited")

    lines = [
        {"productName": "Gauze", "qty": 3, "consumableId": ids["gauze"], "batchNo": "B7",
         "expiry": "2030-01-01", "openedById": ids["therapist"], "unitCost": 4.5},
        {"productName": "Probe", "qty": 2, "consumableId": ids["probe"]},
        {"productName": "Serum", "qty": 1}]
    kit = [{"equipmentId": ids[k], "label": k.title()} for k in ("laser", "lamp", "broken")]
    full = made("full record", {
        **base, **consultation, "procedureScheduledCaseId": peel, "recordDate": "2026-03-04",
        "diagnosis": ["Acne"], "areaTreated": ["Face", "Neck"], "preFlags": {"Allergy": True},
        "procedureDetails": {"duration": " 25 min ", "assistedBy": ids["desk"]},
        "immediateResponse": {"Any complication": False}, "followUpPlan": "2 weeks",
        "consumables": lines, "equipmentUsed": kit,
        "treatingDoctorId": ids["doctor"]})
    dump(engine, call, tenant, ("records", "equipment", "consumables"), "draft ")

    # ── Update ──────────────────────────────────────────────────────────────
    call("update empty", "PATCH", f"{records}/{full}", json={})
    call("update same", "PATCH", f"{records}/{full}", json={
        "diagnosis": ["Acne"], "preFlags": {"Allergy": True}, "consumables": lines})
    call("update kit", "PATCH", f"{records}/{full}", json={
        "equipmentUsed": [kit[0]], "postNotes": "calm", "postFlags": {"Redness": True},
        "patientExpectation": "", "fitzpatrickType": ""})
    call("update limited", "PATCH", f"{records}/{limited}", who="limited", json={
        "areaFindings": "nope", "glogauType": "II", "fitzpatrickType": "II",
        "procedureCategory": "Laser", "appointmentId": ids["visit"]})
    call("update null", "PATCH", f"{records}/{limited}", json={"procedureCategory": None})
    call("update null lines", "PATCH", f"{records}/{limited}", json={"consumables": None})
    call("update unstepped", "PATCH", f"{records}/{full}", who="unstepped", json={})
    call("update validation", "PATCH", f"{records}/{full}",
         json={"patientId": patient, "procedureCategory": 1})
    call("update bad both", "PATCH", f"{records}/abc", json={"zz": 1})
    call("update missing", "PATCH", f"{records}/{nothing}", json={})
    call("update foreign", "PATCH", f"{records}/{full}", who=theirs, json={})

    # ── Sign-offs ───────────────────────────────────────────────────────────
    def sign(step, record, what, who="director", **kwargs):
        call(step, "POST", f"{records}/{record}/sign/{what}", who=who, **kwargs)

    sign("floor early", full, "floor-manager")
    sign("therapist", full, "therapist", who="limited")
    dump(engine, call, tenant, ("notices",), "therapist ")
    sign("floor unperformed", full, "floor-manager")
    call("add performer", "PATCH", f"{records}/{full}", json={
        "procedureDetails": {"performedBy": ids["therapist"], "duration": " 25 min "},
        "performedByStaffId": ids["therapist"]})
    sign("floor", full, "floor-manager", who="floor")
    dump(engine, call, tenant, ("notices",), "floor ")
    sign("doctor empty", full, "doctor", json={})
    sign("doctor bad", full, "doctor", json={"decision": "no", "zz": 1})
    sign("doctor bad both", "abc", "doctor", json={})
    sign("sign bad", "abc", "therapist")
    sign("sign missing", nothing, "therapist")
    call("amend draft", "POST", f"{records}/{full}/amend", json={"summary": "x"})
    sign("doctor", full, "doctor", json={"decision": "approved"})
    dump(engine, call, tenant, label="locked ")
    sign("locked therapist", full, "therapist")
    sign("locked doctor", full, "doctor", json={"decision": "approved"})
    call("locked update", "PATCH", f"{records}/{full}", json={})
    for label, body in {"empty": {}, "long": {"summary": "s" * 501}, "extra":
                        {"summary": "ok", "zz": 1}}.items():
        call(f"amend validation {label}", "POST", f"{records}/{full}/amend", json=body)
    call("amend bad", "POST", f"{records}/abc/amend", json={})
    call("amend missing", "POST", f"{records}/{nothing}/amend", json={"summary": "x"})
    call("amend", "POST", f"{records}/{full}/amend", who="limited",
         json={"summary": "Dose corrected"})

    # A stock shortfall undoes the last signature.
    short = made("short record", {
        "patientId": patient, "procedureCategory": "Intralesional Injection",
        "procedureScheduledCaseId": graft, "equipmentUsed": [kit[1]],
        "consumables": [{"productName": "Gauze", "qty": 2, "consumableId": ids["gauze"]},
                        {"productName": "Empty", "qty": 1, "consumableId": ids["empty"]}],
        "procedureDetails": {"performedBy": "outside help"}})
    sign("short doctor skip", short, "doctor", json={"decision": "not_required"})
    sign("short therapist", short, "therapist")
    sign("short doctor", short, "doctor", json={"decision": "approved"})
    sign("short floor", short, "floor-manager")
    dump(engine, call, tenant, ("records", "consumables", "cases"), "short ")
    call("short gone", "PATCH", f"{records}/{short}",
         json={"consumables": [{"productName": "Theirs", "qty": 1,
                                "consumableId": foreign["gauze"]}],
               "immediateResponse": {"Any complication": True}})
    sign("short floor gone", short, "floor-manager")
    call("short fixed", "PATCH", f"{records}/{short}", json={"consumables": []})
    sign("short floor again", short, "floor-manager")

    plain = made("plain record", {
        "patientId": patient, "procedureCategory": "Laser",
        "procedureDetails": {"performedBy": ids["doctor"]},
        "immediateResponse": {"Any complication": True}})
    sign("plain complicated", plain, "doctor", json={"decision": "not_required"})
    call("plain calm", "PATCH", f"{records}/{plain}", json={"immediateResponse": {}})
    sign("plain doctor", plain, "doctor", json={"decision": "not_required"})
    sign("plain floor", plain, "floor-manager")
    sign("plain therapist", plain, "therapist")

    # A record linked to nothing takes the writer's active branch, inside their scope only.
    for step, value in (("own branch", branch), ("north branch", ids["north"]),
                        ("foreign branch", other["branch"]), ("junk branch", "junk")):
        made(f"header {step}", {**base, "recordDate": "2026-02-02T10:00:00Z"},
             {**scenario.headers(clinic, "limited"), "x-active-branch-id": value})

    # ── Reads afterwards ────────────────────────────────────────────────────
    again = made("redo record", {**base, "procedureScheduledCaseId": peel})
    for step, path in (
        ("list", f"?patientId={patient}"), ("get", f"/{full}"), ("get short", f"/{short}"),
        ("by case", f"/by-case/{peel}"), ("by case short", f"/by-case/{graft}"),
        ("summaries", f"/case-summaries?caseIds={peel},{graft},{spare},{ids['grouped']}"),
        ("context claimed", f"/booking-context?patientId={patient}&date={DAY}"),
        ("context own", f"/booking-context?patientId={patient}&date={DAY}&recordId={full}"),
    ):
        call(step, "GET", records + path)
    call("get foreign", "GET", f"{records}/{again}", who=theirs)
    call("summaries north", "GET", f"{records}/case-summaries?caseIds={peel}",
         who={**scenario.headers(clinic, "director"), "x-active-branch-id": ids["north"]})

    for step, method, path in (
        ("list", "GET", "?patientId=x"), ("context", "GET", "/booking-context"),
        ("summaries", "GET", "/case-summaries"), ("by case", "GET", "/by-case/abc"),
        ("get", "GET", "/abc"), ("create", "POST", ""), ("update", "PATCH", "/abc"),
        ("therapist", "POST", "/abc/sign/therapist"),
        ("floor", "POST", "/abc/sign/floor-manager"), ("doctor", "POST", "/abc/sign/doctor"),
        ("amend", "POST", "/abc/amend"),
    ):
        call(f"needs permission {step}", method, records + path, who="nobody")

    dump(engine, call, tenant)
    return call.log


@pytest.fixture(scope="module")
def results(app):  # noqa: F811
    log = run(TestClient(app, raise_server_exceptions=False), app.state.engine)
    return {step: (status, body) for step, status, body in log}


def test_procedure_record(results):
    for step in ("list", "list empty", "context by date", "context by case", "context grouped",
                 "context packaged", "summaries bare", "summaries", "by case", "by case bare",
                 "get", "update same", "update kit", "update limited"):
        assert results[step][0] == 200, (step, results[step])
    for step in ("limited record", "full record", "short record", "plain record", "therapist",
                 "floor", "doctor", "amend", "short floor again", "plain therapist"):
        assert results[step][0] == 201, (step, results[step])
    assert results["get"][1]["data"]["status"] == "locked"
    assert results["get foreign"][0] == 404
    assert results["needs permission list"][0] == 403


@pytest.mark.skipif(not os.environ.get("NEST_URL"), reason="NEST_URL not set")
def test_same_responses_as_nestjs(app, results):  # noqa: F811
    with httpx.Client(base_url=os.environ["NEST_URL"], timeout=30) as client:
        theirs = run(client, app.state.engine)
    report = differences(theirs, results)
    assert not report, report
