"""The pharmacy message log and channel status, alone and against NestJS."""


import pytest
from sqlalchemy import text

from tests.pharmacy_support import Recorder, clinic, insert
from tests.test_tax_rates import app, pytestmark  # noqa: F401
from tests.util_d import assert_same_as_nest, both


def run(client, engine):
    found = clinic(engine)
    t, main = found["tenant"], found["branch"]
    call = Recorder(client, "/api/v1/pharmacy/communications", found)

    def entry(n, channel, status, branch=None, event="pharmacy_order_ready", days=0):
        row = insert(engine, "pharmacy_message_log", tenantId=t, branchId=branch, eventId=event,
                     templateKey=f"tpl_{n}", channel=channel, status=status, entityType="x",
                     entityId=f"E{n}", triggeredBy="user", recipientMasked="98******10")
        with engine.begin() as c:
            c.execute(text('UPDATE pharmacy_message_log SET "createdAt" = now() - make_interval'
                           '(days => :d, secs => :n) WHERE id = :i'), {"d": days, "n": n, "i": row})

    for n, args in enumerate((("whatsapp", "SENT"), ("email", "FAILED", main),
                              ("sms", "SKIPPED", found["north"]), ("push", "SENT"),
                              ("email", "SENT", None, "pharmacy_low_stock"),
                              ("whatsapp", "SENT", None, "pharmacy_order_ready", 40))):
        entry(n, *args)
    call("channels unsaved", "GET", "/channels")
    call("log", "GET", "/log")
    call("log sorted", "GET", "/log?sortBy=channel:ASC&limit=2&page=2")
    call("log filters", "GET", f"/log?channel=email&status=SENT&eventId=pharmacy_low_stock"
                               f"&branchId={main}")
    call("log branch", "GET", f"/log?branchId={main}")
    call("log old", "GET", "/log?dateFrom=2020-01-01")
    call("log wide", "GET", "/log?dateFrom=2020-01-01&dateTo=2026-12-31")
    call("log inverted", "GET", "/log?dateFrom=2026-02-01&dateTo=2026-01-01")
    call("log faults", "GET", "/log?channel=x&status=y&eventId=A-b&page=0&limit=101&"
                              "dateFrom=q&branchId=z&zz=1")
    call("log long event", "GET", "/log?eventId=" + "a" * 61)
    call("log clerk", "GET", "/log", who="clerk")
    call("summary", "GET", "/summary")
    call("summary range", "GET", f"/summary?dateFrom=2020-01-01&branchId={main}")
    call("summary faults", "GET", "/summary?dateFrom=x&branchId=y&zz=1")
    insert(engine, "notification_settings", tenantId=t,
           channelEnabled={"email": True, "in_app": True},
           eventMatrix={"pharmacy_low_stock": {"email": False}},
           email={"smtpHost": "h", "smtpPort": 25, "username": "u"}, emailPassword="x",
           sms={"provider": "Other"}, whatsapp={"phoneNumberId": "1", "provider": "META"})
    call("channels", "GET", "/channels")
    for step, path in (("log", "/log"), ("summary", "/summary"), ("channels", "/channels")):
        call(f"no permission {step}", "GET", path, who="nobody")
    other = Recorder(client, "/api/v1/pharmacy/communications", clinic(engine), names=call.names)
    other("foreign log", "GET", "/log")
    other("foreign summary", "GET", "/summary")
    other("foreign channels", "GET", "/channels")
    call.raw += other.raw
    return call.log


@pytest.fixture(scope="module")
def results(app):  # noqa: F811
    return both(app, run)


def test_communications(results):
    for step in ("channels", "log", "summary", "log filters"):
        assert results[step][0] == 200, (step, results[step])
    assert results["log"][1]["data"]
    assert results["summary"][1]["data"]["total"] > 0


def test_same_responses_as_nestjs(app, results):  # noqa: F811
    assert_same_as_nest(app, run, results)
