"""Port of blood-bank-settings.service.ts."""

import math
import re

from sqlalchemy.engine import Engine

from app.core.blood_bank import core, db, http
from app.core.blood_bank.constants import BLOOD_GROUPS, DEFAULT_SETTINGS
from app.modules.blood_bank_settings.repository import blood_bank_settings_repository as repo
from app.modules.blood_bank_settings.entity.blood_bank_settings_entity import BOOLEANS, NULLABLE_NUMBERS, TEST_TYPE_LISTS


def response(values: dict) -> dict:
    return {key: values[key] for key in DEFAULT_SETTINGS}


def _matrix(matrix):
    if matrix is None:
        return None
    if not isinstance(matrix, dict):
        raise http.bad_request("compatibilityMatrix must be an object")
    result = {}
    for recipient, donors in matrix.items():
        if recipient not in BLOOD_GROUPS:
            raise http.bad_request(
                f'compatibilityMatrix key "{recipient}" is not a valid blood group')
        if not isinstance(donors, list):
            raise http.bad_request(
                f'compatibilityMatrix["{recipient}"] must be an array of blood groups')
        if any(not isinstance(d, str) or d not in BLOOD_GROUPS for d in donors):
            raise http.bad_request(
                f'compatibilityMatrix["{recipient}"] contains an invalid blood group')
        result[recipient] = list(dict.fromkeys(donors))
    return result


def validate_patch(dto: dict) -> dict:
    """Only the known keys that were sent."""
    patch: dict = {}
    for key in NULLABLE_NUMBERS:
        if key not in dto:
            continue
        value = dto[key]
        if value is not None and (not isinstance(value, (int, float)) or isinstance(value, bool)
                                  or not math.isfinite(value) or value < 0):
            raise http.bad_request(f"{key} must be a non-negative number")
        patch[key] = value
    for key in BOOLEANS:
        if key in dto:
            if not isinstance(dto[key], bool):
                raise http.bad_request(f"{key} must be a boolean")
            patch[key] = dto[key]
    for key in TEST_TYPE_LISTS:
        if key in dto:
            value = dto[key]
            if not isinstance(value, list) or any(not isinstance(v, str) for v in value):
                raise http.bad_request(f"{key} must be an array of codes")
            patch[key] = list(dict.fromkeys(value))
    if "unitNumberPrefix" in dto:
        prefix = dto["unitNumberPrefix"]
        if not isinstance(prefix, str) or not re.fullmatch(r"[A-Z0-9]{1,8}", prefix):
            raise http.bad_request("unitNumberPrefix must be 1-8 characters of A-Z or 0-9")
        patch["unitNumberPrefix"] = prefix
    if "compatibilityMatrix" in dto:
        patch["compatibilityMatrix"] = _matrix(dto["compatibilityMatrix"])
    return patch


def get(engine: Engine, tenant_id: str) -> dict:
    with engine.connect() as conn:
        return response(core.get_settings(conn, tenant_id))


def _assert_test_types(conn, tenant_id: str, key: str, wanted: list) -> None:
    known = repo.known_test_type_codes(conn, tenant_id, wanted)
    unknown = [c for c in wanted if c not in known]
    if unknown:
        raise http.bad_request(f"{key} references TEST_TYPE codes that are not configured or"
                               f" inactive: {', '.join(unknown)}")


def update(engine: Engine, ctx: core.Ctx, dto: dict) -> dict:
    patch = validate_patch(dto)
    with engine.begin() as conn:
        tenant = ctx.tenant_id
        for key in TEST_TYPE_LISTS:
            if patch.get(key):
                _assert_test_types(conn, tenant, key, patch[key])
        row = repo.find_locked(conn, tenant)
        before = dict((row or {}).get("values") or {})
        changes = {"values": {**before, **patch}, "updatedByUserId": ctx.user_id}
        with db.unique_conflict("Settings were created concurrently; retry the request"):
            saved = repo.update(conn, row, changes) if row else \
                repo.insert(conn, {"tenantId": tenant, **changes})
        core.audit(conn, ctx, "UPDATE", "blood_bank_setting", saved["id"], before,
                   dict(saved["values"]))
        return response(core.get_settings(conn, tenant))
