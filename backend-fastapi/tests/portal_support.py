"""Shared by the patient portal tests: patients, their tokens, a comparing recorder, a mail sink."""

import itertools
import os
import re
import uuid
from datetime import datetime

import jwt
from sqlalchemy import text

from app.core.passwords import hash_password
from tests import scenario
from tests.smtp_sink import Sink

SMTP_PORT = int(os.environ.get("TEST_SMTP_PORT", "2517"))
PASSWORD = "Patient@12345"
_HASH: list[str] = []
_ips = itertools.count(1)


def mail_environment(monkeypatch) -> None:
    for key, value in {"MAIL_HOST": "127.0.0.1", "MAIL_PORT": str(SMTP_PORT),
                       "MAIL_USERNAME": "", "MAIL_PASSWORD": "", "MAIL_FORCE_TO": "",
                       "MAIL_FROM_ADDRESS": "noreply@example.test", "DEV_SHOW_OTP": "false",
                       "PATIENT_MOBILE_FALLBACK_OTP": "", "NODE_ENV": "test"}.items():
        monkeypatch.setenv(key, value)


def sink() -> Sink:
    return Sink(SMTP_PORT)


def fresh_ip() -> str:
    """Each call from its own address, so the per-route limits stay out of the way."""
    n = next(_ips)
    return f"10.{os.getpid() % 200}.{n // 250}.{n % 250 + 1}"


def mobile_number() -> str:
    return "9" + str(uuid.uuid4().int)[:9]


def one(engine, sql: str, **params):
    with engine.begin() as conn:
        return str(conn.execute(text(sql + " RETURNING id"), params).scalar_one())


def run_sql(engine, sql: str, **params):
    with engine.begin() as conn:
        result = conn.execute(text(sql), params)
        return result.fetchall() if result.returns_rows else None


def patient(engine, clinic: dict | None = None, *, email=True, phone=None, password=True,
            **columns) -> dict:
    """A patient row, linked to `clinic` when one is given."""
    if password and not _HASH:
        _HASH.append(hash_password(PASSWORD))
    tag = uuid.uuid4().hex[:10]
    values = {"fullName": f"Patient {tag}", "status": "ACTIVE",
              "email": f"p-{tag}@example.test" if email is True else (email or None),
              "phone": phone, "normalizedPhone": phone,
              "password": _HASH[0] if password else None, **columns}
    values["normalizedEmail"] = values["email"]
    names = ", ".join(f'"{key}"' for key in values)
    marks = ", ".join(f":{key}" for key in values)
    row_id = one(engine, f"INSERT INTO patients ({names}) VALUES ({marks})", **values)
    number = run_sql(engine, 'SELECT "patientNumber" FROM patients WHERE id = :id', id=row_id)
    if clinic:
        link(engine, row_id, clinic)
    return {"id": row_id, "email": values["email"], "phone": phone, "number": number[0][0],
            "name": values["fullName"]}


def link(engine, patient_id: str, clinic: dict) -> None:
    run_sql(engine, 'INSERT INTO patient_tenant_links ("patientId", "tenantId")'
                    " VALUES (:p, :t)", p=patient_id, t=clinic["tenant"])


def bearer(who: dict, clinic: dict | None = None, **claims) -> dict:
    payload = {"sub": who["id"], "type": "PATIENT", "email": who["email"],
               "exp": datetime.now().timestamp() + 600, **claims}
    headers = {"Authorization": f"Bearer {jwt.encode(payload, scenario.SECRET, algorithm='HS256')}"}
    if clinic:
        headers["x-tenant-subdomain"] = clinic["slug"]
    return headers


class Calls:
    """Calls one server and keeps (step, status, body) with run-specific values replaced."""

    def __init__(self, client, base: str):
        self.client, self.base, self.names, self.log = client, base, {}, []

    def alias(self, value: str, name: str) -> None:
        if value:
            self.names[str(value)] = f"<{name}>"

    def person(self, who: dict, name: str) -> dict:
        for key in ("id", "email", "phone", "number", "name"):
            if who.get(key):
                self.alias(who[key], f"{name}.{key}")
        if who.get("phone"):
            self.alias(who["phone"][-4:], f"{name}.last4")
        return who

    def clinic(self, clinic: dict, name: str) -> dict:
        self.alias(clinic["tenant"], f"{name}.id")
        self.alias(clinic["slug"], f"{name}.slug")
        self.alias(clinic["slug"].replace("clinic-", "Clinic "), f"{name}.name")
        return clinic

    def clean(self, value):
        if isinstance(value, dict):
            return {key: (self.names.get(item, f"<{key}>")
                          if key in ("patientId", "patientNumber") and item else
                          "<time>" if key in ("createdAt", "updatedAt", "readAt") and item else
                          "<logo>" if key == "clinicLogo" and item else  # initials of a random name
                          "<token>" if key in ("access_token", "verificationToken") else
                          self.clean(item)) for key, item in value.items()}
        if isinstance(value, list):
            return [self.clean(item) for item in value]
        if isinstance(value, str):
            for real in sorted(self.names, key=len, reverse=True):
                value = value.replace(real, self.names[real])
            return re.sub(r"PAT-?\d+", "<number>", value)
        return value

    def __call__(self, step: str, method: str, path: str = "", headers=None, keep=True, **kwargs):
        sent = {"x-real-ip": fresh_ip(), **(headers or {})}
        response = self.client.request(method, self.base + path, headers=sent, **kwargs)
        body = response.json()
        if keep:
            self.log.append((step, response.status_code, self.clean(body)))
        return body

    def note(self, step: str, value) -> None:
        self.log.append((step, 0, self.clean(value)))


def as_results(log) -> dict:
    return {step: (status, body) for step, status, body in log}
