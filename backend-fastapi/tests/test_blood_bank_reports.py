"""Reports, dashboard, audit, traceability, QR and labels.

Every route here reads, so one seeded pair of clinics is queried on both servers and
the answers are compared directly. Clinic B holds the same kind of rows, tagged ZZB:
none of them may ever show up for clinic A. NestJS comparisons need NEST_URL.
"""

import base64
import itertools
import json
import os
import re
import uuid
import zlib
from datetime import UTC, date, datetime, timedelta

import httpx
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import text

from app.modules.blood_bank_qr.service import blood_bank_qr_render_service as render
from app.modules.blood_bank_reports.entity.blood_bank_reports_registry_entity import REPORTS
from tests import blood_bank_support as bb
from tests import scenario
from tests.test_tax_rates import app, pytestmark  # noqa: F401

NEST = os.environ.get("NEST_URL")
needs_nest = pytest.mark.skipif(not NEST, reason="NEST_URL not set")
_ip = itertools.count(1)


def add(engine, table: str, **values) -> str:
    params, marks = {}, []
    for index, (column, value) in enumerate(values.items()):
        if isinstance(value, (dict, list)):
            params[f"v{index}"] = json.dumps(value)
            marks.append(f"CAST(:v{index} AS jsonb)")
        else:
            params[f"v{index}"] = value
            marks.append(f":v{index}")
    columns = ", ".join(f'"{c}"' for c in values)
    return bb.one(engine, f"INSERT INTO {table} ({columns}) VALUES ({', '.join(marks)})",
                  **params)


def populate(engine, tag: str) -> dict:
    """One clinic with a row (or several) behind every report, dashboard figure and
    traceability section."""
    clinic = bb.seed(engine)
    tenant, who = clinic["tenant"], clinic["users"]["director"]
    other = clinic["users"]["checker"]
    now = datetime.now().replace(microsecond=0)
    utc = datetime.now(UTC).replace(microsecond=0, tzinfo=None)
    ago = lambda days=0, hours=0: now - timedelta(days=days, hours=hours)
    stamps = itertools.count(1)
    ids: dict = {"clinic": clinic}

    def row(table, **values):
        # createdAt is UTC wall-clock and distinct, so every ordering is decided.
        values.setdefault("createdAt", utc - timedelta(minutes=30 * next(stamps)))
        return add(engine, table, tenantId=tenant, **values)

    def number(kind, n):
        return f"{tag}-{kind}-{n}"

    bank = row("blood_banks", code=f"{tag}-CENTRAL", name=f"{tag} Central Bank",
               branchId=clinic["branch"])
    annex = row("blood_banks", code=f"{tag}-ANNEX", name=f"{tag} Annex")
    patient = bb.patient(engine, clinic, f"{tag} Patient One")
    patient2 = bb.patient(engine, clinic, f"=HYPERLINK({tag}), Two")
    department = add(engine, "departments", tenantId=tenant, name=f"{tag} Surgery")
    store = row("blood_bank_storage_locations", bloodBankId=bank, level="AREA", code="A1",
                name=f"{tag} Cold room", deletedAt=utc)
    row("blood_bank_settings", values={"nearExpiryHours": 48, "criticalStockThreshold": 2})
    for kind, code, klass in (("DISPOSAL_REASON", "BROKEN", "DAMAGED"),
                              ("DISPOSAL_REASON", "EXPIRED", None),
                              ("WASTAGE_REASON", "SPILT", "DAMAGED"),
                              ("WASTAGE_REASON", "STORAGE", None)):
        row("blood_bank_masters", type=kind, code=code, name=code.title(),
            config={"reasonClass": klass} if klass else {})
    row("blood_bank_donation_rules", name=f"{tag} Whole blood", donationType="VOLUNTARY",
        intervalValue=3, intervalUnit="MONTHS", effectiveFrom=date.today() - timedelta(90),
        bloodBankId=bank, isActive=True)
    row("blood_bank_donation_rules", name=f"{tag} Any", intervalValue=60, intervalUnit="DAYS",
        effectiveFrom=date.today() - timedelta(200), isActive=False)

    today = date.today()
    donors = []
    for n, (group, extra) in enumerate((
        ("A+", dict(totalDonations=3, lastDonationDate=today - timedelta(100),
                    nextEligibleDate=today - timedelta(10), eligibilityStatus="ELIGIBLE")),
        ("O-", dict(totalDonations=1, lastDonationDate=today - timedelta(5),
                    nextEligibleDate=today + timedelta(3),
                    eligibilityStatus="TEMPORARILY_DEFERRED",
                    deferredUntil=today + timedelta(3), deferralReason="Low Hb")),
        ("B+", dict(totalDonations=0, eligibilityStatus="PERMANENTLY_DEFERRED",
                    deferralReason="History")),
        ("AB+", dict(totalDonations=0, eligibilityStatus="PENDING_REVIEW", status="INACTIVE",
                     nextEligibleDate=today + timedelta(40))),
    ), 1):
        donors.append(row("blood_bank_donors", donorNumber=number("DN", n),
                          fullName=f"{tag} Donor {n}", dateOfBirth=date(1990, 1, n),
                          gender="MALE", bloodGroup=group, contactNumber=f"9{n}", **extra))
    row("blood_bank_donors", donorNumber=number("DN", 9), fullName=f"{tag} Gone",
        dateOfBirth=date(1980, 1, 1), gender="MALE", bloodGroup="A+", deletedAt=utc)

    collections, units = [], []
    for n, (donor, group, status, when, unit_status, home) in enumerate((
        (0, "A+", "COMPLETED", ago(hours=1), "PROCESSED", bank),
        (0, "A+", "COMPLETED", ago(days=40), "PROCESSED", bank),
        (1, "O-", "COMPLETED", ago(days=400), "REJECTED", annex),
        (1, "O-", "ABORTED", ago(days=2, hours=3), None, bank),
        (0, "A+", "COMPLETED", ago(days=3), "QUARANTINE", bank),
    ), 1):
        assessment = row("blood_bank_donor_assessments", donorId=donors[donor],
                         bloodBankId=home, assessedByUserId=who, status="ELIGIBLE")
        collections.append(row(
            "blood_bank_collections", collectionNumber=number("COL", n), donorId=donors[donor],
            bloodBankId=home, assessmentId=assessment, collectedAt=when, bloodGroup=group,
            volumeMl=450, collectionType="WHOLE_BLOOD", donationType="VOLUNTARY",
            collectorUserId=who, status=status))
        if unit_status:
            units.append(row(
                "blood_bank_units", unitNumber=number("U", n), qrToken=uuid.uuid4().hex,
                collectionId=collections[-1], donorId=donors[donor], bloodBankId=home,
                bloodGroup=group, volumeMl=450, collectedAt=when, status=unit_status,
                releasedAt=ago(days=1) if unit_status == "PROCESSED" else None,
                releasedByUserId=who, version=1,
                rejectionReason="Reactive" if unit_status == "REJECTED" else None))
    u1, u2, u3, u4 = units

    for n, (unit, test, status, verified) in enumerate((
        (u1, "HIV", "ACCEPTABLE", True), (u1, "HBV", "ACCEPTABLE", True),
        (u2, "HIV", "PENDING", False), (u3, "HCV", "REACTIVE", True),
        (u4, "HIV", "REJECTED", False), (u4, "HBV", "CANCELLED", False),
    ), 1):
        row("blood_bank_tests", unitId=unit, testType=test, resultStatus=status,
            result=None if status == "PENDING" else "value", labReference=number("LAB", n),
            performedByUserId=who, performedAt=None if status == "PENDING" else ago(days=2, hours=n),
            verifiedByUserId=other if verified else None,
            verifiedAt=ago(days=1, hours=n) if verified else None)
    for n, (donor, status) in enumerate(((0, "ACCEPTABLE"), (1, "REACTIVE")), 1):
        row("blood_bank_donor_screenings", screeningNumber=number("SCR", n),
            donorNumberRef=number("DN", donor + 1), donorId=donors[donor], bloodBankId=bank,
            testType="HB", resultStatus=status, result="13.5", performedByUserId=who,
            screenedAt=ago(days=n), sampleId=f"S{n}", verifiedAt=ago(days=n, hours=-1))

    components = []
    for n, (unit, code, status, expires, home) in enumerate((
        (u1, "PRBC", "AVAILABLE", now + timedelta(hours=20), bank),
        (u1, "FFP", "ISSUED", now + timedelta(days=30), bank),
        (u1, "PLT", "RESERVED", now + timedelta(hours=40), bank),
        (u2, "PRBC", "QUARANTINE", now + timedelta(days=10), bank),
        (u2, "FFP", "EXPIRED", ago(hours=1), bank),
        (u2, "PLT", "DISPOSED", ago(days=9), bank),
        (u3, "PRBC", "DISPOSAL_PENDING", now + timedelta(days=5), annex),
        (u1, "CRYO", "AVAILABLE", now + timedelta(days=60), bank),
        (u2, "CRYO", "TRANSFUSED", now + timedelta(days=60), bank),
    ), 1):
        components.append(row(
            "blood_bank_components", componentNumber=number("CMP", n), qrToken=uuid.uuid4().hex,
            unitId=unit, componentCode=code, bloodBankId=home,
            bloodGroup="O-" if unit == u3 else "A+", volumeMl=200 + n, status=status,
            collectedAt=ago(days=2), processedAt=ago(days=1, hours=n), expiresAt=expires,
            storageLocationId=store if n == 1 else None, version=1))
    c1, c2, c3, c4, c5, c6, c7, _c8, c9 = components
    row("blood_bank_components", componentNumber=number("CMP", 99), qrToken=uuid.uuid4().hex,
        unitId=u1, componentCode="PRBC", bloodBankId=bank, bloodGroup="A+", status="AVAILABLE",
        collectedAt=ago(days=2), processedAt=ago(days=1), expiresAt=now, version=1,
        deletedAt=utc)

    for n, status in enumerate(("RETURNED", "TRANSFERRED", "REJECTED"), 20):
        row("blood_bank_components", componentNumber=number("CMP", n), qrToken=uuid.uuid4().hex,
            unitId=u2, componentCode="PRBC", bloodBankId=bank, bloodGroup="A+", status=status,
            collectedAt=ago(days=2), processedAt=ago(days=3, hours=n),
            expiresAt=now + timedelta(days=50), version=1)

    requests = []
    for n, (who_for, code, group, status, priority) in enumerate((
        (patient, "PRBC", "A+", "SUBMITTED", "ROUTINE"),
        (patient, "FFP", "A+", "PARTIALLY_FULFILLED", "URGENT"),
        (patient2, "PRBC", "O-", "PENDING", "EMERGENCY"),
        (patient2, "PLT", "A+", "FULFILLED", "ROUTINE"),
        (patient, "PRBC", "B+", "REJECTED", "ROUTINE"),
        (patient, "PRBC", "B+", "APPROVED", "ROUTINE"),
        (patient, "PRBC", "B+", "CANCELLED", "ROUTINE"),
        (patient, "PRBC", "B+", "COMPLETED", "ROUTINE"),
    ), 1):
        requests.append(row(
            "blood_bank_requests", requestNumber=number("REQ", n), patientId=who_for,
            componentCode=code, bloodGroup=group, quantity=n, fulfilledQuantity=1,
            priority=priority, requiredAt=ago(days=-1, hours=n), requestedByUserId=who,
            status=status, bloodBankId=bank if n != 3 else annex,
            departmentId=department if n % 2 else None, wardName="W1" if n < 4 else None,
            doctorUserId=who if n < 3 else None))
    for n, (component, status) in enumerate(
            ((c2, "COMPATIBLE"), (c3, "INCOMPATIBLE"), (c4, "PENDING"), (c1, "CANCELLED")), 1):
        row("blood_bank_cross_matches", crossMatchNumber=number("XM", n),
            requestId=requests[min(n, 3) - 1], patientId=patient, componentId=component,
            sampleReference=f"SR{n}", status=status, performedByUserId=who,
            performedAt=ago(days=1, hours=n))
    row("blood_bank_reservations", reservationNumber=number("RSV", 1), requestId=requests[0],
        patientId=patient, componentId=c3, reservedByUserId=who, reservedAt=ago(hours=5),
        status="ACTIVE")
    issues = []
    for n, (component, request, status) in enumerate(
            ((c2, 1, "ISSUED"), (c9, 3, "TRANSFUSED"), (c4, 0, "RETURNED")), 1):
        issues.append(row(
            "blood_bank_issues", issueNumber=number("ISS", n), requestId=requests[request],
            patientId=patient, componentId=component,
            unitId=u1 if component == c2 else u2, issuedByUserId=who, authorizedByUserId=other,
            issuedAt=ago(hours=n) if n == 1 else ago(days=20 * n), status=status,
            receivingDepartmentId=department if n == 1 else None))
    row("blood_bank_returns", returnNumber=number("RET", 1), issueId=issues[2],
        requestId=requests[0], patientId=patient, componentId=c4, returnedByUserId=who,
        reason="UNUSED", status="EVALUATED", finalOutcome="QUARANTINE", evaluation="ok",
        evaluatedAt=ago(days=1), returnedAt=ago(days=2))
    for n, outcome in enumerate(("AVAILABLE", "DISPOSAL_PENDING"), 2):
        row("blood_bank_returns", returnNumber=number("RET", n), issueId=issues[0],
            requestId=requests[1], patientId=patient2, componentId=c2, returnedByUserId=who,
            reason="DELAY", status="EVALUATED", finalOutcome=outcome, returnedAt=ago(days=n + 2))
    for n, reason in enumerate(("storage_failure", "RETURNED_UNUSABLE"), 8):
        row("blood_bank_disposals", disposalNumber=number("DSP", n), unitId=u3, bloodBankId=annex,
            bloodGroup="O-", reasonCode=reason, previousStatus="EXPIRED", status="REJECTED",
            requestedByUserId=who, requestedAt=ago(days=n))
    for n, reason in enumerate(("EXPIRED", "PROCESSING", "RETURNED_UNUSABLE"), 8):
        row("blood_bank_wastage", wastageNumber=number("WST", n), unitId=u3, bloodBankId=annex,
            componentCode="PRBC", bloodGroup="O-", volumeMl=n, reasonCode=reason,
            wastedAt=ago(days=n), reportedByUserId=who, status="RECORDED")
    for n, entity in enumerate(
            ("donor_assessment", "donor_screening", "collection", "test", "reservation", "issue",
             "return", "transfusion", "transfusion_reaction", "transfer", "disposal",
             "wastage"), 20):
        add(engine, "activity_logs", tenantId=tenant, actorUserId=who, actorNamespace="TENANT",
            action="STATUS_CHANGE" if entity == "issue" else "CREATE",
            entityType=f"blood_bank_{entity}", entityId=bank,
            createdAt=utc - timedelta(days=8, minutes=n))
    transfusion = row(
        "blood_bank_transfusions", transfusionNumber=number("TF", 1), patientId=patient,
        requestId=requests[3], issueId=issues[1], componentId=c9, unitId=u2,
        startedAt=ago(hours=2), endedAt=ago(hours=1), status="COMPLETED", recordedByUserId=who)
    row("blood_bank_transfusions", transfusionNumber=number("TF", 2), patientId=patient2,
        requestId=requests[1], issueId=issues[0], componentId=c2, unitId=u1,
        startedAt=ago(days=45), status="STOPPED", recordedByUserId=who)
    row("blood_bank_transfusion_reactions", reactionNumber=number("RX", 1),
        transfusionId=transfusion, patientId=patient, unitId=u2, occurredAt=ago(hours=1),
        category="FEBRILE", reportedByUserId=who, investigationStatus="REPORTED")
    for n, (status, source, target) in enumerate(
            (("DISPATCHED", bank, annex), ("RECEIVED", annex, bank), ("REJECTED", bank, annex),
             ("CANCELLED", bank, annex)), 1):
        transfer = row("blood_bank_transfers", transferNumber=number("TR", n),
                       sourceBloodBankId=source, destinationBloodBankId=target,
                       requestedByUserId=who, status=status, reason="STOCK",
                       dispatchedAt=ago(days=n))
        row("blood_bank_transfer_items", transferId=transfer, componentId=c4 if n < 3 else c1,
            receivedAt=ago(days=1) if status == "RECEIVED" else None)
    for n, (component, unit, status, reason, disposed) in enumerate((
        (c6, u2, "DISPOSED", "BROKEN", ago(hours=1)), (c7, u3, "PENDING", "EXPIRED", None),
        (None, u3, "APPROVED", "REACTIVE", None), (c5, u2, "UNDER_REVIEW", "EXPIRED", None),
    ), 1):
        row("blood_bank_disposals", disposalNumber=number("DSP", n), componentId=component,
            unitId=unit, bloodBankId=bank, bloodGroup="A+", reasonCode=reason,
            previousStatus="EXPIRED", status=status, requestedByUserId=who,
            requestedAt=ago(days=n), disposedAt=disposed)
    for n, (status, reason, when) in enumerate((
        ("RECORDED", "SPILT", ago(hours=3)), ("APPROVED", "STORAGE", ago(days=70)),
        ("REJECTED", "SPILT", ago(days=1)),
    ), 1):
        row("blood_bank_wastage", wastageNumber=number("WST", n), componentId=c5, unitId=u2,
            bloodBankId=bank, componentCode="FFP", bloodGroup="A+", volumeMl=100 * n,
            reasonCode=reason, wastedAt=when, reportedByUserId=who, status=status)
    for n, (component, kind, when) in enumerate(
            ((c5, "EXPIRED", ago(hours=1)), (c6, "EXPIRED", ago(days=9)),
             (c1, "NEAR_EXPIRY", ago(hours=2))), 1):
        row("blood_bank_expiry_events", componentId=component, unitId=u2 if n < 3 else u1,
            bloodBankId=bank, eventType=kind, expiresAt=when, occurredAt=when,
            newStatus="EXPIRED" if n == 1 else None)
    for n, (event, component) in enumerate(
            (("COLLECTED", None), ("RELEASED", None), ("ISSUED", c2)), 1):
        row("blood_bank_unit_events", unitId=u1, componentId=component, eventType=event,
            toStatus="X", actorUserId=who, data={"n": n, "password": "secret"},
            occurredAt=ago(days=3, hours=-n))
    for n, (action, entity, entity_id) in enumerate((
        ("CREATE", "blood_bank_donor", donors[0]), ("STATUS_CHANGE", "blood_bank_unit", u1),
        ("UPDATE", "blood_bank_setting", bank), ("CREATE", "blood_bank_request", requests[0]),
        ("STATUS_CHANGE", "blood_bank_component", c1), ("CREATE", "patient", patient),
    ), 1):
        add(engine, "activity_logs", tenantId=tenant, actorUserId=who if n % 2 else other,
            actorNamespace="TENANT", action=action, entityType=entity, entityId=entity_id,
            newData={"name": f"{tag} {n}", "password": "secret"}, ip="10.0.0.1",
            requestId=number("RID", n), createdAt=utc - timedelta(days=n))

    ids.update(bank=bank, annex=annex, patient=patient, donor=donors[0], unit=u1,
               units=units, components=components, department=department, user=who)
    ids["unit_token"] = bb.rows(engine, 'SELECT "qrToken" FROM blood_bank_units WHERE id = :i',
                                i=u1)[0][0]
    ids["component_token"] = bb.rows(
        engine, 'SELECT "qrToken" FROM blood_bank_components WHERE id = :i', i=c1)[0][0]
    return ids


@pytest.fixture(scope="module")
def world(app):  # noqa: F811
    engine = app.state.engine
    a, b = populate(engine, "AAA"), populate(engine, "ZZB")
    client = TestClient(app)
    nest = httpx.Client(base_url=NEST, timeout=60) if NEST else None
    yield {"a": a, "b": b, "client": client, "nest": nest, "engine": engine}
    if nest:
        nest.close()


def send(server, ids, path, method="GET", who="director", **kwargs):
    n = next(_ip)
    headers = {**scenario.headers(ids["clinic"], who),
               "x-real-ip": f"10.{uuid.uuid4().int % 250}.{n // 250}.{n % 250}"}
    return server.request(method, bb.BASE + path, headers=headers, **kwargs)


def body_of(response):
    if "json" in response.headers.get("content-type", ""):
        return response.json()
    return response.text


def normal(body):
    """Drops what legitimately differs: the server's own clock, host and QR drawing."""
    if isinstance(body, dict):
        return {k: "<x>" if k in ("generatedAt", "qrPngDataUrl", "qrSvg", "path", "timestamp")
                and isinstance(v, str) else normal(v) for k, v in body.items()}
    if isinstance(body, list):
        return [normal(v) for v in body]
    return body


def delta(nest, ours, at=""):
    if isinstance(nest, dict) and isinstance(ours, dict):
        return [line for k in {**nest, **ours}
                for line in delta(nest.get(k, "<none>"), ours.get(k, "<none>"), f"{at}.{k}")]
    if isinstance(nest, (list, tuple)) and isinstance(ours, (list, tuple)) \
            and len(nest) == len(ours):
        return [line for i, (a, b) in enumerate(zip(nest, ours))
                for line in delta(a, b, f"{at}[{i}]")]
    return [] if nest == ours else [f"{at}: nest={str(nest)[:300]!r} ours={str(ours)[:300]!r}"]


def check(world, paths, who="director", expect=200, tenant="a"):
    """Each path: FastAPI answers `expect`, leaks nothing, and NestJS answers the same."""
    ids, wrong = world[tenant], []
    for path in paths:
        ours = send(world["client"], ids, path, who=who)
        if expect is not None and ours.status_code != expect:
            wrong.append(f"{path}\n  status {ours.status_code} {ours.text[:600]}")
            continue
        assert "ZZB" not in ours.text or tenant == "b", f"other clinic's data: {path}"
        if not world["nest"]:
            continue
        theirs = send(world["nest"], ids, path, who=who)
        left = (theirs.status_code, normal(body_of(theirs)))
        right = (ours.status_code, normal(body_of(ours)))
        if left != right:
            wrong.append(f"{path}\n  " + "\n  ".join(delta(left, right)[:6]))
    assert not wrong, f"{len(wrong)} of {len(paths)} differ:\n" + "\n".join(wrong[:8])


# --- reports ----------------------------------------------------------------

def test_catalog(world):
    check(world, ["/reports/catalog"])
    assert len(REPORTS) == len(set(REPORTS))


def test_every_report(world):
    check(world, [f"/reports/{key}" for key in REPORTS])


def test_every_report_has_rows(world):
    """A report that returns nothing would compare equal trivially."""
    empty = [key for key in REPORTS
             if not send(world["client"], world["a"], f"/reports/{key}").json()["data"]]
    assert not empty, f"{len(empty)} empty: {' '.join(empty)}"
    # Aggregates count this clinic's rows only (clinic B holds as many again).
    stock = send(world["client"], world["a"], "/reports/component-stock?limit=100").json()["data"]
    assert sum(r["count"] for r in stock) == 12


def test_report_filters_sorting_and_paging(world):
    a = world["a"]
    today = date.today()
    check(world, [
        f"/reports/inventory-current?bloodBankId={a['bank']}&bloodGroup=A%2B&componentCode=PRBC",
        "/reports/inventory-current?sortBy=expiresAt:ASC&limit=2&page=2",
        "/reports/inventory-current?search=cmp-1&sortBy=nope:ASC",
        "/reports/component-stock?limit=2&page=2",
        "/reports/component-stock?sortBy=componentCode:DESC",
        "/reports/component-stock?sortBy=count:ASC",
        "/reports/component-stock?limit=2&page=9",
        "/reports/inventory-group-stock?bloodGroup=O-",
        f"/reports/donor-master?donorId={a['donor']}",
        f"/reports/donor-master?from={today - timedelta(2)}&to={today}",
        "/reports/donor-master?search=DN-2&sortBy=donorNumber:ASC",
        f"/reports/donor-donation-history?from={today - timedelta(60)}&status=COMPLETED",
        f"/reports/donor-donation-history?userId={a['user']}&collectionNumber=AAA-COL-1",
        "/reports/interval-eligible-soon?withinDays=3",
        "/reports/interval-eligible-soon?withinDays=1",
        f"/reports/request-all?departmentId={a['department']}&sortBy=requestNumber:ASC",
        f"/reports/request-all?patientId={a['patient']}&doctorUserId={a['user']}",
        "/reports/request-all?requestNumber=AAA-REQ-2",
        f"/reports/transfer-all?bloodBankId={a['annex']}",
        "/reports/transfer-all?reasonCode=STOCK&limit=1&page=2",
        "/reports/disposal-history?reasonCode=BROKEN",
        "/reports/testing-test-wise?unitNumber=AAA-U-1",
        "/reports/audit-approvals?status=STATUS_CHANGE",
        f"/reports/audit-donor?userId={a['user']}",
        "/reports/wastage-total?limit=100",
    ])


def test_report_refusals(world):
    check(world, [
        "/reports/donor-master?componentCode=PRBC",
        "/reports/donor-master?withinDays=3",
        "/reports/donor-master?from=2026-02-02&to=2026-01-01",
        "/reports/donor-master?from=nonsense",
        "/reports/donor-master?limit=101",
        "/reports/donor-master?limit=0&page=0",
        "/reports/donor-master?bogus=1",
        "/reports/donor-master?sortBy=gender:ASC&sortBy=status:ASC",
        "/reports/donor-master?filter.status=ACTIVE",
        "/reports/donor-master?searchBy=donorNumber",
        "/reports/donor-master?bloodGroup=Q&bloodBankId=x&status=lower",
        "/reports/interval-eligible-soon?withinDays=91",
        "/reports/Bad_Key",
    ], expect=400)
    check(world, ["/reports/no-such-report"], expect=404)
    check(world, ["/reports/donor-master", "/reports/catalog"], who="nobody", expect=403)


def test_report_columns_follow_phi_permissions(world):
    a = world["a"]
    bb.seed_user(world["engine"], a["clinic"], "plain", slugs=["tenant:blood_bank.report:read"])
    check(world, ["/reports/donor-master", "/reports/issue-all", "/reports/request-all"],
          who="plain")
    keys = send(world["client"], a, "/reports/donor-master", who="plain").json()["data"][0]
    assert "fullName" not in keys and "contactNumber" not in keys


def test_reports_need_their_settings(world):
    engine = world["engine"]
    fresh = {"clinic": bb.seed(engine)}
    for key in ("inventory-near-expiry", "inventory-critical-stock"):
        ours = send(world["client"], fresh, f"/reports/{key}")
        assert ours.status_code == 400
        if world["nest"]:
            theirs = send(world["nest"], fresh, f"/reports/{key}")
            assert normal(theirs.json()) == normal(ours.json())


def _export_audit(engine, ids):
    return bb.rows(engine, 'SELECT action, "entityType", "entityId", "newData" FROM activity_logs'
                           ' WHERE "tenantId" = :t AND action = \'EXPORT\''
                           ' ORDER BY "createdAt" DESC LIMIT 1', t=ids["clinic"]["tenant"])[0]


def test_csv_export(world):
    a, engine = world["a"], world["engine"]
    for query in ("donor-master/export", "issue-all/export?format=csv",
                  "component-expiry/export", "component-stock/export?limit=2",
                  "inventory-critical-stock/export", "donor-donor-wise-count/export",
                  "request-all/export?limit=3", "testing-turnaround-time/export",
                  f"inventory-current/export?bloodBankId={a['bank']}"):
        ours = send(world["client"], a, f"/reports/{query}")
        assert ours.status_code == 200, ours.text
        assert "ZZB" not in ours.text
        audited = _export_audit(engine, a)
        assert audited[:2] == ["EXPORT", "blood_bank_report"]
        if world["nest"]:
            theirs = send(world["nest"], a, f"/reports/{query}")
            assert theirs.content == ours.content, f"{query}\n{theirs.text}\n{ours.text}"
            for header in ("content-type", "content-disposition", "cache-control",
                           "x-report-truncated"):
                assert theirs.headers[header] == ours.headers[header], (query, header)
            assert _export_audit(engine, a) == audited, query
    patients = send(world["client"], a, "/reports/request-patient-wise/export")
    assert patients.status_code == 200
    assert "'=HYPERLINK(AAA)" in send(world["client"], a, "/reports/issue-all/export").text \
        or "'=HYPERLINK(AAA)" in send(world["client"], a, "/reports/request-all/export").text
    check(world, ["/reports/donor-master/export?format=pdf",
                  "/reports/donor-master/export?limit=10001"], expect=400)
    check(world, ["/reports/donor-master/export"], who="nobody", expect=403)


def test_export_has_its_own_limit(world):
    headers = {**scenario.headers(world["a"]["clinic"], "director"), "x-real-ip": "203.0.113.9"}
    codes = [world["client"].get(f"{bb.BASE}/reports/donor-master/export",
                                 headers=headers).status_code for _ in range(11)]
    assert codes == [200] * 10 + [429]


# --- dashboard, audit, traceability -----------------------------------------

def test_dashboard(world):
    a = world["a"]
    routes = ("summary", "blood-groups", "alerts", "donors", "expiry-disposal", "activity")
    check(world, [f"/dashboard/{r}" for r in routes])
    check(world, [f"/dashboard/{r}?bloodBankId={a['bank']}" for r in routes])
    check(world, [f"/dashboard/{r}?bloodBankId={world['b']['bank']}" for r in routes])
    check(world, ["/dashboard/summary?bloodBankId=x", "/dashboard/summary?foo=1"], expect=400)
    check(world, ["/dashboard/summary"], who="nobody", expect=403)
    summary = send(world["client"], a, "/dashboard/summary").json()["data"]
    assert summary["components"]["total"] == 12 and summary["units"] == 4
    assert summary["components"]["nearExpiry"] == 2


def test_dashboard_without_settings(world):
    fresh = {"clinic": bb.seed(world["engine"])}
    for route in ("summary", "blood-groups", "alerts", "donors", "expiry-disposal", "activity"):
        ours = send(world["client"], fresh, f"/dashboard/{route}")
        assert ours.status_code == 200
        if world["nest"]:
            theirs = send(world["nest"], fresh, f"/dashboard/{route}")
            assert normal(theirs.json()) == normal(ours.json()), route


def test_audit(world):
    a = world["a"]
    today = date.today()
    check(world, [
        "/audit", "/audit?limit=2&page=2", "/audit?sortBy=action:ASC",
        "/audit?search=unit", "/audit?entityType=blood_bank_unit",
        f"/audit?entityId={a['unit']}", "/audit?action=CREATE", f"/audit?userId={a['user']}",
        f"/audit?from={today - timedelta(3)}&to={today - timedelta(2)}",
        f"/audit/units/{a['unit']}/timeline",
    ])
    check(world, ["/audit?sortBy=action:ASC&sortBy=createdAt:DESC", "/audit?entityType=patient", "/audit?action=x", "/audit?userId=1",
                  "/audit?from=2026-02-02&to=2026-01-01", "/audit/units/nope/timeline"],
          expect=400)
    check(world, [f"/audit/units/{world['b']['unit']}/timeline"], expect=404)
    check(world, ["/audit"], who="nobody", expect=403)
    assert "secret" not in send(world["client"], a, "/audit").text


def test_traceability(world):
    a = world["a"]
    check(world, [f"/units/{u}/traceability" for u in a["units"]])
    bb.seed_user(world["engine"], a["clinic"], "scanner", slugs=["tenant:blood_bank.qr:read"])
    check(world, [f"/units/{a['unit']}/traceability"], who="scanner")
    seen = send(world["client"], a, f"/units/{a['unit']}/traceability", who="scanner").json()["data"]
    assert seen["donor"]["identity"] is None and seen["requests"][0]["patient"] is None
    assert seen["components"][0]["volumeMl"] == 201
    check(world, [f"/units/{world['b']['unit']}/traceability"], expect=404)
    check(world, ["/units/nope/traceability"], expect=400)
    check(world, [f"/units/{a['unit']}/traceability"], who="nobody", expect=403)


# --- QR and labels ----------------------------------------------------------

def test_label_data(world):
    a, b = world["a"], world["b"]
    check(world, [f"/qr/units/{u}" for u in a["units"]])
    check(world, [f"/qr/components/{c}" for c in a["components"][:3]])
    check(world, [f"/qr/units/{b['unit']}", f"/qr/components/{b['components'][0]}"], expect=404)
    check(world, ["/qr/units/nope", "/qr/components/nope"], expect=400)
    check(world, [f"/qr/units/{a['unit']}"], who="nobody", expect=403)
    label = send(world["client"], a, f"/qr/units/{a['unit']}").json()["data"]
    assert label["qrPayload"] == a["unit_token"]
    png = base64.b64decode(label["qrPngDataUrl"].split(",")[1])
    assert read_png(png) == (240, render.pixels(render.modules(a["unit_token"])))
    assert label["qrSvg"] == render.svg(a["unit_token"])


def read_png(data: bytes):
    """(width, grey rows) of an 8-bit RGBA PNG."""
    at, idat, width = 8, b"", 0
    while at < len(data):
        size = int.from_bytes(data[at:at + 4])
        kind, chunk = data[at + 4:at + 8], data[at + 8:at + 8 + size]
        if kind == b"IHDR":
            width = int.from_bytes(chunk[:4])
            assert chunk[8:10] == bytes([8, 6])
        if kind == b"IDAT":
            idat += chunk
        at += size + 12
    raw, stride = zlib.decompress(idat), width * 4 + 1
    rows = []
    for y in range(len(raw) // stride):
        line, above = bytearray(raw[y * stride + 1:(y + 1) * stride]), rows[-1] if rows else None
        kind = raw[y * stride]
        for i in range(len(line)):
            left = line[i - 4] if i >= 4 else 0
            up = above[i] if above else 0
            corner = above[i - 4] if above and i >= 4 else 0
            guess = left + up - corner
            paeth = min((left, up, corner), key=lambda v: abs(guess - v))
            line[i] = (line[i] + (0, left, up, (left + up) // 2, paeth)[kind]) % 256
        rows.append(line)
    return width, [bytes(r[::4]) for r in rows]


def pdf_layout(data: bytes):
    """(page size, image box, [(page, font, size, x, y, text)]) of our or pdfkit's PDF."""
    objects = dict(re.findall(rb"(\d+) 0 obj\s(.*?)\sendobj", data, re.S))
    bases = {number: re.search(rb"/BaseFont /([\w-]+)", body).group(1).decode()
             for number, body in objects.items() if b"/BaseFont" in body}
    fonts = {name: bases[number] for blob in re.findall(rb"/Font <<(.*?)>>", data, re.S)
             for name, number in re.findall(rb"/(F\d+) (\d+) 0 R", blob)}
    size = [float(v) for v in re.search(rb"/MediaBox \[([^\]]+)\]", data).group(1).split()]
    lines, image, page = [], None, 0
    for _, body in sorted(objects.items(), key=lambda item: int(item[0])):
        if b"stream" not in body or b"/Image" in body:
            continue
        stream = zlib.decompress(body.split(b"stream\n", 1)[1].rsplit(b"\nendstream", 1)[0])
        if b"BT" not in stream:
            continue
        page += 1
        for block in re.findall(rb"BT\s(.*?)\sET", stream, re.S):
            flip, x, y = re.search(rb"1 0 0 (-?1) (\S+) (\S+) Tm", block).groups()
            if flip == b"-1":  # the core writer flips the page once; pdfkit twice
                y = str(size[3] - float(y)).encode()
            name, points = re.search(rb"/(F\d+) (\S+) Tf", block).groups()
            shown = b"".join(re.findall(rb"<([0-9a-fA-F]*)>", block))
            lines.append((page, fonts[name], float(points), round(float(x), 1),
                          round(float(y), 1),
                          bytes.fromhex(shown.decode()).decode("cp1252").rstrip()))
        image = image or (re.search(rb"/Im?1 Do", stream) is not None)
    return size, bool(image), lines


def test_label_pdfs(world):
    a, engine = world["a"], world["engine"]
    paths = [f"/qr/units/{u}/label.pdf" for u in a["units"]]
    paths += [f"/qr/components/{c}/label.pdf" for c in a["components"][:3]]
    for path in paths:
        ours = send(world["client"], a, path)
        assert ours.status_code == 200, ours.text
        assert ours.headers["content-type"] == "application/pdf"
        size, image, lines = pdf_layout(ours.content)
        assert size == [0, 0, 288, 180] and image and lines
        if world["nest"]:
            theirs = send(world["nest"], a, path)
            assert theirs.headers["content-disposition"] == ours.headers["content-disposition"]
            assert theirs.headers["content-type"] == ours.headers["content-type"]
            assert pdf_layout(theirs.content) == (size, image, lines), path
    # A long bank name and many components wrap the same way, onto a second page if need be.
    long = "Regional Voluntary Blood Transfusion and Component Separation Centre " * 2
    with engine.begin() as c:
        c.execute(text("UPDATE blood_banks SET name = :n WHERE id = :i"),
                  {"n": long[:160], "i": a["annex"]})
    path = f"/qr/units/{a['units'][2]}/label.pdf"
    ours = send(world["client"], a, path)
    if world["nest"]:
        theirs = send(world["nest"], a, path)
        assert pdf_layout(theirs.content) == pdf_layout(ours.content)
    # Overflow: an over-long word is split and the text runs on to further pages.
    for n in range(30):
        add(engine, "blood_bank_components", tenantId=a["clinic"]["tenant"],
            componentNumber=f"AAA-OV-{n}", qrToken=uuid.uuid4().hex, unitId=a["units"][3],
            componentCode=("LONGCODE_WITHOUT_ANY_BREAK_" * 2) if n == 0 else f"PART-{n} X",
            bloodBankId=a["bank"], bloodGroup="A+", collectedAt=datetime.now(),
            processedAt=datetime.now(), expiresAt=datetime.now() + timedelta(days=1), version=1)
    path = f"/qr/units/{a['units'][3]}/label.pdf"
    ours = send(world["client"], a, path)
    assert max(line[0] for line in pdf_layout(ours.content)[2]) > 1
    if world["nest"]:
        theirs = send(world["nest"], a, path)
        # pdfkit kerns, so a full line may break a word earlier or later: compare the
        # text as a whole and the pages it covers.
        summary = [("".join(line[5] for line in pdf).replace(" ", ""), max(l[0] for l in pdf))
                   for pdf in (pdf_layout(theirs.content)[2], pdf_layout(ours.content)[2])]
        assert summary[0] == summary[1]
    check(world, [f"/qr/units/{world['b']['unit']}/label.pdf"], expect=404)
    check(world, [f"/qr/units/{a['unit']}/label.pdf"], who="nobody", expect=403)


def test_scan(world):
    a, b = world["a"], world["b"]
    tokens = [a["unit_token"], a["component_token"]]
    check(world, [f"/qr/scan/{t}" for t in tokens])
    bb.seed_user(world["engine"], a["clinic"], "reader", slugs=["tenant:blood_bank.qr:read"])
    check(world, [f"/qr/scan/{t}" for t in tokens], who="reader")
    unit = send(world["client"], a, f"/qr/scan/{a['unit_token']}").json()["data"]
    assert unit["kind"] == "UNIT" and unit["allowedActions"] == ["VIEW", "PRINT_LABEL"]
    check(world, [f"/qr/scan/{b['unit_token']}", f"/qr/scan/{b['component_token']}",
                  "/qr/scan/short", f"/qr/scan/{'z' * 32}", f"/qr/scan/{'a.' * 16}"],
          expect=404)
    check(world, [f"/qr/scan/{a['unit_token']}"], who="nobody", expect=403)
    seen = bb.rows(world["engine"],
                   'SELECT action, "entityType", "oldData", "newData" FROM activity_logs'
                   ' WHERE "tenantId" = :t AND "entityId" = :e AND action = \'VIEW\' LIMIT 1',
                   t=a["clinic"]["tenant"], e=a["components"][0])
    assert seen == [["VIEW", "blood_bank_component", None, {"via": "qr_scan"}]]


def test_label_printed(world):
    a, engine = world["a"], world["engine"]

    def printed(server, unit):
        response = send(server, a, f"/qr/units/{unit}/label-printed", method="POST")
        body = response.json()
        if response.status_code == 201:
            stamp = datetime.fromisoformat(body["data"].pop("labelPrintedAt"))
            assert abs((datetime.now(UTC) - stamp).total_seconds()) < 60
            body["data"].pop("id"), body["data"].pop("unitNumber")
        state = bb.rows(engine, 'SELECT "labelPrintCount", version, "updatedByUserId"::text'
                                " FROM blood_bank_units WHERE id = :i", i=unit)[0]
        event = bb.rows(engine, 'SELECT "eventType", data, "fromStatus" FROM'
                                ' blood_bank_unit_events WHERE "unitId" = :i AND "eventType" ='
                                " 'LABEL_PRINTED' ORDER BY \"createdAt\" DESC LIMIT 1", i=unit)
        audit = bb.rows(engine, 'SELECT action, "entityType", "oldData", "newData" FROM'
                                ' activity_logs WHERE "entityId" = :i AND action = \'UPDATE\''
                                ' ORDER BY "createdAt" DESC LIMIT 1', i=unit)
        return response.status_code, body, state, event, audit

    first = printed(world["client"], a["units"][1])
    assert first[0] == 201 and first[1]["data"] == {"labelPrintCount": 1}
    if world["nest"]:
        assert printed(world["nest"], a["units"][2]) == first
    missing = f"/qr/units/{world['b']['unit']}/label-printed"
    assert send(world["client"], a, missing, method="POST").status_code == 404
