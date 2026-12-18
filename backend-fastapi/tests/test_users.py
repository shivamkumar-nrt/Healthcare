"""Staff administration, alone and against NestJS. Setup: see test_auth.py.

No step makes NestJS write a file (it would land in its own checkout): against it
documents are only listed, refused and removed from seeded rows. A real upload,
download and delete run on FastAPI alone.
"""

import json
import os
import uuid
from datetime import datetime

import httpx
import jwt
import pytest
from fastapi.testclient import TestClient

from tests import scenario
from tests.harness import differences
from tests.test_auth import Run, environment, sink  # noqa: F401  (shared fixtures)
from tests.test_onboarding import seed_permissions
from tests.test_tax_rates import app  # noqa: F401

pytestmark = pytest.mark.skipif(
    not (os.environ.get("TEST_DATABASE_URL") and os.environ.get("TEST_RSA_KEY")),
    reason="TEST_DATABASE_URL and TEST_RSA_KEY not set",
)

BASE = "/api/v1/users"
PASSWORD = "Passw0rd!x"
PNG = b"\x89PNG\r\n\x1a\n" + b"0" * 64


class Staff(Run):
    def clean(self, value, key=""):
        return super().clean(str(value) if isinstance(value, uuid.UUID) else value, key)

    def call(self, step, method, path="", who="director", headers=None, **kwargs):
        sent = {"x-forwarded-for": f"{self.tag}-{step}", "user-agent": "Mozilla/5.0 (Windows)"
                " Chrome/120.0"}
        if who:
            sent.update(self.auth(who))
        sent.update(headers or {})
        response = self.client.request(method, BASE + path, headers=sent, **kwargs)
        body = response.json()
        step = self.clean(step)  # a query string in a step name carries this run's ids
        assert step not in [s for s, *_ in self.log], step
        self.log.append((step, response.status_code, self.clean(body)))
        return body.get("data")

    def auth(self, who):
        user, clinic = self.people[who]
        payload = {"sub": user, "tenantId": clinic["id"], "type": "TENANT",
                   "email": "x@example.test", "exp": datetime.now().timestamp() + 600}
        return {"Authorization": f"Bearer {jwt.encode(payload, scenario.SECRET, 'HS256')}",
                "x-tenant-subdomain": clinic["slug"]}

    def role(self, clinic, name, actions=(), primary=0, scope="emr"):
        role = self.one('INSERT INTO roles (name, "tenantId", "isPrimary", scope, description)'
                        " VALUES (:n, :t, :p, :s, :d)", n=name, t=clinic["id"], p=primary,
                        s=scope, d=f"The {name} role")
        for action in actions:
            self.sql('INSERT INTO role_permissions ("roleId", "permissionId") SELECT :r, id FROM'
                     " permissions WHERE slug = :s", r=role, s=f"tenant:staff:{action}")
        return role

    def branch(self, clinic, name, primary=False, active=True):
        return self.one('INSERT INTO branches ("tenantId", name, code, "isPrimary", "isActive")'
                        " VALUES (:t, :n, :c, :p, :a)", t=clinic["id"], n=name,
                        c=f"{name[:3]}-{self.tag}", p=primary, a=active)

    def member(self, clinic, name, role, *branches, **columns):
        user = self.user(clinic, name, roleId=role, **columns)["id"]
        for index, branch in enumerate(branches):
            self.sql('INSERT INTO user_branch_assignments ("tenantId", "userId", "branchId",'
                     ' "isPrimary") VALUES (:t, :u, :b, :p)', t=clinic["id"], u=user, b=branch,
                     p=index == 0)
        if branches:
            self.sql('UPDATE user_profiles SET "branchId" = :b WHERE "userId" = :u',
                     b=branches[0], u=user)
        self.people[name] = (user, clinic)
        return user

    def setup(self):
        seed_permissions(self)
        self.people = {}
        clinic = self.clinic("alpha")
        other = self.clinic("beta")
        for tenant in (clinic, other):
            self.sql('UPDATE subscriptions SET "entitlementSnapshot" = CAST(:s AS jsonb)'
                     ' WHERE "tenantId" = :t', t=tenant["id"],
                     s=json.dumps({"featureSlugs": ["administration.staff.profile"]}))
        ids = {"clinic": clinic, "other": other}
        ids["main"] = self.branch(clinic, "Main", primary=True)
        ids["second"] = self.branch(clinic, "Second")
        ids["closed"] = self.branch(clinic, "Closed", active=False)
        ids["foreignBranch"] = self.branch(other, "Elsewhere", primary=True)
        every = ("read", "create", "update", "delete")
        ids["directorRole"] = self.role(clinic, "Director", every, primary=1)
        ids["managerRole"] = self.role(clinic, "Manager", every)
        ids["deskRole"] = self.role(clinic, "Front Desk")
        ids["doctorRole"] = self.role(clinic, "Doctors", primary=1)
        ids["pharmacyRole"] = self.role(clinic, "Pharmacy Admin", primary=1, scope="pharmacy")
        ids["foreignRole"] = self.role(other, "Director", every)
        ids["director"] = self.member(clinic, "director", ids["directorRole"], ids["main"],
                                      isTenantOwner=True)
        ids["manager"] = self.member(clinic, "manager", ids["managerRole"], ids["second"])
        ids["clerk"] = self.member(clinic, "clerk", ids["deskRole"], ids["main"])
        ids["stranger"] = self.member(other, "stranger", ids["foreignRole"], ids["foreignBranch"])
        for key, name, active in (("derm", "Dermatology", True), ("old", "Old Wing", False)):
            ids[key] = self.one('INSERT INTO departments ("tenantId", name, code, "isActive")'
                                " VALUES (:t, :n, :c, :a)", t=clinic["id"], n=name,
                                c=name[:3], a=active)
        for key, tenant, name, active in (("tax", clinic, "GST 18%", True),
                                          ("oldTax", clinic, "Old", False),
                                          ("foreignTax", other, "Theirs", True)):
            ids[key] = self.one('INSERT INTO tax_rates ("tenantId", name, "ratePercent",'
                                ' "isActive") VALUES (:t, :n, 18, :a)', t=tenant["id"], n=name,
                                a=active)
        self.sql('INSERT INTO booking_slot_rules ("tenantId", "ruleKey", "numericValue",'
                 ' "isLocked") VALUES (:t, \'walk_ins\', 2, true)', t=clinic["id"])
        self.sql('INSERT INTO tenant_subscription_usage_snapshots ("tenantId", "storageUsedGb",'
                 ' "capturedAt") VALUES (:t, 1, :now)', t=clinic["id"], now=datetime.now())
        return ids

    def record(self, step, user):
        """Everything stored about one staff member."""
        self.rows(f"{step} user", 'SELECT email, "userType"::text, "isActive", "roleId",'
                  ' "deletedAt" IS NULL, password LIKE \'$argon2%\', "passwordChangedAt" >'
                  ' "createdAt" - interval \'1 day\' FROM users WHERE id = :u', u=user)
        self.log.append((f"{step} profile", 0, self.clean([dict(zip(("row",), r)) for r in self.sql(
            "SELECT to_jsonb(p) - 'id' - 'createdAt' - 'updatedAt' - 'declarationSignedAt'"
            " - 'dataUseAcknowledgedAt' FROM user_profiles p WHERE \"userId\" = :u", u=user)])))
        for table in ("staff_council_registrations", "staff_qualifications", "staff_memberships",
                      "staff_profile_links", "staff_consultation_types", "booking_slot_rules",
                      "staff_publish_consents", "staff_consent_events"):
            self.rows(f"{step} {table}", "SELECT to_jsonb(x) - 'id' - 'createdAt' - 'updatedAt'"
                      f' FROM {table} x WHERE "userId" = :u ORDER BY 1::text', u=user)
        self.rows(f"{step} branches", 'SELECT "branchId", "isPrimary" FROM user_branch_assignments'
                  ' WHERE "userId" = :u ORDER BY "isPrimary" DESC', u=user)
        self.rows(f"{step} schedules", 'SELECT "departmentId", "branchId", "isArchived" FROM'
                  ' schedules WHERE "doctorId" = :u ORDER BY "createdAt"', u=user)
        self.rows(f"{step} sittings", 'SELECT x.day, x."startTime", x."endTime", x.type,'
                  ' x."slotDuration", x."maxPatientsPerSlot", x.status, x.frequency,'
                  ' x."sortOrder", b.type, b."startTime", b."endTime", b.note FROM'
                  ' schedule_sessions x JOIN schedules s ON s.id = x."scheduleId" LEFT JOIN'
                  ' schedule_session_breaks b ON b."sessionId" = x.id WHERE s."doctorId" = :u'
                  ' ORDER BY x."sortOrder", b."sortOrder"', u=user)

    def effects(self, step, clinic):
        self.rows(f"{step} journal", 'SELECT action::text, "actorNamespace"::text, "entityType",'
                  ' "oldData", "newData" FROM activity_logs WHERE "tenantId" = :t'
                  ' ORDER BY "createdAt", "entityType", action, "entityId"', t=clinic["id"])
        self.rows(f"{step} notices", 'SELECT title, message, type::text, "entityType",'
                  ' "actionLabel", "actionUrl", "readAt" IS NULL FROM notifications WHERE'
                  ' "tenantId" = :t ORDER BY title, message', t=clinic["id"])

    def session(self, clinic, user):
        return self.one(
            'INSERT INTO user_sessions ("userId", "tenantId", "userType", "expiresAt",'
            ' "lastSeenAt", "ipAddress", "userAgent") VALUES (:u, :t, \'TENANT\', now() +'
            " interval '1 hour', now(), '10.0.0.1', 'curl/8')", u=user, t=clinic["id"])

    def document(self, clinic, user, kind, name):
        file = self.one(
            'INSERT INTO file_manager_files ("tenantId", name, "storagePath", "mimeType", size,'
            " title) VALUES (:t, :n, :p, 'application/pdf', 1024, :k)", t=clinic["id"], n=name,
            p=f"/private/staff-documents/{user}/{uuid.uuid4().hex}.pdf", k=kind)
        return self.one('INSERT INTO staff_documents ("tenantId", "userId", kind, "fileId")'
                        " VALUES (:t, :u, :k, :f)", t=clinic["id"], u=user, k=kind, f=file)


def lookups(run: Staff, ids: dict):
    call = run.call
    for path in ("/meta/roles", "/meta/departments", "/meta/branches", ""):
        call(f"director {path or 'list'}", "GET", path)
        call(f"manager {path or 'list'}", "GET", path, who="manager")
        call(f"no permission {path or 'list'}", "GET", path, who="clerk")
    call("no token", "GET", who=None)
    foreign = {"x-tenant-subdomain": ids["other"]["slug"]}
    call("wrong clinic", "GET", headers=foreign)


def creating(run: Staff, ids: dict) -> tuple[str, str]:
    call = run.call
    base = {"fullName": "  Riya   Sen Gupta ", "email": f"Riya-{run.tag}@Example.test",
            "password": PASSWORD, "roleId": ids["deskRole"], "branchId": ids["main"]}

    def refuse(label, who="director", **changes):
        body = {**base, "email": f"no-{run.tag}@example.test", **changes}
        call(f"create {label}", "POST", json=body, who=who)

    call("create empty", "POST", json={})
    call("create unknown", "POST", json={**base, "tenantId": ids["clinic"]["id"]})
    call("create no permission", "POST", who="clerk", json=base)
    refuse("types", fullName=1, email="x", password=1, roleId="1", username=2, phoneNumber=3,
           departmentId=4, branchId="b", branchIds="c", primaryBranchId=5, designation=6,
           specialization=7, licenseNo=8, qualification=9, experience=1, consultationFee=12,
           workingDays=1, workingHours=1, emergencyContactName=1, emergencyContactPhone="12",
           emergencyContactRelation=1, isActive="yes", bio=1, staffOnboarding="x")
    refuse("long", fullName="a", password="x" * 73, username="u" * 31, bio="b" * 501,
           consultationFee="1.234", branchIds=["x"])
    refuse("onboarding types", staffOnboarding={
        "gender": "x", "dateOfBirth": "soon", "displayName": "d" * 161, "staffCategory": "chef",
        "reportsToUserId": "1", "employmentType": "x", "dateOfJoining": 1, "employeeCode": 1,
        "indemnityInsurer": 1, "indemnityValidTill": "x", "deviceCompetencies": [1, "a" * 121],
        "acceptingOnlineBookings": 1, "recurringDaysOff": "x", "leaveNoticeDays": 400,
        "uiLanguage": "a" * 11, "yearsInPractice": 1.5, "profileSummary": "p" * 601,
        "declarationSigned": "1", "onboardingStatus": "done", "mystery": 1})
    refuse("onboarding lists", staffOnboarding={
        "councilRegistrations": [{"kind": "x", "registeredSince": 1800, "validTill": "x"}],
        "qualifications": [{}], "memberships": [{"memberSince": "x"}],
        "consultationTypes": [{"duration": 0, "amount": 5, "durationUnit": "days",
                               "taxRateId": "x"}],
        "slotRules": [{"ruleKey": "x", "numericValue": -1, "unit": "x", "textValue": "t" * 49}],
        "profileLinks": [{"site": "x", "url": "example.com"}],
        "consents": [{"consentKey": "x", "isGranted": "y"}]})
    refuse("list not list", staffOnboarding={
        "councilRegistrations": {}, "qualifications": "x", "memberships": [1],
        "consents": [{"consentKey": "branch", "isGranted": True}] * 18})
    refuse("schedule shape", staffOnboarding={"schedule": {
        "branchId": "x", "slotMinutes": 1, "patientsPerSlot": 0, "days": [{
            "day": "Funday", "isWorking": "y", "frequency": "x",
            "sessions": [{"startTime": "9", "endTime": "25:00", "type": "x"}],
            "breaks": [{"type": "x", "startTime": "1", "endTime": 2, "note": "n" * 201}]}]}})
    refuse("email taken", email=f"CLERK-{run.tag}@example.test")
    refuse("unknown role", roleId=ids["foreignRole"])
    refuse("director role by manager", who="manager", roleId=ids["directorRole"])
    refuse("unknown department", departmentId=ids["main"])
    refuse("inactive department", departmentId=ids["old"])
    refuse("no branch", branchId=None)
    refuse("foreign branch", branchId=ids["foreignBranch"])
    refuse("closed branch", branchIds=[ids["main"], ids["closed"]])
    refuse("doctor missing all", roleId=ids["doctorRole"])
    refuse("therapist missing", roleId=ids["doctorRole"],
           staffOnboarding={"staffCategory": "therapist"})
    refuse("unknown manager", staffOnboarding={"reportsToUserId": ids["stranger"]})
    for label, tax in (("inactive tax", "oldTax"), ("foreign tax", "foreignTax")):
        refuse(label, staffOnboarding={"consultationTypes": [
            {"name": "c", "duration": 10, "amount": "1", "taxRateId": ids[tax]}]})
    refuse("locked rule", staffOnboarding={"slotRules": [{"ruleKey": "walk_ins"}]})

    def week(*days, slot=15, **extra):
        return {"slotMinutes": slot, "patientsPerSlot": 2, "days": list(days), **extra}

    def day(name="Monday", sessions=(("09:00", "13:00"),), breaks=None, working=True):
        value = {"day": name, "isWorking": working,
                 "sessions": [{"startTime": a, "endTime": b} for a, b in sessions]}
        if breaks is not None:
            value["breaks"] = [{"startTime": a, "endTime": b} for a, b in breaks]
        return value

    for label, schedule in {
        "twice": week(day(), day()),
        "backwards": week(day(sessions=(("13:00", "09:00"),))),
        "short": week(day(sessions=(("09:00", "09:10"),))),
        "overlap": week(day(sessions=(("09:00", "13:00"), ("12:00", "18:00")))),
        "break backwards": week(day(breaks=(("11:00", "10:00"),))),
        "breaks overlap": week(day(breaks=(("10:00", "11:00"), ("10:30", "11:30")))),
        "break outside": week(day(breaks=(("12:30", "13:30"),))),
        "other branch": week(day(), branchId=ids["second"]),
        "no department": week(day()),
    }.items():
        refuse(f"schedule {label}", staffOnboarding={"schedule": schedule})

    desk = call("create desk", "POST", json={
        **base, "username": " riya ", "phoneNumber": " 9876543210 ", "bio": "  ",
        "isActive": True})["id"]
    run.record("desk", desk)

    full = {
        "fullName": "Arjun Rao", "email": f"arjun-{run.tag}@example.test", "password": PASSWORD,
        "roleId": ids["doctorRole"], "departmentId": ids["derm"],
        "branchIds": [ids["main"], ids["second"]], "primaryBranchId": ids["second"],
        "designation": " Consultant ", "specialization": "Skin", "consultationFee": "450.5",
        "emergencyContactName": "Mira", "emergencyContactPhone": "+91 98765 43210",
        "emergencyContactRelation": "Sister", "workingDays": "Mon-Fri", "workingHours": "9-5",
        "staffOnboarding": {
            "gender": "male", "dateOfBirth": "1990-05-01", "displayName": " Dr Arjun ",
            "staffCategory": "dermatologist", "reportsToUserId": ids["director"],
            "employmentType": "full_time", "dateOfJoining": "2024-01-15T00:00:00Z",
            "councilRegistrations": [
                {"councilName": " KMC ", "registrationNumber": " 123 ", "registeredSince": 2015,
                 "validTill": "2030-01-01"},
                {"kind": "pharmacy", "councilName": "PCI", "registrationNumber": "P1"}],
            "qualifications": [{"kind": "postgraduate", "title": "MD"},
                               {"kind": "undergraduate", "title": "MBBS", "year": 2012,
                                "institution": " AIIMS "}],
            "yearsInPractice": 1, "indemnityInsurer": "Acme", "indemnityValidTill": "2027-03-31",
            "deviceCompetencies": [" laser ", "laser", ""], "acceptingOnlineBookings": False,
            "teleconsultationEnabled": True, "recurringDaysOff": ["Sunday"],
            "leaveNoticeDays": 7, "uiLanguage": "en", "professionalHeadline": "Skin",
            "profileSummary": "Summary", "conditionsTreated": ["acne"],
            "consultationLanguages": ["English", "Hindi"], "publications": "p", "awards": "a",
            "memberships": [{"body": " IADVL ", "membershipNumber": "M1", "memberSince": 2016}],
            "profileLinks": [{"site": "linkedin", "url": "https://linkedin.com/in/arjun"}],
            "consultationTypes": [
                {"name": "Free review", "duration": 10, "amount": "0"},
                {"name": "New", "duration": 1, "durationUnit": "hours", "amount": "700",
                 "taxRateId": ids["tax"]}],
            "slotRules": [{"ruleKey": "gap_between_appointments", "numericValue": 5,
                           "unit": "minutes"}],
            "schedule": week(
                day(sessions=(("14:00", "18:00"), ("09:00", "13:00")),
                    breaks=(("16:00", "16:15"), ("11:00", "11:15"))),
                {**day("Tuesday"), "frequency": "alternate",
                 "sessions": [{"startTime": "10:00", "endTime": "12:00", "type": "Both"}]},
                day("Sunday", sessions=(), working=False)),
            "consents": [{"consentKey": "display_name", "isGranted": True},
                         {"consentKey": "photograph", "isGranted": False}],
            "declarationSignedName": "Arjun Rao", "declarationSigned": True,
            "dataUseAcknowledged": True, "onboardingStatus": "submitted",
        },
    }
    doctor = call("create doctor", "POST", json=full)["id"]
    run.record("doctor", doctor)
    run.effects("created", ids["clinic"])
    return desk, doctor


def reading(run: Staff, ids: dict, desk: str, doctor: str):
    call = run.call
    for query in ("?sortBy=email:ASC", "?sortBy=profile.firstName:ASC&sortBy=email:ASC",
                  "?sortBy=role.name:DESC&sortBy=email:ASC", "?search=arj", "?search=derm",
                  f"?filter.roleId=$in:{ids['doctorRole']},{ids['deskRole']}&sortBy=email:ASC",
                  "?filter.isActive=$eq:false", f"?filter.profile.branchId={ids['second']}",
                  f"?filter.profile.departmentId={ids['derm']}",
                  "?limit=2&page=2&sortBy=email:ASC"):
        call(f"list {query}", "GET", query)
    call("manager list scoped", "GET", "?sortBy=email:ASC", who="manager")
    call("get doctor", "GET", f"/{doctor}")
    call("get desk", "GET", f"/{desk}")
    call("manager gets director", "GET", f"/{ids['director']}", who="manager")
    call("get foreign", "GET", f"/{ids['stranger']}")
    call("get bad id", "GET", "/123")
    call("get no permission", "GET", f"/{desk}", who="clerk")


def updating(run: Staff, ids: dict, desk: str, doctor: str):
    call = run.call

    def put(label, user, body, who="director"):
        return call(f"update {label}", "PUT", f"/{user}", json=body, who=who)

    put("nothing", desk, {})
    put("unknown", desk, {"tenantId": "x"})
    put("types", desk, {"fullName": "a", "email": 1, "password": "short", "roleId": "x",
                        "isActive": 1})
    put("bad id", "123", {})
    put("foreign", ids["stranger"], {"bio": "x"})
    put("no permission", desk, {"bio": "x"}, who="clerk")
    put("email taken", desk, {"email": f"clerk-{run.tag}@example.test"})
    put("same email other case", desk, {"email": f"RIYA-{run.tag}@example.test"})
    put("manage director", ids["director"], {"bio": "x"}, who="manager")
    put("owner role", ids["director"], {"roleId": ids["managerRole"]})
    put("own role", ids["manager"], {"roleId": ids["deskRole"]}, who="manager")
    put("role by manager", desk, {"roleId": ids["managerRole"]}, who="manager")
    put("self deactivate", ids["manager"], {"isActive": False}, who="manager")
    put("name null", desk, {"fullName": None})
    put("empty strings", desk, {"phoneNumber": "", "consultationFee": ""})
    put("fields", desk, {
        "fullName": "Riya Sen", "email": f"riya2-{run.tag}@example.test", "phoneNumber": None,
        "username": "rs", "designation": "Lead", "bio": "hello", "specialization": None,
        "consultationFee": None, "departmentId": ids["derm"]})
    run.record("fields", desk)
    for index in range(2):
        run.session(ids["clinic"], desk)
    put("branches", desk, {"branchIds": [ids["second"], ids["main"]],
                           "primaryBranchId": ids["main"]})
    put("role", desk, {"roleId": ids["managerRole"]})
    put("password", desk, {"password": "An0ther!pass"}, who="manager")
    run.rows("sessions revoked", 'SELECT "revokeReason", "revokedByUserId" FROM user_sessions'
             ' WHERE "userId" = :u', u=desk)
    put("deactivate and clear", desk, {"isActive": False, "departmentId": None,
                                       "designation": None})
    put("reactivate", desk, {"isActive": True})
    put("branches removed", desk, {"branchIds": []})
    run.record("after edits", desk)

    put("doctor losing fields", doctor, {"specialization": ""})
    put("leave days null", doctor, {"staffOnboarding": {"leaveNoticeDays": None}})
    put("doctor onboarding", doctor, {"staffOnboarding": {
        "displayName": "Dr A", "leaveNoticeDays": 21, "qualifications": [],
        "consents": [{"consentKey": "display_name", "isGranted": False},
                     {"consentKey": "photograph", "isGranted": False},
                     {"consentKey": "gender", "isGranted": True}],
        "declarationSigned": False, "reportsToUserId": None,
        "schedule": {"slotMinutes": 20, "patientsPerSlot": 1, "days": [{
            "day": "Friday", "isWorking": True,
            "sessions": [{"startTime": "09:00", "endTime": "10:00", "type": "Procedure"}]}]}}})
    run.record("doctor edited", doctor)
    put("schedule cleared", doctor, {"staffOnboarding": {"schedule": {
        "slotMinutes": 20, "patientsPerSlot": 1,
        "days": [{"day": "Friday", "isWorking": False, "sessions": []}]}}})
    run.record("doctor archived", doctor)
    run.effects("updated", ids["clinic"])


def statuses(run: Staff, ids: dict, desk: str):
    call = run.call

    def patch(label, user, body, who="director"):
        call(f"status {label}", "PATCH", f"/{user}/status", json=body, who=who)

    patch("empty", desk, {})
    patch("type", desk, {"isActive": "no", "x": 1})
    patch("bad id", "1", {"isActive": True})
    patch("foreign", ids["stranger"], {"isActive": False})
    patch("director by manager", ids["director"], {"isActive": False}, who="manager")
    patch("self", ids["director"], {"isActive": False})
    patch("no permission", desk, {"isActive": False}, who="clerk")
    run.session(ids["clinic"], desk)
    patch("off", desk, {"isActive": False})
    patch("off again", desk, {"isActive": False})
    patch("on", desk, {"isActive": True})
    run.effects("status", ids["clinic"])


def sessions(run: Staff, ids: dict, desk: str):
    call = run.call
    run.sql('DELETE FROM user_sessions WHERE "userId" = :u', u=desk)
    first, _ = run.session(ids["clinic"], desk), run.session(ids["clinic"], desk)
    call("sessions", "GET", f"/{desk}/sessions")
    call("sessions paged", "GET", f"/{desk}/sessions?limit=1&page=2&sortBy=createdAt:ASC")
    call("sessions director by manager", "GET", f"/{ids['director']}/sessions", who="manager")
    call("sessions own director", "GET", f"/{ids['director']}/sessions")
    call("sessions foreign", "GET", f"/{ids['stranger']}/sessions")
    call("sessions bad id", "GET", "/1/sessions")
    call("sessions no permission", "GET", f"/{desk}/sessions", who="clerk")
    call("revoke bad ids", "DELETE", "/1/sessions/2")
    call("revoke unknown", "DELETE", f"/{desk}/sessions/{desk}")
    call("revoke one", "DELETE", f"/{desk}/sessions/{first}")
    call("revoke twice", "DELETE", f"/{desk}/sessions/{first}")
    call("revoke no permission", "DELETE", f"/{desk}/sessions", who="clerk")
    call("revoke foreign", "DELETE", f"/{ids['stranger']}/sessions")
    call("revoke rest", "DELETE", f"/{desk}/sessions")
    call("revoke none", "DELETE", f"/{desk}/sessions")
    run.rows("revocations", 'SELECT "revokeReason" FROM user_sessions WHERE "userId" = :u', u=desk)


def documents(run: Staff, ids: dict, desk: str):
    """Listing, refusals and removal; nothing here writes a file."""
    call = run.call
    clinic = ids["clinic"]
    seeded = run.document(clinic, desk, "government_photo_id", "id card.pdf")
    for index in range(10):
        run.document(clinic, desk, "degree_certificate", f"degree {index}.pdf")
    call("documents", "GET", f"/{desk}/documents")
    call("documents foreign", "GET", f"/{ids['stranger']}/documents")
    call("documents bad id", "GET", "/1/documents")
    call("documents no permission", "GET", f"/{desk}/documents", who="clerk")
    call("open missing file", "GET", f"/{desk}/documents/{seeded}/file")
    call("open unknown", "GET", f"/{desk}/documents/{desk}/file")
    call("open wrong owner", "GET", f"/{ids['clerk']}/documents/{seeded}/file")
    call("open bad id", "GET", f"/{desk}/documents/1/file")

    def upload(label, kind="government_photo_id", name="a.pdf", mime="application/pdf",
               content=b"%PDF-1", user=desk, **kwargs):
        call(f"upload {label}", "POST", f"/{user}/documents/{kind}",
             files=kwargs.pop("files", {"file": (name, content, mime)}), **kwargs)

    call("upload not multipart", "POST", f"/{desk}/documents/degree_certificate", json={})
    upload("no file", files={"note": (None, "x")})
    upload("unknown kind", kind="passport")
    upload("empty", content=b"")
    upload("too large", content=b"0" * (10 * 1024 * 1024 + 1))
    upload("photo too large", kind="profile_photograph", name="a.png", mime="image/png",
           content=b"0" * (5 * 1024 * 1024 + 1))
    upload("executable", name="a.EXE")
    upload("extension", name="a.zip")
    upload("trailing dot", name="a.")
    upload("mime", mime="application/zip")
    upload("image only", kind="digital_signature")
    upload("not a document", name="a.txt", mime="text/plain")
    upload("too many", kind="degree_certificate")
    upload("foreign", user=ids["stranger"])
    upload("bad id", user="1")
    upload("no permission", who="clerk")
    upload("two files", files=[("file", ("a.pdf", b"1", "application/pdf")),
                               ("other", ("b.pdf", b"2", "application/pdf"))])
    upload("too many fields", files=[("file", ("a.pdf", b"1", "application/pdf"))]
           + [(f"f{i}", (None, "x")) for i in range(6)])
    call("remove unknown", "DELETE", f"/{desk}/documents/{desk}")
    call("remove wrong owner", "DELETE", f"/{ids['clerk']}/documents/{seeded}")
    call("remove no permission", "DELETE", f"/{desk}/documents/{seeded}", who="clerk")
    call("remove", "DELETE", f"/{desk}/documents/{seeded}")
    call("remove again", "DELETE", f"/{desk}/documents/{seeded}")
    run.rows("usage", 'SELECT "storageUsedGb"::text FROM tenant_subscription_usage_snapshots'
             ' WHERE "tenantId" = :t', t=clinic["id"])


def deleting(run: Staff, ids: dict, desk: str):
    call = run.call
    call("delete bad id", "DELETE", "/1")
    call("delete foreign", "DELETE", f"/{ids['stranger']}")
    call("delete self", "DELETE", f"/{ids['director']}")
    call("delete director by manager", "DELETE", f"/{ids['director']}", who="manager")
    call("delete no permission", "DELETE", f"/{desk}", who="clerk")
    seeded = run.one('INSERT INTO users (email, password, "userType", "tenantId") VALUES'
                     " (:e, 'x', 'TENANT', :t)", e="admin@klinivate.com", t=ids["other"]["id"])
    call("delete seeded admin", "DELETE", f"/{seeded}", who="stranger")
    run.sql("DELETE FROM users WHERE id = :u", u=seeded)
    run.session(ids["clinic"], desk)
    call("delete", "DELETE", f"/{desk}")
    call("delete again", "DELETE", f"/{desk}")
    call("list after delete", "GET", "?sortBy=email:ASC")
    run.record("deleted", desk)
    run.effects("deleted", ids["clinic"])


def script(client, engine, mailbox):
    run = Staff(client, engine, mailbox)
    ids = run.setup()
    lookups(run, ids)
    desk, doctor = creating(run, ids)
    reading(run, ids, desk, doctor)
    updating(run, ids, desk, doctor)
    statuses(run, ids, desk)
    sessions(run, ids, desk)
    documents(run, ids, desk)
    deleting(run, ids, desk)
    return [(step, status, _stable(body)) for step, status, body in run.log]


def _stable(value):
    """A user's branches have no ORDER BY in NestJS, so compare them by name."""
    if isinstance(value, dict):
        return {k: sorted((_stable(b) for b in v), key=lambda b: str(b.get("name")))
                if k == "branches" and isinstance(v, list) and all(isinstance(b, dict) for b in v)
                else _stable(v) for k, v in value.items()}
    return [_stable(v) for v in value] if isinstance(value, list) else value


@pytest.fixture(scope="module")
def ours(app, sink, environment):  # noqa: F811
    return script(TestClient(app, raise_server_exceptions=False), app.state.engine, sink)


def test_staff_lifecycle(ours):
    seen = {step: (status, body) for step, status, body in ours}
    for step in ("director list", "director /meta/roles", "create desk", "create doctor",
                 "get doctor", "update fields", "update role", "update doctor onboarding",
                 "status off", "sessions", "revoke one", "documents", "remove", "delete"):
        assert seen[step][0] in (200, 201), (step, seen[step])
    assert [step for step, status, _ in ours if status >= 500] == [
        "update name null", "update leave days null", "upload two files",
        "upload too many fields"]


def test_matches_nestjs(ours, app, sink, environment):  # noqa: F811
    url = os.environ.get("NEST_URL")
    if not url:
        pytest.skip("NEST_URL not set")
    with httpx.Client(base_url=url, timeout=60) as client:
        theirs = script(client, app.state.engine, sink)
    mine = {step: (status, body) for step, status, body in ours}
    assert [step for step, *_ in theirs] == [step for step, *_ in ours]
    report = differences(theirs, mine)
    assert not report, report


def test_upload_open_replace_remove(app, sink, environment, tmp_path, monkeypatch):  # noqa: F811
    """FastAPI only: files are written under the working directory."""
    run = Staff(TestClient(app, raise_server_exceptions=False), app.state.engine, sink)
    ids = run.setup()
    monkeypatch.chdir(tmp_path)
    clerk = ids["clerk"]
    path = f"/{clerk}/documents/government_photo_id"

    def send(step, content):
        return run.call(step, "POST", path,
                        files={"file": ("../My id (1).png", content, "image/png")})

    first = send("first", PNG)
    assert (first["fileName"], first["size"]) == ("My id (1).png", len(PNG))
    second = send("second", PNG + b"2")
    stored = list(tmp_path.rglob("*.png"))
    assert len(stored) == 1 and stored[0].read_bytes() == PNG + b"2"
    assert stored[0].parent == tmp_path / "private" / ids["clinic"]["id"] / "staff-documents" / clerk
    listed = run.call("list", "GET", f"/{clerk}/documents")
    assert [item["id"] for item in listed] == [second["id"]]

    opened = run.client.get(f"{BASE}/{clerk}/documents/{second['id']}/file",
                            headers=run.auth("director"))
    assert opened.status_code == 200 and opened.content == PNG + b"2"
    assert opened.headers["content-type"] == "image/png"
    assert opened.headers["cache-control"] == "private, no-store"
    assert opened.headers["x-content-type-options"] == "nosniff"
    assert opened.headers["content-disposition"] == 'inline; filename="My%20id%20(1).png"'

    # A stored path pointing outside the clinic's folder is never served or deleted.
    outside = tmp_path / "private" / "keep.png"
    outside.write_bytes(b"keep")
    run.sql('UPDATE file_manager_files SET "storagePath" = \'/private/../keep.png\''
            ' WHERE "tenantId" = :t', t=ids["clinic"]["id"])
    run.call("open escape", "GET", f"/{clerk}/documents/{second['id']}/file")
    run.call("remove escape", "DELETE", f"/{clerk}/documents/{second['id']}")
    assert outside.read_bytes() == b"keep"
    assert [status for step, status, _ in run.log if "escape" in step] == [404, 200]
