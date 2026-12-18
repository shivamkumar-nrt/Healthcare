"""In-app notices to the biomedical team. Port of biomedical-alerts.service.ts.

The daily round-up (a cron job every quarter hour in NestJS) is ported as `daily_for_branch`
and `daily_check`; nothing in this app schedules them.
"""

import logging
from datetime import UTC, datetime

from sqlalchemy.engine import Connection, Engine

from app.core import biomedical as bme
from app.core.biomedical_rules import add_days, is_daily_check_due
from app.modules.appointments.repository import appointments_repository as records
from app.modules.biomedical_tickets.repository import biomedical_tickets_repository as repo
from app.modules.notifications.service import notifications_notices_service as notices

logger = logging.getLogger(__name__)


def _recipients(conn: Connection, tenant_id: str, branch_id: str) -> list[str]:
    """Active holders of a maintenance or complaint-handling permission in this branch, or in none."""
    return [r["id"] for r in repo.alert_recipients(
        conn, tenant_id, branch_id, list(bme.ALERT_RECIPIENT_PERMISSIONS))]


def ticket_raised(engine: Engine, ticket: dict, equipment: dict) -> None:
    """Tells the team about a new ticket; a failure is logged and never reaches the caller."""
    try:
        urgent = ticket["priority"] == "Critical" or (
            ticket["equipmentDown"] and equipment["criticality"] == "Critical")
        with engine.connect() as conn:
            users = _recipients(conn, ticket["tenantId"], ticket["branchId"])
        kind_of = "Breakdown" if ticket["equipmentDown"] else "Complaint"
        notices.notify_tenant_users(
            engine, ticket["tenantId"], [u for u in users if u != ticket["reportedByUserId"]],
            title=f"{'Urgent: ' if urgent else ''}{kind_of} {ticket['ticketNumber']}",
            message=f"{equipment['assetCode']} {equipment['name']} — {ticket['priority']} priority.",
            entity_type="bme_ticket", entity_id=ticket["id"], action_label="Open ticket",
            action_url=f"/biomedical/complaints?ticket={ticket['id']}",
            kind="error" if urgent else "warning")
    except Exception as error:
        logger.error("Ticket notice failed for %s: %s", ticket["id"], type(error).__name__)


def ticket_resolved(engine: Engine, ticket: dict, equipment: dict) -> None:
    """Tells whoever raised a ticket that it is resolved."""
    try:
        notices.notify_tenant_users(
            engine, ticket["tenantId"], [ticket["reportedByUserId"]],
            title=f"Resolved: {ticket['ticketNumber']}",
            message=f"{equipment['assetCode']} {equipment['name']} is fixed.",
            entity_type="bme_ticket_resolved", entity_id=ticket["id"],
            action_label="Open ticket",
            action_url=f"/biomedical/complaints?ticket={ticket['id']}", kind="success")
    except Exception as error:
        logger.error("Resolve notice failed for %s: %s", ticket["id"], type(error).__name__)


def daily_check(engine: Engine) -> None:
    """For clinics where it is now 07:15 local time; the caller runs it every quarter hour."""
    with engine.connect() as conn:
        branches = repo.active_branches(conn)
    now = datetime.now(UTC)
    due: dict[str, bool] = {}
    for item in branches:
        try:
            tenant = item["tenantId"]
            if tenant not in due:
                with engine.connect() as conn:
                    zone = bme.time_zone(conn, tenant)
                due[tenant] = is_daily_check_due(_local_minutes(zone, now))
            if due[tenant]:
                daily_for_branch(engine, tenant, item["branchId"])
        except Exception as error:
            logger.error("Daily biomedical check failed for %s/%s: %s", item["tenantId"],
                         item["branchId"], type(error).__name__)


def _local_minutes(zone: str, moment: datetime) -> int:
    from zoneinfo import ZoneInfo
    try:
        local = moment.astimezone(ZoneInfo((zone or "").strip() or records.DEFAULT_TIME_ZONE))
    except Exception:
        local = moment.astimezone(ZoneInfo(records.DEFAULT_TIME_ZONE))
    return local.hour * 60 + local.minute


def daily_for_branch(engine: Engine, tenant_id: str, branch_id: str) -> None:
    """One notice per branch per day, replaced if the job runs again."""
    with engine.begin() as conn:
        settings = bme.settings(conn, tenant_id)
        today = bme.today(conn, tenant_id)
        soon = add_days(today, settings["expiryAlertDays"])
        row = repo.daily_counts(conn, tenant_id, branch_id, today, soon)
        users = _recipients(conn, tenant_id, branch_id)
    parts = []
    if row["pmOverdue"]:
        parts.append(f"{row['pmOverdue']} PM overdue")
    if row["calibrationDue"]:
        parts.append(f"{row['calibrationDue']} calibration due")
    if row["contractsExpiring"]:
        parts.append(f"{row['contractsExpiring']} AMC/CMC expiring")
    if not parts:
        return
    notices.notify_tenant_users(
        engine, tenant_id, users, title="Equipment maintenance due",
        message=f"{', '.join(parts)}.", entity_type="bme_daily", entity_id=branch_id,
        action_label="Open dashboard", action_url="/biomedical/dashboard", kind="warning")
