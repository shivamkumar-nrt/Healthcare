"""The public hospital and doctor directory, alone and against NestJS. Setup: see test_tax_rates.py.

The data is seeded once and both servers read it, so ids need no aliasing.
"""

import json
import os
import uuid
from datetime import datetime, timedelta

import httpx
import pytest
from fastapi.testclient import TestClient

from tests import portal_clinic
from tests.harness import differences
from tests.portal_support import fresh_ip, one, run_sql
from tests.test_tax_rates import app, pytestmark  # noqa: F401  (shared fixture and skip)

BASE = "/api/v1/directory"
ROLES: dict = {}
NOBODY = "00000000-0000-0000-0000-000000000000"


@pytest.fixture(scope="module", autouse=True)
def root_domain():
    """The hospital site address comes from ROOT_DOMAIN; the NestJS under test uses the same."""
    patch = pytest.MonkeyPatch()
    patch.setenv("ROOT_DOMAIN", "hims.example.test")
    patch.delenv("NEXT_PUBLIC_ROOT_DOMAIN", raising=False)
    yield
    patch.undo()


def tenant(engine, name, slug, *, kind="hospital", status="active", **columns) -> str:
    values = {"name": name, "type": kind, "slug": slug, "status": status, **columns}
    return one(engine, "INSERT INTO tenants (" + ", ".join(f'"{k}"' for k in values) + ") VALUES ("
               + ", ".join(f":{k}" for k in values) + ")", **values)


def row(engine, table, **values) -> str:
    return one(engine, f'INSERT INTO {table} (' + ", ".join(f'"{k}"' for k in values)
               + ") VALUES (" + ", ".join(f":{k}" for k in values) + ")", **values)


def branch(engine, t, name, **columns) -> str:
    return row(engine, "branches", tenantId=t, name=name, code=uuid.uuid4().hex[:8], **columns)


def staff(engine, t, role, first, last="Rao", *, active=True, profile=True, deleted=False,
          **columns) -> str:
    key = (t, role)
    if key not in ROLES:
        ROLES[key] = row(engine, "roles", name=role, tenantId=t)
    user = row(engine, "users", email=f"{first.lower()}-{uuid.uuid4().hex[:8]}@example.test",
               password="unused", userType="TENANT", tenantId=t, roleId=ROLES[key],
               isActive=active)
    if profile:
        row(engine, "user_profiles", userId=user, firstName=first, lastName=last, **columns)
    if deleted:
        run_sql(engine, 'UPDATE users SET "deletedAt" = now() WHERE id = :u', u=user)
    return user


def consent(engine, t, user, *keys, granted=True) -> None:
    for key in keys:
        row(engine, "staff_publish_consents", tenantId=t, userId=user, consentKey=key,
            isGranted=granted)


def council(engine, t, user, name, number, kind="medical") -> None:
    row(engine, "staff_council_registrations", tenantId=t, userId=user, kind=kind,
        councilName=name, registrationNumber=number)


def sessions(engine, t, doctor, department, branch_id, items) -> None:
    portal_clinic.rota(engine, {"tenant": t, "department": department}, doctor, branch_id, items)


def build(engine) -> dict:
    tag = uuid.uuid4().hex[:8]
    d = {"tag": tag}
    a = d["a"] = tenant(engine, f"Alpha Care {tag}", f"dir-a-{tag}")
    b = d["b"] = tenant(engine, f"Beta Clinic {tag}", f"dir-b-{tag}")
    c = d["c"] = tenant(engine, f"Gamma Plain {tag}", f"dir-c-{tag}")
    d["slugs"] = {"a": f"dir-a-{tag}", "b": f"dir-b-{tag}", "c": f"dir-c-{tag}"}
    hidden = {
        "suspended": tenant(engine, f"Hidden suspended {tag}", f"dir-s-{tag}",
                            suspendedAt=datetime.now()),
        "inactive": tenant(engine, f"Hidden inactive {tag}", f"dir-i-{tag}", status="suspended"),
        "admin": tenant(engine, f"Hidden admin {tag}", f"dir-x-{tag}", kind="admin"),
        "operator": tenant(engine, f"Hidden operator {tag}", f"dir-o-{tag}",
                           kind="pharmacy_operator"),
        "hosted": tenant(engine, f"Hidden hosted {tag}", f"dir-h-{tag}", hostTenantId=a),
        "deleted": tenant(engine, f"Hidden deleted {tag}", f"dir-d-{tag}",
                          deletedAt=datetime.now()),
    }
    d["hidden"] = {name: f"dir-{name[0]}-{tag}" for name in hidden}
    d["hidden"]["admin"] = f"dir-x-{tag}"
    for name, hid in hidden.items():  # each has a visible doctor and a public branch
        hb = branch(engine, hid, f"Hidden {name}", type="clinic", city=f"Hiddenville{tag}")
        staff(engine, hid, "Doctor", f"Hidden{name.title()}", specialization=f"Hidden {tag}",
              branchId=hb)

    row(engine, "branding_settings", tenantId=a, appName=f"Alpha Hospital {tag}",
        tagline="Care first", logoUrl="/public/uploads/a.png", primaryColor="#12ABc3",
        currencySymbol="$$$$$", description="  About   us\n here ", phoneNumber=" 0141 1 ",
        supportEmail="info@a.example.test", website="https://a.example.test/home")
    row(engine, "branding_settings", tenantId=b, appName="Klinivate", tagline="Admin Dashboard",
        logoUrl="https://elsewhere.example.test/x.png", primaryColor="red",
        supportEmail="support@klinivate.com", website="javascript:alert(1)")
    row(engine, "branding_settings", tenantId=c, appName="Gamma Hospital", tagline=" ",
        logoUrl="/public/uploads/../x.png", supportEmail=" ", website=None)

    city = f"Jaipur{tag}"
    a_main = d["a_main"] = branch(engine, a, "Alpha Main", type="clinic", isPrimary=True,
                                  city=city, street=" 4 MI Road ", state="Rajasthan", zip="302001",
                                  phone=" 0141 2 ", email="main@a.example.test",
                                  operatingHours=" 9 to 5 ")
    a_two = branch(engine, a, "Alpha Annexe", type="branch", city=f" {city.lower()} ")
    branch(engine, a, "Alpha Store", type="warehouse", city=f"Delhi{tag}")
    branch(engine, a, "Alpha Closed", type="clinic", isActive=False, city=f"Closed{tag}")
    branch(engine, a, "Alpha Hosted", type="clinic", hostBranchId=a_main, city=f"Hosted{tag}")
    b_main = branch(engine, b, "Beta Main", type="clinic", city=f"Pune{tag}", isPrimary=True,
                    street="1 FC Road")
    for name, kind, active in (("Cardiology", "Clinical", True), ("Orthopaedics", "Clinical", True),
                               ("Billing", "Administrative", True), ("Closed", "Clinical", False)):
        d[f"dept_{name}"] = row(engine, "departments", tenantId=a, name=f"{name} {tag}", type=kind,
                                isActive=active, description=f"  The {name}  unit ")
    row(engine, "departments", tenantId=a, name=f"cardiology {tag}", type="Clinical")
    d["b_dept"] = row(engine, "departments", tenantId=b, name=f"Dermatology {tag}", type="Clinical")

    # Alpha: the doctors.
    d["asha"] = staff(
        engine, a, "Doctor", "Asha", f"Mehta{tag}", specialization=f"Cardiology {tag}",
        designation="Consultant", qualification="MD  Cardiology", experience="12 years",
        consultationFee=600, branchId=a_main, departmentId=d[f"dept_Cardiology"],
        teleconsultationEnabled=True, consultationLanguages=["Hindi", "english", "Hindi"],
        conditionsTreated=[f"Angina {tag}", "angina", "Chest pain"], licenseNo=" MC 1/2009/123 ",
        profileSummary="  Warm and  careful. ", gender="Female", yearsInPractice=12,
        publications="Paper A\n\nPaper B\r\nPaper A", awards="Gold medal",
        followUpFee=300.5, freeReviewWindowDays=7, professionalHeadline="Cardiac surgeon",
        onboardingStatus="verified", acceptingNewPatients=False)
    consent(engine, a, d["asha"], "languages", "conditions_treated", "profile_summary", "gender",
            "years_in_practice", "designation_qualifications", "council_registration_number",
            "memberships_publications_awards")
    consent(engine, a, d["asha"], "photograph", granted=False)
    council(engine, a, d["asha"], "Rajasthan Medical Council", "RMC/2009/12345")
    council(engine, a, d["asha"], "State Dental Council", "D-1", kind="dental")
    d["bina"] = staff(engine, a, "Doctor", "Bina", f"Shah{tag}",
                      specialization=f"cardiology {tag} ", consultationFee=-5,
                      experience="7 yrs 3", conditionsTreated=["Secret"], licenseNo="X",
                      profileSummary="hidden", gender="male", yearsInPractice=-1,
                      followUpFee=0, freeReviewWindowDays=-3, onboardingStatus="draft")
    d["chetan"] = staff(engine, a, "Doctor", "Chetan", f"Rao{tag}", departmentId=d["dept_Orthopaedics"],
                        consultationFee=0, designation="Doctor on call", branchId=a_two,
                        department="Ortho", experience="no number", acceptingNewPatients=True)
    d["dev"] = staff(engine, a, "Surgeon", "Dev", f"Iyer{tag}", specialization="  ",
                     designation="Visiting DOCTOR", consultationFee=450.5, experience="3")
    d["nurse"] = staff(engine, a, "Nurse", "Notnurse", f"Rao{tag}", specialization="")
    d["nofirst"] = staff(engine, a, "Doctor", " ", f"Rao{tag}", specialization="Cardiology")
    d["gone"] = staff(engine, a, "Doctor", "Notgone", f"Rao{tag}", active=False,
                      specialization="Cardiology")
    d["deleted"] = staff(engine, a, "Doctor", "Notdeleted", f"Rao{tag}", deleted=True,
                         specialization="Cardiology")
    d["noprofile"] = staff(engine, a, "Doctor", "Noprofile", profile=False)
    sessions(engine, a, d["asha"], d["dept_Cardiology"], a_main,
             [("Monday", "09:00", "12:00", "OPD", "active"),
              ("Sunday", "10:00", "11:00", "OPD", "active"),
              ("Monday", "07:30", "08:00", "OPD", "active"),
              ("Tuesday", "09:00", "10:00", "OPD", "inactive")])
    sessions(engine, a, d["asha"], d["dept_Cardiology"], a_two,
             [("Monday", "14:00", "15:00", "Teleconsultation", "active")])
    sessions(engine, a, d["bina"], d["dept_Cardiology"], a_two,
             [("Friday", "09:00", "10:00", "OPD", "active")])
    archived = portal_clinic.rota(engine, {"tenant": a, "department": d["dept_Cardiology"]},
                                  d["chetan"], a_main, [("Monday", "09:00", "10:00", "OPD", "active")])
    run_sql(engine, 'UPDATE schedules SET "isArchived" = true WHERE id = :s', s=archived)

    # Beta: the same doctor under another account, plus a no-branch doctor.
    d["asha2"] = staff(engine, b, "Doctor", "Dr. Asha", f"Mehta{tag}", branchId=b_main,
                       specialization="Cardiology", onboardingStatus="verified",
                       consultationFee=800, experience="2")
    consent(engine, b, d["asha2"], "council_registration_number", "languages")
    council(engine, b, d["asha2"], "RMC", "rmc 2009 12345")
    d["asha3"] = staff(engine, b, "Doctor", "Asha", f"Mehta{tag}", branchId=b_main,
                       specialization="Cardiology", onboardingStatus="verified")
    council(engine, b, d["asha3"], "Rajasthan Medical Council", "RMC/2009/12345")  # no consent
    d["asha4"] = staff(engine, b, "Doctor", "Asha", "Other", branchId=b_main,
                       specialization="Cardiology", onboardingStatus="verified")
    consent(engine, b, d["asha4"], "council_registration_number")
    council(engine, b, d["asha4"], "Rajasthan Medical Council", "RMC/2009/12345")  # other name
    d["asha5"] = staff(engine, b, "Doctor", "Asha", f"Mehta{tag}", branchId=b_main,
                       specialization="Cardiology", onboardingStatus="draft")
    consent(engine, b, d["asha5"], "council_registration_number")
    council(engine, b, d["asha5"], "RMC", "RMC200912345")  # not verified
    d["bea"] = staff(engine, b, "Doctor", "Bea", f"Nair{tag}", specialization=f"Dermatology {tag}",
                     consultationFee=900, experience="20 years")
    d["bea_dept"] = staff(engine, b, "Doctor", "Carl", f"Nair{tag}", departmentId=d["b_dept"],
                          consultationFee=100, experience="1")
    sessions(engine, b, d["bea"], d["b_dept"], b_main, [("Wednesday", "09:00", "10:00", "OPD", "active")])
    # a live schedule whose branch is private does not make a location
    store = branch(engine, b, "Beta Store", type="warehouse", city=f"Stores{tag}")
    sessions(engine, b, d["bea"], d["b_dept"], store, [("Thursday", "09:00", "10:00", "OPD", "active")])

    # Gamma: nothing but a name.
    staff(engine, c, "Doctor", "Gita", f"Nobody{tag}")

    # The Alpha website, as its owner left it.
    stats = [{"value": "99", "label": "Awards"}, {"value": "", "label": "x"}, "junk",
             {"value": "7+", "label": " Years  here "}]
    for key, enabled, content in (
            ("hero", True, {"heroImage": "/public/uploads/hero.png", "stats": stats}),
            ("services", True, {"title": f"Our  services {tag}", "items": [
                {"title": "Scans", "description": " MRI "}, {"name": "Lab"}, {"title": 5},
                {"title": ""}, 3] + [{"title": f"S{n}"} for n in range(15)]}),
            ("about", True, {"title": "A" * 200, "description": "About text", "image": "http://x/y.png",
                             "features": [{"title": "Fast"}]}),
            ("testimonials", True, {"items": [
                {"name": "Zed", "text": "Great", "rating": 4.5}, {"name": "Yan", "text": "Ok", "rating": "3"},
                {"name": "Xi", "text": "Bad", "rating": 9}, {"name": "Wu", "text": "Nil"},
                {"name": "", "text": "x"}]}),
            ("cta", False, {"phone": "1"})):
        run_sql(engine, 'INSERT INTO cms_landing_sections ("tenantId", "sectionKey", enabled,'
                        ' "sortOrder", content) VALUES (:t, :k, :e, 1, CAST(:c AS jsonb))',
                t=a, k=key, e=enabled, c=json.dumps(content))
    # Beta still shows the product's sample content, which must be dropped.
    samples = json.load(open(os.path.join("app", "modules", "cms_landing", "defaults.json"),
                             encoding="utf-8"))["sections"]
    for section in samples:
        if section["sectionKey"] in ("hero", "testimonials", "about", "services"):
            run_sql(engine, 'INSERT INTO cms_landing_sections ("tenantId", "sectionKey", enabled,'
                            ' "sortOrder", content) VALUES (:t, :k, true, 1, CAST(:c AS jsonb))',
                    t=b, k=section["sectionKey"], c=json.dumps(section["content"]))
    return d


def run(client, d, address: str):
    log = []

    def get(step, path, **kwargs):
        response = client.request("GET", BASE + path, headers={"x-real-ip": fresh_ip()}, **kwargs)
        log.append((step, response.status_code, response.json()))
        return response.json()

    tag, slugs = d["tag"], d["slugs"]
    get("filters", "/filters")
    get("hospitals", "")
    get("hospitals default", "/hospitals")
    get("hospitals page 2", "/hospitals?page=2&limit=5")
    get("hospitals last", "/hospitals?page=9999&limit=48")
    get("hospitals newest", "/hospitals?sortBy=newest&limit=5")
    get("hospitals name desc", "/hospitals?sortBy=name_desc&limit=5")
    get("hospitals name", "/hospitals?sortBy=name&limit=5")
    for step, query in {
            "tag": f"search={tag}&limit=48", "tag desc": f"search={tag}&sortBy=name_desc&limit=48",
            "tag newest": f"search={tag}&sortBy=newest&limit=48",
            "by doctor": f"search=Mehta{tag}", "by specialty": f"search=Cardiology {tag}",
            "by branding name": f"search=Alpha Hospital {tag}", "by tagline": "search=Care first",
            "by city": f"search=jaipur{tag}", "wildcard": "search=%25", "underscore": "search=_",
            "padded": f"search=%20{tag}%20&limit=48", "blank": "search=%20&limit=2",
            "city": f"city=JAIPUR{tag}", "city padded": f"city=%20{city_of(tag)}%20",
            "private city": f"city=Delhi{tag}", "closed city": f"city=Closed{tag}",
            "hosted city": f"city=Hosted{tag}", "hidden city": f"city=Hiddenville{tag}",
            "specialty": f"specialty=cardiology {tag}", "specialty dept": f"specialty=orthopaedics {tag}",
            "specialty billing": f"specialty=Billing {tag}", "specialty closed": f"specialty=closed {tag}",
            "specialty hidden": f"specialty=Hidden {tag}", "specialty none": "specialty=Nothing",
            "specialty dermatology": f"specialty=Dermatology {tag}",
            "both": f"city={city_of(tag)}&specialty=Cardiology {tag}&search={tag}",
            "both no match": f"city=Pune{tag}&specialty=Cardiology {tag}",
            "long": "search=" + "s" * 81, "long ok": "search=" + "s" * 80,
            "limit 49": "limit=49", "limit 48": "limit=48", "limit 0": "limit=0",
            "limit empty": "limit=", "limit text": "limit=abc", "limit float": "limit=2.5",
            "limit exp": "limit=1e1", "limit hex": "limit=0x5", "limit spaced": "limit=%203%20",
            "limit twice": "limit=2&limit=3", "page 0": "page=0", "page big": "page=10001",
            "page text": "page=x", "page negative": "page=-1", "page twice": "page=1&page=2",
            "sort bad": "sortBy=oldest", "sort empty": "sortBy=", "sort doctor": "sortBy=fee_low",
            "unknown": "foo=1", "hospital filter": "hospital=a", "tenant": f"tenantId={d['a']}",
            "everything bad": "search=" + "s" * 81 + "&page=0&limit=99&sortBy=x&zz=1&city=" + "c" * 81,
            "text twice": "search=a&search=b", "specialty twice": "specialty=a&specialty=b"}.items():
        get(f"hospitals {step}", "/hospitals?" + query)
    for step, slug in {
            "a": slugs["a"], "a upper": slugs["a"].upper(), "a padded": f"%20{slugs['a']}%20",
            "b": slugs["b"], "c": slugs["c"], "unknown": "nobody-here",
            "suspended": d["hidden"]["suspended"], "inactive": d["hidden"]["inactive"],
            "admin type": d["hidden"]["admin"], "operator": d["hidden"]["operator"],
            "hosted": d["hidden"]["hosted"], "deleted": d["hidden"]["deleted"],
            "admin slug": "admin", "bad underscore": "ab_c", "bad dash": "-ab", "bad end": "ab-",
            "too long": "a" * 64, "longest": "a" * 63, "dot": "a.b", "empty space": "%20",
            "single": "a"}.items():
        get(f"hospital {step}", f"/hospitals/{slug}")

    for step, query in {
            "default": "", "page 2": "page=2&limit=5", "last": "page=9999",
            "a": f"hospital={slugs['a']}", "a upper": f"hospital={slugs['a'].upper()}",
            "b": f"hospital={slugs['b']}&limit=48", "c": f"hospital={slugs['c']}",
            "hidden": f"hospital={d['hidden']['suspended']}", "unknown hospital": "hospital=nobody",
            "bad hospital": "hospital=a_b", "long hospital": "hospital=" + "a" * 64,
            "hospital twice": "hospital=a&hospital=b", "blank hospital": "hospital=%20",
            "sort experience": f"hospital={slugs['a']}&sortBy=experience",
            "sort experience b": f"hospital={slugs['b']}&sortBy=experience",
            "sort fee low": f"hospital={slugs['a']}&sortBy=fee_low",
            "sort fee high": f"hospital={slugs['a']}&sortBy=fee_high",
            "sort fee b": f"hospital={slugs['b']}&sortBy=fee_high",
            "sort name": f"hospital={slugs['a']}&sortBy=name",
            "sort hospital": "sortBy=name_desc", "sort bad": "sortBy=newest",
            "search name": f"search=Mehta{tag}", "search first": f"search=asha&hospital={slugs['a']}",
            "search specialization": f"search=cardiology {tag}", "search qualification": "search=MD",
            "search department": f"search=Orthopaedics {tag}", "search hospital name": f"search=Alpha Care {tag}",
            "search branding": f"search=Alpha Hospital {tag}",
            "search condition": f"search=angina {tag}", "search condition hidden": "search=Secret",
            "search wildcard": "search=%25", "search underscore": "search=_",
            "specialty": f"specialty=Cardiology {tag}", "specialty dept": f"specialty=orthopaedics {tag}",
            "specialty dermatology": f"specialty=dermatology {tag}",
            "city home": f"city={city_of(tag)}&hospital={slugs['a']}",
            "city scheduled": f"city={city_of(tag)}", "city hospital": f"city=Pune{tag}",
            "city private": f"city=Stores{tag}", "city none": f"city=Delhi{tag}",
            "city and specialty": f"city=pune{tag}&specialty=Dermatology {tag}",
            "limit 1": f"hospital={slugs['a']}&limit=1", "limit 49": "limit=49",
            "page text": "page=x", "unknown": "foo=1", "both bad": "limit=0&sortBy=x&zz=1"}.items():
        get(f"doctors {step}", "/doctors" + ("?" + query if query else ""))
    ids = {key: d[key] for key in (
        "asha", "bina", "chetan", "dev", "asha2", "asha3", "asha4", "asha5", "bea", "bea_dept",
        "nurse", "nofirst", "gone", "deleted", "noprofile")}
    for name, doctor_id in ids.items():
        get(f"doctor {name}", f"/doctors/{doctor_id}")
    for step, doctor_id in {"unknown": NOBODY, "bad": "abc", "short": "1234", "upper": d["asha"].upper(),
                            "not v4": "11111111-1111-1111-1111-111111111111",
                            "braces": "{" + d["asha"] + "}"}.items():
        get(f"doctor {step}", f"/doctors/{doctor_id}")
    get("doctor trailing slash", f"/doctors/{d['asha']}/")
    get("unknown path", "/nothing")
    response = client.post(BASE + "/hospitals", headers={"x-real-ip": fresh_ip()}, json={})
    log.append(("hospitals POST", response.status_code, response.json()))

    # 60 a minute per route; the 61st is refused. The same address, a route of its own.
    for n in range(62):
        response = client.get(BASE + "/doctors?limit=1", headers={"x-real-ip": address})
        if n >= 58:
            log.append((f"limit {n}", response.status_code,
                        response.json() if response.status_code == 429 else "ok"))
    response = client.get(BASE + "/filters", headers={"x-real-ip": address})
    log.append(("other route after limit", response.status_code, response.json()["message"]))
    return log


def city_of(tag):
    return f"Jaipur{tag}"


@pytest.fixture(scope="module")
def data(app):
    return build(app.state.engine)


@pytest.fixture(scope="module")
def results(app, data):
    client = TestClient(app, raise_server_exceptions=False)
    log = run(client, data, f"10.{os.getpid() % 200}.250.1")
    return {step: (status, body) for step, status, body in log}, log


def test_listing(results, data):
    found, _ = results
    tag = data["tag"]
    assert [h["name"] for h in found["hospitals tag"][1]["data"]] == [
        f"Alpha Hospital {tag}", "Gamma Hospital", f"Beta Clinic {tag}"]
    assert found["hospital a"][0] == 200 and found["hospital suspended"][0] == 404
    assert found["doctor asha"][0] == 200 and found["doctor nurse"][0] == 404
    assert found["doctors a"][1]["meta"]["totalItems"] == 4
    assert found["limit 61"][0] == 429


@pytest.mark.skipif(not os.environ.get("NEST_URL"), reason="NEST_URL not set")
def test_matches_nestjs(app, data, results):
    _, ours = results
    with httpx.Client(base_url=os.environ["NEST_URL"], timeout=120) as client:
        theirs = run(client, data, f"10.{os.getpid() % 200}.251.1")
    assert len(theirs) == len(ours)
    assert not (found := differences(theirs, dict((s, (st, b)) for s, st, b in ours))), found
