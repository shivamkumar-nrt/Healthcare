"""The fridge register and the fridges nobody has read."""

import math
from datetime import UTC, datetime

from app.core import clock, jsdate
from app.common.filters.errors import bad_request
from app.core.pharmacy_common import assert_record_branch, entity, num
from app.core.pharmacy_core2 import entities, js, require
from app.modules.pharmacy_core2_coldchain.repository import pharmacy_core2_coldchain_repository as repo


def _judge(celsius: float, low: float, high: float) -> tuple:
    band = f"{js(low)}–{js(high)}°C band"
    if celsius < low:
        return True, (f"{js(celsius)}°C is below the {band}. Freezing damages most refrigerated"
                      ' medicines even though the reading looks "cold enough".')
    if celsius > high:
        return True, (f"{js(celsius)}°C is above the {band}. Quarantine the stock in this location"
                      " until somebody decides whether it is still usable.")
    return False, None


def record_checked(conn, user, location_id: str, body: dict) -> dict:
    """Branch-check the storage location, then record the reading."""
    node = repo.find_location(conn, user.tenant_id, location_id)
    assert_record_branch(conn, user, node["branchId"] if node else None)
    return record(conn, user, location_id, body)


def record(conn, user, location_id: str, body: dict) -> dict:
    location = require(repo.find_location(conn, user.tenant_id, location_id),
                       "Storage location not found")
    if location["minCelsius"] is None or location["maxCelsius"] is None:
        raise bad_request(f"{location['fullCode']} has no temperature band set, so a reading cannot"
                          " be judged. Set the band on the location first.")
    low, high = num(location["minCelsius"]), num(location["maxCelsius"])
    celsius = body["celsius"]
    breach, message = _judge(celsius, low, high)
    action = (body.get("actionTaken") or "").strip()
    if breach and not action:
        raise bad_request(f"{message} Record what was done about it — a register of unexplained"
                          " breaches is worse evidence than no register.")
    at = jsdate.parse(body["readingAt"]) if body.get("readingAt") else datetime.now(UTC)
    row = repo.insert_log(conn, {
        "tenantId": user.tenant_id, "storageLocationId": location_id, "readingAt": at,
        "celsius": celsius, "minCelsius": low, "maxCelsius": high, "isBreach": breach,
        "actionTaken": action or None, "recordedBy": user.id,
        "notes": (body.get("notes") or "").strip() or None})
    return {**entity(row), "readingAt": clock.iso(at), "celsius": celsius, "minCelsius": low,
            "maxCelsius": high}


def readings(conn, tenant: str, query: dict) -> dict:
    sql = ""
    params = {"t": tenant}
    if query.get("storageLocationId"):
        sql += ' AND "storageLocationId" = :l'
        params["l"] = query["storageLocationId"]
    if query.get("dateFrom"):
        sql += ' AND "readingAt" >= :from'
        params["from"] = f"{query['dateFrom']} 00:00:00"
    if query.get("dateTo"):
        sql += ' AND "readingAt" <= :to'
        params["to"] = f"{query['dateTo']} 23:59:59"
    rows = repo.list_logs(conn, sql, params)
    return {"rows": entities(rows), "breachCount": sum(1 for r in rows if r["isBreach"])}


def gaps(conn, tenant: str, hours_allowed: int = 24) -> list:
    locations = repo.monitored_locations(conn, tenant)
    now = datetime.now(UTC)
    found = []
    for location in locations:
        code = location["fullCode"]
        last = location["lastReadingAt"]
        if not last:
            found.append({"locationId": str(location["id"]), "fullCode": code,
                          "hoursSinceReading": None,
                          "message": f"{code} has a temperature band set and has never been read."
                          " An empty register is what an inspection finds."})
            continue
        hours = math.floor((now - last).total_seconds() / 3600)
        if hours >= hours_allowed:
            found.append({"locationId": str(location["id"]), "fullCode": code,
                          "hoursSinceReading": hours,
                          "message": f"{code} was last read {hours} hour(s) ago."})
    return sorted(found, key=lambda g: (g["hoursSinceReading"] is not None,
                                        -(g["hoursSinceReading"] or 0)))
