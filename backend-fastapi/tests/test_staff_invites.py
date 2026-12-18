"""Staff invites and self-onboarding, alone and against NestJS. Setup: see test_tax_rates.py.

argon2-cffi is not installed here, so the hash is stubbed on our side. No e-mail
leaves: ROOT_DOMAIN is unset, so no link is built. The link's token is only ever
e-mailed, so the test plants a token hash of its own.

Uploads that would succeed are never sent to NestJS (it would write inside its
own folder); only refused ones are compared."""

import hashlib
import random
import uuid

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import text

from app.modules.staff_invites.service import staff_invites_members_service as members
from tests.harness import director_clinic
from tests.test_tax_rates import app, pytestmark  # noqa: F401
from tests.util_d import Rec, assert_same_as_nest, both, member, one, run_sql

PLAN = ("administration.staff.profile", "administration.staff", "administration.settings", "operations.scheduling")
PNG = b"\x89PNG\r\n\x1a\n" + b"0" * 32
_TIMES = ("inviteExpiresAt", "expiresAt", "onboardingReviewedAt", "declarationSignedAt",
          "dataUseAcknowledgedAt", "uploadedAt", "lastSeenAt")


class Calls(Rec):
    def _clean(self, value):
        if isinstance(value, dict):
            value = {k: "<time>" if k in _TIMES and v not in (None, {}) else v
                     for k, v in value.items()}
            if str(value.get("emailError")).startswith("The mail server did not send it"):
                value["emailError"] = "<mail server refused>"  # the reason is the client's own
        return super()._clean(value)


def setup(engine):
    clinic = director_clinic(engine, "staff", ("create", "update", "read"), PLAN)
    other = director_clinic(engine, "staff", ("create", "update", "read"), PLAN)
    t, branch = clinic["tenant"], clinic["branch"]

    def role(name, tenant=t):
        return one(engine, 'INSERT INTO roles (name, "tenantId") VALUES (:n, :t)', n=name, t=tenant)

    ids = {"tenant": t, "branch": branch,
           "annex": one(engine, 'INSERT INTO branches ("tenantId", name, code) VALUES'
                                " (:t, 'Annex', :c)", t=t, c=uuid.uuid4().hex[:8]),
           "nurse": role("Nurse"), "doctor": role("Doctor"), "desk": role("Front Desk"),
           "foreignRole": role("Nurse", other["tenant"]),
           "dept": one(engine, 'INSERT INTO departments ("tenantId", name) VALUES'
                               " (:t, 'Skin')", t=t),
           "closed": one(engine, 'INSERT INTO departments ("tenantId", name, "isActive") VALUES'
                                 " (:t, 'Old', false)", t=t),
           "tax": one(engine, 'INSERT INTO tax_rates ("tenantId", name, "ratePercent") VALUES'
                              " (:t, 'GST 18', 18)", t=t)}
    with engine.connect() as c:
        ids["director"] = str(c.execute(
            text('SELECT "roleId" FROM users WHERE id = :u'),
            {"u": clinic["users"]["director"]}).scalar())
    member(engine, clinic, "manager", "Manager", branch,
           ("tenant:staff:create", "tenant:staff:update"), first="Mona")
    member(engine, clinic, "helper", "Helper", branch)
    return clinic, other, ids


def run(client, engine):
    clinic, other, ids = setup(engine)
    t, branch = clinic["tenant"], ids["branch"]
    suffix = uuid.uuid4().hex[:8]
    mail = {key: f"{key}-{suffix}@example.com" for key in ("nina", "dev", "renamed", "gone")}
    names = {ids[k]: f"<{k}>" for k in ids}
    names |= {value: f"<{key}-mail>" for key, value in mail.items()}
    names["Clinic " + clinic["slug"].removeprefix("clinic-")] = "<clinic>"
    names[clinic["slug"]] = "<slug>"

    staff = Calls(client, "/api/v1/users", clinic, names=names)
    public = Calls(client, "/api/v1/staff-onboarding", clinic, names=names)
    public.log = staff.log
    address = f"10.{random.randrange(250)}.{random.randrange(250)}.{random.randrange(250)}"
    anon = {"x-tenant-subdomain": clinic["slug"], "x-forwarded-for": address}

    def post(step, path, body, headers=anon):
        return public(step, "POST", path, who=headers, json=body)

    def token_for(user_id):
        token = uuid.uuid4().hex + uuid.uuid4().hex[:10]
        run_sql(engine, 'UPDATE staff_invites SET "tokenHash" = :h WHERE "userId" = :u'
                        ' AND "usedAt" IS NULL AND "revokedAt" IS NULL',
                h=hashlib.sha256(token.encode()).hexdigest(), u=user_id)
        return token

    base = {"fullName": "  Nina   Rose Paul ", "email": mail["nina"].upper(),
            "roleId": ids["nurse"], "primaryBranchId": branch, "designation": " Sister "}

    # --- invite ---
    for label, body in {
        "empty": {},
        "types": {"fullName": "a", "email": "x", "roleId": "1", "primaryBranchId": 2,
                  "designation": "d" * 121, "departmentId": "z", "extra": 1},
        "bad role": {**base, "roleId": str(uuid.uuid4())},
        "foreign role": {**base, "roleId": ids["foreignRole"]},
        "bad department": {**base, "departmentId": str(uuid.uuid4())},
        "closed department": {**base, "departmentId": ids["closed"]},
        "foreign branch": {**base, "primaryBranchId": other["branch"]},
    }.items():
        staff(f"invite {label}", "POST", "/invite", json=body)
    staff("invite no permission", "POST", "/invite", who="helper", json=base)
    staff("invite director by manager", "POST", "/invite", who="manager",
          json={**base, "roleId": ids["director"]})
    nina = staff("invite", "POST", "/invite", json=base)["data"]["user"]["id"]
    staff.ids["nina"] = nina
    staff("invite duplicate", "POST", "/invite", json=base)
    dev = staff("invite doctor", "POST", "/invite", who="manager", json={
        "fullName": "Dev Shah", "email": mail["dev"], "roleId": ids["doctor"],
        "primaryBranchId": branch, "departmentId": None, "designation": "Consultant"})["data"]["user"]["id"]
    staff.ids["dev"] = dev
    gone = staff("invite third", "POST", "/invite", json={
        **base, "email": mail["gone"], "fullName": "Gone Girl"})["data"]["user"]["id"]
    staff.ids["gone"] = gone
    public.ids = staff.ids

    # --- resend ---
    staff("resend bad id", "POST", "/abc/invite/resend")
    staff("resend unknown", "POST", f"/{uuid.uuid4()}/invite/resend")
    staff("resend foreign", "POST", f"/{other['users']['director']}/invite/resend")
    staff("resend not invited", "POST", f"/{clinic['users']['helper']}/invite/resend")
    staff("resend no permission", "POST", f"/{nina}/invite/resend", who="helper")
    staff("resend", "POST", f"/{nina}/invite/resend")

    # --- update invite ---
    staff("update bad both", "PUT", "/abc/invite", json={})
    staff("update bad id", "PUT", "/abc/invite", json=base)
    staff("update unknown", "PUT", f"/{uuid.uuid4()}/invite", json=base)
    staff("update not invited", "PUT", f"/{clinic['users']['helper']}/invite", json=base)
    staff("update no permission", "PUT", f"/{nina}/invite", who="helper", json=base)
    staff("update duplicate email", "PUT", f"/{nina}/invite", json={**base, "email": mail["dev"]})
    staff("update role by manager", "PUT", f"/{nina}/invite", who="manager",
          json={**base, "roleId": ids["desk"]})
    staff("update same", "PUT", f"/{nina}/invite", json=base)
    staff("update changed", "PUT", f"/{nina}/invite", json={
        **base, "email": mail["renamed"], "fullName": "Nina Paul", "roleId": ids["desk"],
        "designation": "", "primaryBranchId": ids["annex"], "departmentId": ids["dept"]})
    staff("update clear department", "PUT", f"/{nina}/invite", json={
        **base, "email": mail["renamed"], "departmentId": None})

    # --- session ---
    token = token_for(nina)
    post("session empty", "/session", {})
    post("session short", "/session", {"token": "short", "x": 1})
    post("session unknown", "/session", {"token": "u" * 40})
    post("session other clinic", "/session", {"token": token},
         {**anon, "x-tenant-subdomain": other["slug"]})
    post("session", "/session", {"token": token})

    # --- save ---
    for label, body in {
        "empty": {},
        "types": {"token": token, "fullName": "a", "phoneNumber": "12", "departmentId": "x",
                  "specialization": 5, "emergencyContactName": "n" * 121,
                  "emergencyContactPhone": 3, "staffOnboarding": 5, "roleId": "x"},
        "nested": {"token": token, "staffOnboarding": {
            "gender": "x", "dateOfBirth": "yesterday", "reportsToUserId": "1", "extra": 1,
            "councilRegistrations": [{"councilName": "M", "registeredSince": 1.5}],
            "qualifications": [{"kind": "x", "title": "", "year": 1800}],
            "memberships": "none", "deviceCompetencies": [1, "a" * 121],
            "recurringDaysOff": "Sunday", "leaveNoticeDays": -1,
            "consultationTypes": [{"name": "", "duration": 0, "amount": "x",
                                   "durationUnit": "days", "taxRateId": "t"}],
            "slotRules": [{"ruleKey": "x", "numericValue": -1, "unit": "y"}],
            "profileLinks": [{"site": "x", "url": "ftp://x"}],
            "consents": [{"consentKey": "x", "isGranted": "yes"}],
            "onboardingStatus": "x", "declarationSigned": 1}},
        "schedule shape": {"token": token, "staffOnboarding": {"schedule": {
            "slotMinutes": 1, "days": [{"day": "Funday", "isWorking": "y",
                                        "sessions": [{"startTime": "9", "endTime": "25:00",
                                                      "type": "x"}],
                                        "breaks": [{"startTime": "a", "endTime": "10:00"}]}]}}},
        "bad department": {"token": token, "departmentId": str(uuid.uuid4())},
        "bad manager": {"token": token,
                        "staffOnboarding": {"reportsToUserId": other["users"]["director"]}},
        "bad tax": {"token": token, "staffOnboarding": {"consultationTypes": [
            {"name": "A", "duration": 10, "amount": "5", "taxRateId": str(uuid.uuid4())}]}},
    }.items():
        post(f"save {label}", "/save", body)
    post("save blank", "/save", {"token": token})

    manager_id = clinic["users"]["manager"]
    full = {
        "token": token, "fullName": "Nina R Paul", "phoneNumber": "98765 43210",
        "departmentId": ids["dept"], "specialization": " Dressing ",
        "emergencyContactName": " Om ", "emergencyContactPhone": "91 9876543210",
        "emergencyContactRelation": "Brother",
        "staffOnboarding": {
            "gender": "female", "dateOfBirth": "1990-02-03", "displayName": " Nina ",
            "staffCategory": "nurse", "reportsToUserId": manager_id, "employeeCode": "HACK-1",
            "dateOfJoining": "2020-01-01", "onboardingStatus": "verified",
            "employmentType": "full_time", "indemnityInsurer": " Acme ",
            "indemnityValidTill": "2030-01-01", "deviceCompetencies": [" laser ", "laser", ""],
            "acceptingOnlineBookings": False, "leaveNoticeDays": 7, "uiLanguage": "en",
            "yearsInPractice": 1, "profileSummary": " Kind ",
            "conditionsTreated": ["acne"], "consultationLanguages": ["Hindi", "Marathi"],
            "councilRegistrations": [{"councilName": " MNC ", "registrationNumber": " R1 ",
                                      "registeredSince": 2015, "validTill": "2031-05-05"}],
            "qualifications": [{"kind": "highest", "title": " BSc ", "institution": "",
                                "year": 2012}],
            "memberships": [{"body": "INC", "membershipNumber": "7"}],
            "profileLinks": [{"site": "linkedin", "url": "https://www.linkedin.com/in/x"}],
            "consultationTypes": [
                {"name": "Free", "duration": 10, "amount": "0"},
                {"name": "Paid", "duration": 1, "durationUnit": "hours", "amount": "350.5",
                 "taxRateId": ids["tax"]}],
            "slotRules": [{"ruleKey": "walk_ins", "textValue": " yes "},
                          {"ruleKey": "minimum_notice", "numericValue": 2, "unit": "hours"}],
            "consents": [{"consentKey": "gender", "isGranted": True},
                         {"consentKey": "branch", "isGranted": False}],
            "declarationSigned": True, "declarationSignedName": " Nina ",
            "dataUseAcknowledged": True}}
    post("save full", "/save", full)
    post("save again", "/save", {"token": token, "phoneNumber": None, "staffOnboarding": {
        "consents": [{"consentKey": "gender", "isGranted": False},
                     {"consentKey": "branch", "isGranted": False}],
        "memberships": [], "declarationSigned": False}})
    run_sql(engine, 'INSERT INTO booking_slot_rules ("tenantId", "ruleKey", "numericValue",'
                    ' "isLocked") VALUES (:t, \'patients_per_slot\', 2, true)', t=t)
    post("save locked rule", "/save", {"token": token, "staffOnboarding": {
        "slotRules": [{"ruleKey": "patients_per_slot", "numericValue": 5}]}})

    # --- schedule (the doctor) ---
    doctor_token = token_for(dev)

    def week(*days, **extra):
        return {"token": doctor_token, "staffOnboarding": {"schedule": {
            "slotMinutes": 30, "patientsPerSlot": 2, "days": list(days), **extra}}}

    def day(name, sessions, breaks=(), working=True, **extra):
        return {"day": name, "isWorking": working, "breaks": list(breaks), **extra,
                "sessions": [{"startTime": a, "endTime": b, **({"type": c} if c else {})}
                             for a, b, c in sessions]}

    morning = ("09:00", "12:00", "Both")
    for label, body in {
        "twice": week(day("Monday", [morning]), day("Monday", [morning])),
        "backwards": week(day("Monday", [("12:00", "09:00", None)])),
        "too short": week(day("Monday", [("09:00", "09:10", None)])),
        "overlap": week(day("Monday", [morning, ("11:00", "14:00", None)])),
        "break backwards": week(day("Monday", [morning], [{"startTime": "11:00",
                                                           "endTime": "10:00"}])),
        "breaks overlap": week(day("Monday", [morning], [
            {"startTime": "10:00", "endTime": "10:30"},
            {"startTime": "10:15", "endTime": "10:45"}])),
        "break outside": week(day("Monday", [morning], [{"startTime": "12:00",
                                                         "endTime": "12:30"}])),
        "other branch": week(day("Monday", [morning]), branchId=ids["annex"]),
    }.items():
        post(f"schedule {label}", "/save", body)
    week_body = week(
        day("Monday", [("17:00", "19:00", "Procedure"), morning],
            [{"startTime": "10:00", "endTime": "10:30", "note": " tea "}]),
        day("Friday", [("09:00", "11:00", None)], frequency="alternate"),
        day("Sunday", [], working=False))
    post("schedule without department", "/save", week_body)
    post("submit doctor incomplete", "/submit", {**week_body, "password": "Str0ng!pass"})
    post("schedule with department", "/save", {**week_body, "departmentId": ids["dept"]})
    post("schedule replaced", "/save", week(day("Tuesday", [("09:00", "10:00", "OPD")])))
    post("schedule cleared", "/save", week(day("Monday", [], working=False)))
    post("schedule again", "/save", week_body)

    # --- submit ---
    post("submit empty", "/submit", {})
    post("submit short password", "/submit", {"token": token, "password": "short"})
    post("submit no password", "/submit", {"token": token})
    post("submit weak password", "/submit", {"token": token, "password": "alllowercase"})
    post("submit doctor without password", "/submit", {"token": doctor_token})
    post("submit", "/submit", {**full, "password": "Str0ng!pass"})
    post("submit spent", "/submit", {"token": token, "password": "Str0ng!pass"})
    post("session spent", "/session", {"token": token})
    post("submit doctor", "/submit", {
        "token": doctor_token, "password": "Str0ng!pass", "specialization": "Derm",
        "departmentId": ids["dept"], "staffOnboarding": {
            "staffCategory": "dermatologist", "yearsInPractice": 4,
            "councilRegistrations": [{"councilName": "MMC", "registrationNumber": "77"}],
            "qualifications": [{"kind": "postgraduate", "title": "MD"},
                               {"kind": "undergraduate", "title": "MBBS"}]}})

    # --- review ---
    for action in ("approve", "request-correction", "reject"):
        note = {} if action == "approve" else {"json": {"note": "Fix the photo"}}
        staff(f"{action} bad id", "POST", f"/abc/onboarding/{action}", **note)
        staff(f"{action} unknown", "POST", f"/{uuid.uuid4()}/onboarding/{action}", **note)
        staff(f"{action} not submitted", "POST", f"/{gone}/onboarding/{action}", **note)
        staff(f"{action} no permission", "POST", f"/{nina}/onboarding/{action}", who="helper",
              **note)
    for action in ("request-correction", "reject"):
        for label, body in {"empty": {}, "types": {"note": 1, "x": 2},
                            "short": {"note": "no"}, "blank": {"note": "     "}}.items():
            staff(f"{action} {label}", "POST", f"/{nina}/onboarding/{action}", json=body)
    staff("update submitted", "PUT", f"/{nina}/invite", json=base)
    staff("approve", "POST", f"/{dev}/onboarding/approve", who="manager")
    staff("approve twice", "POST", f"/{dev}/onboarding/approve")
    staff("request-correction", "POST", f"/{nina}/onboarding/request-correction",
          json={"note": "  Add your photo  "})
    again = token_for(nina)
    post("session after correction", "/session", {"token": again})
    post("resubmit without password", "/submit", {"token": again})
    staff("reject", "POST", f"/{nina}/onboarding/reject", json={"note": "Not joining"})
    post("session after reject", "/session", {"token": again})

    # --- documents (the third member, still invited) ---
    papers = token_for(gone)
    post("documents empty", "/documents/list", {"token": papers})
    post("documents bad token", "/documents/list", {"token": "u" * 40})
    post("documents list invalid", "/documents/list", {})
    rows = []
    for kind, count in (("government_photo_id", 1), ("degree_certificate", 10)):
        for number in range(count):
            file_id = one(engine, 'INSERT INTO file_manager_files ("tenantId", name,'
                                  ' "storagePath", "mimeType", size) VALUES (:t, :n, :p,'
                                  " 'application/pdf', 100)", t=t, n=f"{kind}-{number}.pdf",
                          p=f"/private/staff-documents/{gone}/missing-{kind}-{number}.pdf")
            rows.append(one(engine, 'INSERT INTO staff_documents ("tenantId", "userId", kind,'
                                    ' "fileId", "createdAt") VALUES (:t, :u, :k, :f,'
                                    " timestamp '2026-01-01' + make_interval(secs => :s))",
                            t=t, u=gone, k=kind, f=file_id, s=len(rows)))
    staff.ids |= {f"doc{i}": value for i, value in enumerate(rows)}
    post("documents list", "/documents/list", {"token": papers})
    for route in ("file", "delete"):
        post(f"document {route} invalid", f"/documents/{route}", {})
        post(f"document {route} bad token", f"/documents/{route}",
             {"token": "u" * 40, "documentId": rows[0]})
        post(f"document {route} unknown", f"/documents/{route}",
             {"token": papers, "documentId": str(uuid.uuid4())})
    post("document file missing on disk", "/documents/file",
         {"token": papers, "documentId": rows[0]})
    post("document delete", "/documents/delete", {"token": papers, "documentId": rows[0]})
    post("documents after delete", "/documents/list", {"token": papers})

    def upload(step, kind, name, data, mime, token=papers):
        fields = {"token": (None, token), "kind": (None, kind)}
        if data is not None:
            fields["file"] = (name, data, mime)
        public(f"upload {step}", "POST", "/documents/upload", who=anon, files=fields)

    post("upload not multipart", "/documents/upload", {"token": papers})
    upload("no file", "government_photo_id", "", None, "")
    upload("bad token", "government_photo_id", "a.png", PNG, "image/png", "u" * 40)
    upload("unknown kind", "passport", "a.png", PNG, "image/png")
    upload("empty", "government_photo_id", "a.png", b"", "image/png")
    upload("executable", "government_photo_id", "a.exe", PNG, "image/png")
    upload("extension", "government_photo_id", "a.zip", PNG, "image/png")
    upload("mime", "government_photo_id", "a.png", PNG, "application/zip")
    upload("text file", "government_photo_id", "a.txt", b"hi", "text/plain")
    upload("image only", "digital_signature", "a.pdf", b"%PDF", "application/pdf")
    upload("over five", "profile_photograph", "a.png", b"0" * (5 * 1024 * 1024 + 1), "image/png")
    upload("over ten", "government_photo_id", "a.pdf", b"0" * (10 * 1024 * 1024 + 1),
           "application/pdf")
    upload("too many", "degree_certificate", "a.png", PNG, "image/png")

    # --- side effects ---
    who = 'SELECT id FROM users WHERE "tenantId" = :t'
    staff.rows(engine, "users", 'SELECT u.email, u."isActive", r.name, p."firstName",'
               ' p."lastName", p."onboardingStatus", p."employeeCode", p."designation",'
               ' p."jobRole", p."department", p."phoneNumber", p."consultationFee"::text,'
               ' p."feeGstPercent"::text, p."licenseNo", p."qualification", p."experience",'
               ' p."onboardingReviewOutcome", p."onboardingReviewNote",'
               ' p."onboardingReviewedByName", p."deviceCompetencies"::text FROM users u'
               ' JOIN user_profiles p ON p."userId" = u.id JOIN roles r ON r.id = u."roleId"'
               f' WHERE u.id IN ({who}) AND p."employeeCode" IS NOT NULL'
               ' ORDER BY p."employeeCode"', t=t)
    staff.rows(engine, "invites", 'SELECT p."firstName", i."usedAt" IS NOT NULL,'
               ' i."revokedAt" IS NOT NULL, i."createdByUserId" IS NOT NULL FROM staff_invites i'
               ' JOIN user_profiles p ON p."userId" = i."userId" WHERE i."tenantId" = :t'
               ' ORDER BY i."createdAt"', t=t)
    staff.rows(engine, "branch assignments", 'SELECT p."firstName", b.name, a."isPrimary" FROM'
               ' user_branch_assignments a JOIN branches b ON b.id = a."branchId" JOIN'
               ' user_profiles p ON p."userId" = a."userId" WHERE a."tenantId" = :t'
               ' ORDER BY 1, 2', t=t)
    staff.rows(engine, "schedules", 'SELECT s."isArchived", d.name, x.day, x."startTime",'
               ' x."endTime", x.type, x."slotDuration", x."maxPatientsPerSlot", x.frequency,'
               ' x."sortOrder", b.type, b.note FROM schedules s JOIN departments d ON'
               ' d.id = s."departmentId" LEFT JOIN schedule_sessions x ON x."scheduleId" = s.id'
               ' LEFT JOIN schedule_session_breaks b ON b."sessionId" = x.id WHERE'
               ' s."tenantId" = :t ORDER BY x."sortOrder", b."sortOrder"', t=t)
    staff.rows(engine, "consent events", 'SELECT "consentKey", "isGranted" FROM'
               ' staff_consent_events WHERE "tenantId" = :t ORDER BY "createdAt", 1', t=t)
    staff.rows(engine, "journal", 'SELECT "actorNamespace", action::text, "entityType",'
               ' "oldData", "newData" FROM activity_logs WHERE "tenantId" = :t'
               ' ORDER BY "createdAt", "entityType", action', t=t)
    staff.rows(engine, "notices", 'SELECT n."entityType", n.title, n.message, n.type::text,'
               ' n."actionUrl" IS NOT NULL, p."firstName" FROM notifications n JOIN'
               ' user_profiles p ON p."userId" = n."userId" WHERE n."tenantId" = :t'
               ' ORDER BY 1, 3, 6', t=t)
    staff.rows(engine, "documents", 'SELECT kind, count(*) FROM staff_documents WHERE'
               ' "tenantId" = :t GROUP BY kind ORDER BY kind', t=t)

    # --- the link routes' own limit: ten submits in a quarter of an hour ---
    for _ in range(3):
        post("submit limit", "/submit", {})
    return staff.log


@pytest.fixture(scope="module")
def results(app):
    with pytest.MonkeyPatch.context() as patch:
        patch.setattr(members, "hash_password", lambda value: "stub-hash")
        patch.delenv("ROOT_DOMAIN", raising=False)
        patch.delenv("NEXT_PUBLIC_ROOT_DOMAIN", raising=False)
        return both(app, run)


def test_scenario(results):
    expect = {
        "invite": 201, "invite doctor": 201, "resend": 201, "update same": 200,
        "update changed": 200, "session": 200, "save blank": 200, "save full": 200,
        "save again": 200, "schedule with department": 200, "schedule again": 200,
        "submit": 200, "submit doctor": 200, "approve": 201, "request-correction": 201,
        "session after correction": 200, "resubmit without password": 200, "reject": 201,
        "documents list": 200, "document delete": 200,
    }
    assert {step: results[step][0] for step in expect} == expect, \
        {step: results[step] for step in expect if results[step][0] != expect[step]}
    assert results["invite director by manager"][0] == 403
    assert results["submit limit"][0] == 429


def test_same_as_nest(app, results):
    assert_same_as_nest(app, run, results)


def test_uploads(app, tmp_path):
    """Stored, served, replaced and removed. FastAPI only."""
    with pytest.MonkeyPatch.context() as patch:
        patch.setattr(members, "hash_password", lambda value: "stub-hash")
        patch.setenv("PRIVATE_STORAGE_DIR", str(tmp_path))
        engine = app.state.engine
        client = TestClient(app, raise_server_exceptions=False)
        clinic, _, ids = setup(engine)
        staff = Calls(client, "/api/v1/users", clinic)
        user = staff("invite", "POST", "/invite", json={
            "fullName": "Up Loader", "email": f"up-{uuid.uuid4().hex[:8]}@example.com",
            "roleId": ids["nurse"], "primaryBranchId": ids["branch"]})["data"]["user"]["id"]
        token = uuid.uuid4().hex * 2
        run_sql(engine, 'UPDATE staff_invites SET "tokenHash" = :h WHERE "userId" = :u',
                h=hashlib.sha256(token.encode()).hexdigest(), u=user)
        anon = {"x-tenant-subdomain": clinic["slug"], "x-forwarded-for": "10.9.9.9"}
        url = "/api/v1/staff-onboarding/documents"

        def upload(kind, name, data, mime):
            answer = client.post(f"{url}/upload", headers=anon, data={"token": token, "kind": kind},
                                 files={"file": (name, data, mime)})
            assert answer.status_code == 200, answer.text
            return answer.json()["data"]

        def files():
            return [p for p in tmp_path.rglob("*") if p.is_file()]

        first = upload("government_photo_id", "my id.png", PNG, "image/png")
        assert (first["fileName"], first["size"], first["isVerified"]) == ("my id.png", len(PNG),
                                                                          False)
        second = upload("government_photo_id", "new.png", PNG + b"1", "image/png")
        assert len(files()) == 1
        upload("degree_certificate", "a.pdf", b"%PDF-a", "application/pdf")
        upload("degree_certificate", "b.pdf", b"%PDF-bb", "application/pdf")
        listed = client.post(f"{url}/list", headers=anon, json={"token": token}).json()["data"]
        assert [d["fileName"] for d in listed] == ["new.png", "a.pdf", "b.pdf"]
        opened = client.post(f"{url}/file", headers=anon,
                             json={"token": token, "documentId": second["id"]})
        assert opened.status_code == 200 and opened.content == PNG + b"1"
        assert opened.headers["content-type"] == "image/png"
        assert opened.headers["cache-control"] == "private, no-store"
        assert opened.headers["content-disposition"] == 'inline; filename="new.png"'
        gone = client.post(f"{url}/delete", headers=anon,
                           json={"token": token, "documentId": second["id"]})
        assert gone.json()["data"] == {"id": second["id"]}
        assert len(files()) == 2
