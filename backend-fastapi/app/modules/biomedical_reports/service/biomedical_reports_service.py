"""Dashboard and reports (BR-21.1 to BR-21.4), reads only. Port of biomedical-reports.service.ts."""

from datetime import timedelta

from fastapi import Request
from sqlalchemy.engine import Connection

from app.core import biomedical as bme
from app.common.guards.auth import User
from app.core.biomedical_rules import (
    TICKET_PRIORITIES, add_days, clinic_day_start, days_between, half_up, overlap_minutes, percent,
    uptime_percent)
from app.common.filters.errors import bad_request
from app.core.ipd_second import utc_now
from app.modules.biomedical_reports.repository import biomedical_reports_repository as repo

MAX_REPORT_DAYS = 366
MS = timedelta(milliseconds=1)


def _minutes(start, end) -> int:
    return max(0, half_up((end - start) / MS / 60000))


def _down_tickets(conn: Connection, equipment_ids: list[str], start, end) -> list[dict]:
    """"Equipment down" tickets (not cancelled) that overlap [start, end)."""
    if not equipment_ids:
        return []
    return repo.down_tickets(conn, equipment_ids, start, end)


def dashboard(request: Request, user: User, query: dict) -> dict:
    tenant = user.tenant_id
    with request.app.state.engine.begin() as conn:
        branches = bme.branch_ids(conn, request, user, query.get("branchId"))
        today = bme.today(conn, tenant)
        zone = bme.time_zone(conn, tenant)
        settings = bme.settings(conn, tenant)
        empty = {
            "today": today, "totalEquipment": 0, "byStatus": [], "pmOverdue": 0, "pmDueSoon": 0,
            "calibrationExpired": 0, "calibrationExpiring": 0, "calibrationNever": 0,
            "contractsExpiring": 0, "itemsWithoutContract": 0,
            "openTicketsByPriority": [{"label": p, "count": 0} for p in TICKET_PRIORITIES],
            "criticalUptimePercent": None, "criticalDown": [],
        }
        if not branches:
            return empty
        soon_pm = add_days(today, settings["pmDueSoonDays"])
        soon_expiry = add_days(today, settings["expiryAlertDays"])
        status = repo.equipment_by_status(conn, tenant, branches)
        counts = repo.dashboard_counts(conn, tenant, branches, today, soon_pm, soon_expiry)
        tickets = repo.open_tickets_by_priority(conn, tenant, branches)

        # Critical items: what is down now, and uptime this month so far.
        critical = repo.critical_equipment(conn, tenant, branches)
        live = [e for e in critical if e["status"] != "Condemned"]
        month_start = clinic_day_start(f"{today[:7]}-01", zone)
        now = utc_now()
        down_by_item: dict[str, int] = {}
        for t in _down_tickets(conn, [e["id"] for e in live], month_start, now):
            minutes = overlap_minutes(t["reportedAt"], t["resolvedAt"] or now, month_start, now)
            down_by_item[t["equipmentId"]] = down_by_item.get(t["equipmentId"], 0) + minutes
        period = _minutes(month_start, now)
        total_down = sum(min(period, down_by_item.get(e["id"], 0)) for e in live)
        uptime = uptime_percent(period * len(live), total_down) if live else None

        down_now = [e for e in live if e["status"] == "Breakdown"]
        open_down = repo.open_down_tickets(conn, [e["id"] for e in down_now]) if down_now else []
        wards = bme.lookup(conn, "hospital_wards", [e["wardId"] for e in down_now])
        critical_down = []
        for e in down_now:
            t = next((x for x in open_down if x["equipmentId"] == e["id"]), None)
            critical_down.append({
                "equipmentId": e["id"], "assetCode": e["assetCode"], "name": e["name"],
                "wardName": wards.get(e["wardId"]) if e["wardId"] else None,
                "since": bme.iso(t["reportedAt"] if t else e["updatedAt"]),
                "ticketNumber": t["ticketNumber"] if t else "",
            })
    by_priority = {t["label"]: t["count"] for t in tickets}
    return {
        "today": today, "totalEquipment": sum(r["count"] for r in status),
        "byStatus": sorted(status, key=lambda r: -r["count"]), **counts,
        "openTicketsByPriority": [{"label": p, "count": by_priority.get(p, 0)}
                                  for p in TICKET_PRIORITIES],
        "criticalUptimePercent": uptime, "criticalDown": critical_down,
    }


def _avg(values: list[int]):
    return half_up(sum(values) / len(values)) if values else None


def report(request: Request, user: User, query: dict) -> dict:
    tenant = user.tenant_id
    with request.app.state.engine.begin() as conn:
        today = bme.today(conn, tenant)
        zone = bme.time_zone(conn, tenant)
        start_day = query.get("from") or f"{today[:7]}-01"
        end_day = query.get("to") or today
        if end_day < start_day:
            raise bad_request('"To" must be on or after "from"')
        if days_between(start_day, end_day) > MAX_REPORT_DAYS:
            raise bad_request("Pick a range of one year or less")
        branches = bme.branch_ids(conn, request, user, query.get("branchId"))
        start = clinic_day_start(start_day, zone)
        end_of_range = clinic_day_start(add_days(end_day, 1), zone)
        now = utc_now()
        end = end_of_range if end_of_range < now else now
        base = {
            "from": start_day, "to": end_day, "ticketsRaised": 0, "breakdowns": 0,
            "ticketsResolved": 0, "mttrMinutes": None, "downtimeMinutes": 0, "pmVisitsDone": 0,
            "pmVisitsFailed": 0, "pmCompliancePercent": None, "calibrationsDone": 0,
            "calibrationCompliancePercent": None, "byEquipment": [], "byWard": [],
        }
        if not branches:
            return base
        equipment = repo.equipment_list(conn, tenant, branches)
        ids = [e["id"] for e in equipment]
        if not ids:
            return base
        raised = repo.raised_tickets(conn, ids, start, end)
        down = _down_tickets(conn, ids, start, end)

        def in_range(moment) -> bool:
            return bool(moment) and start <= moment < end

        raised_in_range = [t for t in raised if in_range(t["reportedAt"])]
        resolved_in_range = [t for t in raised
                             if t["status"] != "Cancelled" and in_range(t["resolvedAt"])]
        repair_times = [t["downtimeMinutes"] for t in resolved_in_range
                        if t["equipmentDown"] and t["downtimeMinutes"] is not None]
        period = _minutes(start, end)
        per_item = {e["id"]: {"breakdowns": 0, "down": 0, "repairs": []} for e in equipment}
        for t in raised_in_range:
            if t["equipmentDown"] and t["status"] != "Cancelled":
                per_item[t["equipmentId"]]["breakdowns"] += 1
        for t in down:
            per_item[t["equipmentId"]]["down"] += overlap_minutes(
                t["reportedAt"], t["resolvedAt"] or now, start, end)
        for t in resolved_in_range:
            if t["equipmentDown"] and t["downtimeMinutes"] is not None:
                per_item[t["equipmentId"]]["repairs"].append(t["downtimeMinutes"])
        categories = bme.lookup(conn, "bme_categories", [e["categoryId"] for e in equipment])
        wards = bme.lookup(conn, "hospital_wards", [e["wardId"] for e in equipment])
        branch_names = bme.lookup(conn, "branches", [e["branchId"] for e in equipment])

        by_equipment = []
        for e in equipment:
            p = per_item[e["id"]]
            capped = min(period, p["down"])
            by_equipment.append({
                "equipmentId": e["id"], "assetCode": e["assetCode"], "name": e["name"],
                "categoryName": categories.get(e["categoryId"], ""),
                "wardName": wards.get(e["wardId"]) if e["wardId"] else None,
                "criticality": e["criticality"], "breakdowns": p["breakdowns"],
                "downtimeMinutes": capped, "mttrMinutes": _avg(p["repairs"]),
                "uptimePercent": None if e["status"] == "Condemned"
                else uptime_percent(period, capped),
            })
        by_equipment = [r for r in by_equipment if r["breakdowns"] > 0 or r["downtimeMinutes"] > 0]
        by_equipment.sort(key=lambda r: (-r["downtimeMinutes"], -r["breakdowns"]))

        ward_rows: dict[str, dict] = {}
        for e in equipment:
            if e["status"] == "Condemned":
                continue
            key = e["wardId"] or f"none:{e['branchId']}"
            row = ward_rows.setdefault(key, {
                "wardId": e["wardId"], "branchName": branch_names.get(e["branchId"], ""),
                "wardName": (wards.get(e["wardId"], "Ward") if e["wardId"] else "No ward"),
                "equipment": 0, "breakdowns": 0, "downtimeMinutes": 0})
            p = per_item[e["id"]]
            row["equipment"] += 1
            row["breakdowns"] += p["breakdowns"]
            row["downtimeMinutes"] += min(period, p["down"])

        pm = repo.pm_summary(conn, ids, start_day, end_day, today)
        cal = repo.calibration_summary(conn, ids, today)
    return {
        "from": start_day, "to": end_day, "ticketsRaised": len(raised_in_range),
        "breakdowns": len([t for t in raised_in_range
                           if t["equipmentDown"] and t["status"] != "Cancelled"]),
        "ticketsResolved": len(resolved_in_range), "mttrMinutes": _avg(repair_times),
        "downtimeMinutes": sum(min(period, p["down"]) for p in per_item.values()),
        "pmVisitsDone": pm["done"], "pmVisitsFailed": pm["failed"],
        "pmCompliancePercent": percent(pm["pmOnTime"], pm["pmPlans"]),
        "calibrationsDone": pm["calibrations"],
        "calibrationCompliancePercent": percent(cal["valid"], cal["needed"]),
        "byEquipment": by_equipment,
        "byWard": sorted(ward_rows.values(), key=lambda r: -r["downtimeMinutes"]),
    }

