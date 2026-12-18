"""Ports of the PM-JAY and VINGS integration setting services."""

from fastapi import Request
from sqlalchemy.engine import Engine

from app.core import clock, insurance_gateway as gateway
from app.common.guards.auth import User
from app.core.branches import assert_branch_allowed, resolve_branch_for_write
from app.common.filters.errors import bad_request
from app.core.insurance import clean, iso, journal_as_sent
from app.core.secret_crypto import encrypt_secret
from app.modules.insurance_settings.entity.insurance_settings_entity import PMJAY, VINGS
from app.modules.insurance_settings.repository import insurance_settings_repository as repo


# --- PM-JAY ----------------------------------------------------------------

def _pmjay_response(row: dict) -> dict:
    return {
        **{k: row[k] for k in ("id", "branchId", "branchName", "mode", "hospitalEmpanelmentId",
                               "bisBaseUrl", "tokenUrl", "clientId", "lastTestStatus",
                               "lastTestMessage", "isActive")},
        "hasClientSecret": bool(row["clientSecretEncrypted"]),
        "lastTestedAt": iso(row["lastTestedAt"]), "updatedAt": iso(row["updatedAt"]),
    }


def get_pmjay(engine: Engine, user: User, branch_id: str) -> dict:
    with engine.connect() as conn:
        assert_branch_allowed(conn, user, branch_id)
        row = repo.load_setting(conn, PMJAY, user.tenant_id, branch_id)
    if row:
        return _pmjay_response(row)
    return {
        "id": None, "branchId": branch_id, "branchName": None, "mode": "SIMULATION",
        "hospitalEmpanelmentId": None, "bisBaseUrl": None, "tokenUrl": None, "clientId": None,
        "hasClientSecret": False, "lastTestedAt": None, "lastTestStatus": None,
        "lastTestMessage": None, "isActive": True, "updatedAt": None,
    }


def save_pmjay(engine: Engine, user: User, request: Request, dto: dict) -> dict:
    with engine.begin() as conn:
        branch_id = resolve_branch_for_write(conn, user, dto.get("branchId"))
        existing = repo.load_setting(conn, PMJAY, user.tenant_id, branch_id)
        old = _pmjay_response(existing) if existing else None
        values = {k: clean(dto.get(k)) for k in
                  ("hospitalEmpanelmentId", "bisBaseUrl", "tokenUrl", "clientId")}
        secret = clean(dto.get("clientSecret"))
        stored = existing and existing["clientSecretEncrypted"]
        if dto["mode"] == "LIVE":
            missing = [label for absent, label in (
                (not values["bisBaseUrl"], "BIS base URL"), (not values["tokenUrl"], "Token URL"),
                (not values["clientId"], "Client ID"), (not (secret or stored), "Client secret"),
            ) if absent]
            if missing:
                raise bad_request(
                    f"LIVE mode needs: {', '.join(missing)}. Complete them or keep this branch in"
                    " SIMULATION.")
        active = dto.get("isActive")
        values |= {"mode": dto["mode"], "isActive": True if active is None else active,
                   "lastTestedAt": None, "lastTestStatus": None, "lastTestMessage": None}
        if secret:
            values["clientSecretEncrypted"] = encrypt_secret(secret)
        repo.save_setting(conn, PMJAY, existing, values,
                          {"tenantId": user.tenant_id, "branchId": branch_id})
        row = repo.load_setting(conn, PMJAY, user.tenant_id, branch_id)
        result = _pmjay_response(row)
        journal_as_sent(conn, request, user, "UPDATE" if existing else "CREATE",
                        "pmjay_integration_setting", row["id"], old, result)
    return result


def test_pmjay(engine: Engine, user: User, branch_id: str) -> dict:
    with engine.connect() as conn:
        assert_branch_allowed(conn, user, branch_id)
        row = repo.load_setting(conn, PMJAY, user.tenant_id, branch_id)
    if row is None:
        raise bad_request(
            "Save the PM-JAY settings for this branch before testing the connection.")
    if row["mode"] != "LIVE":
        raise bad_request(
            "The branch is in SIMULATION mode. Switch it to LIVE with credentials to test the"
            " connection.")
    status, message = "SUCCESS", "Credentials accepted: an access token was issued."
    try:
        with engine.connect() as conn:
            config = gateway.pmjay_config(conn, user.tenant_id, branch_id)
        gateway.forget_token(config)
        gateway.pmjay_token(config)
    except Exception as error:  # the outcome is stored, whatever stopped it
        status = "FAILED"
        message = getattr(error, "message", None) or str(error) or "Connection test failed."
    with engine.begin() as conn:
        repo.save_setting(conn, PMJAY, row, {
            "lastTestedAt": clock.now_utc(), "lastTestStatus": status,
            "lastTestMessage": message}, {})
        return _pmjay_response(repo.load_setting(conn, PMJAY, user.tenant_id, branch_id))


# --- VINGS -----------------------------------------------------------------

def _vings_response(row: dict) -> dict:
    return {
        **{k: row[k] for k in ("id", "tenantId", "branchId", "mode", "hospitalRohiniCode",
                               "vidalProviderId", "vingsBaseUrl", "apiKey", "lastTestStatus",
                               "lastTestMessage", "isActive")},
        "hasApiSecret": bool(row["apiSecretEncrypted"]),
        "lastTestedAt": iso(row["lastTestedAt"]), "createdAt": iso(row["createdAt"]),
        "updatedAt": iso(row["updatedAt"]),
    }


def get_vings(engine: Engine, user: User, branch_id: str) -> dict:
    with engine.connect() as conn:
        assert_branch_allowed(conn, user, branch_id)
        row = repo.load_setting(conn, VINGS, user.tenant_id, branch_id)
    if row:
        return _vings_response(row)
    now = iso(clock.now_utc())
    return {
        "id": "", "tenantId": user.tenant_id, "branchId": branch_id, "mode": "SIMULATION",
        "hospitalRohiniCode": None, "vidalProviderId": None,
        "vingsBaseUrl": gateway.SIMULATION_URL, "apiKey": None, "hasApiSecret": False,
        "lastTestedAt": None, "lastTestStatus": None, "lastTestMessage": None, "isActive": True,
        "createdAt": now, "updatedAt": now,
    }


def save_vings(engine: Engine, user: User, request: Request, dto: dict) -> dict:
    with engine.begin() as conn:
        branch_id = resolve_branch_for_write(conn, user, dto.get("branchId"))
        existing = repo.load_setting(conn, VINGS, user.tenant_id, branch_id)
        old = _vings_response(existing) if existing else None
        values = {k: clean(dto.get(k)) for k in
                  ("hospitalRohiniCode", "vidalProviderId", "vingsBaseUrl", "apiKey")}
        secret = clean(dto.get("apiSecret"))
        if dto["mode"] == "LIVE" and not (
                values["vingsBaseUrl"] and values["apiKey"] and values["hospitalRohiniCode"]
                and (secret or (existing and existing["apiSecretEncrypted"]))):
            raise bad_request(
                "ROHINI Code, VINGS Base URL, API Key, and API Secret are required when switching"
                " VINGS to LIVE mode.")
        values["mode"] = dto["mode"]
        values["vingsBaseUrl"] = values["vingsBaseUrl"] or "https://vings.vidalhealth.com/api/v1"
        if secret:
            values["apiSecretEncrypted"] = encrypt_secret(secret)
        if isinstance(dto.get("isActive"), bool):
            values["isActive"] = dto["isActive"]
        repo.save_setting(conn, VINGS, existing, values,
                          {"tenantId": user.tenant_id, "branchId": branch_id})
        row = repo.load_setting(conn, VINGS, user.tenant_id, branch_id)
        result = _vings_response(row)
        journal_as_sent(conn, request, user, "UPDATE" if existing else "CREATE",
                        "vings_integration_setting", row["id"], old, result)
    return result


def test_vings(engine: Engine, user: User, branch_id: str) -> dict:
    with engine.connect() as conn:
        assert_branch_allowed(conn, user, branch_id)
        result = gateway.vings(conn, user.tenant_id, branch_id, "test")
    with engine.begin() as conn:
        row = repo.load_setting(conn, VINGS, user.tenant_id, branch_id)
        if row:
            repo.save_setting(conn, VINGS, row, {
                "lastTestedAt": result["testedAt"], "lastTestStatus": result["status"],
                "lastTestMessage": result["message"]}, {})
    return {k: result[k] for k in ("success", "status", "message", "mode")}
