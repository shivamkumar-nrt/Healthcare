"""The OPD queue and calendar streams and the pharmacy queue stream: headers and first frame.

FastAPI is served by uvicorn on a local port, so both servers are read over real HTTP and
closed early.
"""

import json
import os
import re
import socket
import threading
import time

import httpx
import pytest
import uvicorn

from app.core import realtime
from tests import pharmacy_core as core
from tests import scenario
from tests.clinic_grants import clinic_with

SLUGS = ("tenant:pharmacy.inventory:stock",)
OPD = ("booking", "emr", "view")


@pytest.fixture(scope="module")
def app():
    return core.app_fixture()


@pytest.fixture(scope="module")
def server(app):
    with socket.socket() as probe:
        probe.bind(("127.0.0.1", 0))
        port = probe.getsockname()[1]
    config = uvicorn.Config(app, host="127.0.0.1", port=port, log_level="critical", lifespan="off")
    running = uvicorn.Server(config)
    thread = threading.Thread(target=running.run, daemon=True)
    thread.start()
    for _ in range(200):
        if running.started:
            break
        time.sleep(0.05)
    assert running.started
    yield f"http://127.0.0.1:{port}"
    running.should_exit = True
    thread.join(5)


def first_frame(base, path, headers, wait=10):
    """(status, headers, first complete frame or '') of a stream, closed after that."""
    text = ""
    with httpx.stream("GET", base + path, headers=headers, timeout=wait + 5) as response:
        if response.status_code != 200:
            return response.status_code, dict(response.headers), response.read().decode()
        started = time.time()
        for part in response.iter_text():
            text += part
            if "\n\n" in text or time.time() - started > wait:
                break
    return response.status_code, dict(response.headers), text


def plain(text):
    text = re.sub(r'"ts":"[^"]+"', '"ts":"<ts>"', text)
    return re.sub(r"[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}", "<id>", text)


def kept(status, headers):
    """Stream headers only: an error body is JSON whose header the framework picks."""
    if status != 200:
        return None
    return {k: headers.get(k) for k in
            ("content-type", "cache-control", "connection", "x-accel-buffering", "pragma", "expire")}


def seen(base, engine):
    """What one server sends, for a clinic made fresh on each."""
    opd = clinic_with(engine, "tenant:opd.appointment:booking")
    pharmacy = core.clinic(engine)
    out = {}
    head = scenario.headers(opd, "director")
    for step, path in (("queue", "/api/v1/appointments/queue/stream?appointmentDate=2030-01-02"),
                       ("calendar", "/api/v1/appointments/calendar/stream"
                                    "?dateFrom=2030-01-02&dateTo=2030-01-03"),
                       ("calendar reversed", "/api/v1/appointments/calendar/stream"
                                             "?dateFrom=2030-01-03&dateTo=2030-01-02"),
                       ("queue bad date", "/api/v1/appointments/queue/stream?appointmentDate=x"),
                       ("calendar bad doctor", "/api/v1/appointments/calendar/stream?doctorId=1"),
                       ("calendar bad extra", "/api/v1/appointments/calendar/stream?zz=1")):
        status, headers, text = first_frame(base, path, head)
        out[step] = (status, kept(status, headers),
                     plain(text).replace(opd["tenant"], "<tenant>"))
    nobody = scenario.headers(pharmacy, "reader")
    out["queue nobody"] = first_frame(base, "/api/v1/appointments/queue/stream", nobody)[::2]
    out["pharmacy nobody"] = first_frame(base, "/api/v1/pharmacy/queue/stream",
                                         scenario.headers(opd, "director"))[::2]
    status, headers, text = first_frame(base, "/api/v1/pharmacy/queue/stream",
                                        scenario.headers(pharmacy, "director"), wait=30)
    out["pharmacy"] = (status, kept(status, headers), text)
    return json.loads(json.dumps(out))


def test_streams_open_and_refuse(app, server):
    out = seen(server, app.state.engine)
    assert out["queue"][0] == 200 and out["queue"][1]["content-type"] == "text/event-stream"
    assert out["queue"][2].startswith("event: queue.snapshot\ndata: ")
    assert out["calendar"][2].startswith("event: calendar.snapshot\ndata: ")
    assert out["queue nobody"][0] == 403 and out["pharmacy nobody"][0] == 403
    assert out["queue bad date"][0] == 400
    assert out["pharmacy"][2] == "\nevent: heartbeat\nid: 1\ndata: {}\n\n"


def test_publish_wakes_a_stream(app, server):
    """A change published for the tenant gives a second frame; another day's change does not."""
    engine = app.state.engine
    opd = clinic_with(engine, "tenant:opd.appointment:booking")
    head = scenario.headers(opd, "director")
    path = "/api/v1/appointments/queue/stream?appointmentDate=2030-01-02"
    frames = []

    def read():
        with httpx.stream("GET", server + path, headers=head, timeout=15) as response:
            text = ""
            for part in response.iter_text():
                text += part
                while "\n\n" in text:
                    frame, text = text.split("\n\n", 1)
                    frames.append(frame)
                    if len(frames) == 2:
                        return

    thread = threading.Thread(target=read)
    thread.start()
    time.sleep(1.5)
    realtime.appointments.publish(opd["tenant"], {"appointmentDate": "2030-01-09"})
    time.sleep(0.5)
    assert len(frames) == 1
    realtime.appointments.publish(opd["tenant"], {"appointmentDate": "2030-01-02"})
    thread.join(10)
    assert len(frames) == 2 and frames[1].startswith("event: queue.snapshot")
    assert json.loads(frames[1].split("data: ", 1)[1])["version"] == 2


def test_matches_nestjs(app, server):
    if not os.environ.get("NEST_URL"):
        pytest.skip("NEST_URL not set")
    engine = app.state.engine
    ours = seen(server, engine)
    theirs = seen(os.environ["NEST_URL"], engine)
    assert theirs == ours
