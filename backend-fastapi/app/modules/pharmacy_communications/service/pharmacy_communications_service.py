"""PharmacyCommunicationsService and pharmacy.channel-status.ts."""

from datetime import UTC, datetime, timedelta

from app.common.filters.errors import bad_request
from app.core.mailer import settings_row
from app.core.pharmacy_common import entity
from app.core.staff_notice import default_matrix
from app.modules.pharmacy_communications.repository import pharmacy_communications_repository as repo
from app.modules.pharmacy_communications.entity.pharmacy_communications_entity import (
    CHANNELS, EVENTS, IST, PRESENT_KEYS, PROVIDERS, SENDS, STATUS_CHANNELS)


def period(date_from, date_to) -> dict:
    """communicationsPeriod: clinic calendar days, as UTC column values."""
    today = (datetime.now(UTC) + IST).date().isoformat()
    to = (date_to or "")[:10] or today
    start = (date_from or "")[:10] or (datetime.fromisoformat(to) - timedelta(days=29)
                                       ).date().isoformat()
    try:
        from_day, to_day = datetime.fromisoformat(start), datetime.fromisoformat(to)
    except ValueError:
        raise bad_request("dateFrom and dateTo must be dates.") from None
    if from_day > to_day:
        raise bad_request("dateFrom must not be after dateTo.")
    if (to_day - from_day).days > 366:
        raise bad_request("Choose a period of at most one year.")

    def column(day: datetime) -> str:
        return (day - IST).strftime("%Y-%m-%d %H:%M:%S")

    return {"dateFrom": start, "dateTo": to, "fromUtc": column(from_day),
            "toUtcExclusive": column(to_day + timedelta(days=1))}


def present(row: dict) -> dict:
    shown = entity(row)
    return {k: shown.get(k) for k in PRESENT_KEYS}


def summary(conn, window: dict, where: list, params: dict) -> dict:
    rows = repo.count_by_channel_status(conn, where, params)
    by_channel: dict = {}
    for row in rows:
        if row["channel"] not in CHANNELS:
            continue
        entry = by_channel.setdefault(row["channel"], {"channel": row["channel"], "sent": 0,
                                                       "skipped": 0, "failed": 0, "total": 0})
        key = {"SENT": "sent", "SKIPPED": "skipped", "FAILED": "failed"}.get(row["status"])
        if not key:
            continue
        entry[key] += int(row["count"])
        entry["total"] += int(row["count"])
    totals = {k: sum(e[k] for e in by_channel.values()) for k in ("sent", "skipped", "failed",
                                                                  "total")}
    empty = {"sent": 0, "skipped": 0, "failed": 0, "total": 0}
    return {"dateFrom": window["dateFrom"], "dateTo": window["dateTo"], "total": totals["total"],
            "sent": totals["sent"], "skipped": totals["skipped"], "failed": totals["failed"],
            "byChannel": [by_channel.get(c) or {"channel": c, **empty} for c in CHANNELS]}


def _text(source, key) -> str:
    value = (source or {}).get(key)
    return value.strip() if isinstance(value, str) else ""


def _has(source, key) -> bool:
    value = (source or {}).get(key)
    if isinstance(value, bool):
        return False
    if isinstance(value, (int, float)):
        return value > 0
    return isinstance(value, str) and bool(value.strip())


def _configured(channel: str, settings: dict) -> bool:
    if channel == "in_app":
        return True
    if channel == "email":
        return (_has(settings.get("email"), "smtpHost") and _has(settings.get("email"), "smtpPort")
                and _has(settings.get("email"), "username") and bool(settings.get("emailPassword")))
    if channel == "sms":
        return (_has(settings.get("sms"), "provider") and _has(settings.get("sms"), "accountSid")
                and _has(settings.get("sms"), "senderNumber")
                and bool(settings.get("smsAuthToken")))
    return _has(settings.get("whatsapp"), "phoneNumberId") and bool(
        settings.get("whatsappAccessToken"))


def _provider(channel: str, settings) -> str | None:
    if channel == "email":
        return "smtp"
    if channel == "in_app":
        return "klinivate"
    group = (settings or {}).get("sms" if channel == "sms" else "whatsapp")
    raw = _text(group, "provider") or ("twilio" if channel == "sms" else "meta")
    return raw.lower() if raw.lower() in PROVIDERS[channel] else "other"


def _event_on(settings: dict, event: str, channel: str) -> bool:
    stored = ((settings.get("eventMatrix") or {}).get(event) or {}).get(channel)
    value = (default_matrix().get(event) or {}).get(channel) if stored is None else stored
    return bool((settings.get("channelEnabled") or {}).get(channel) and value)


def channel_status(conn, tenant: str) -> dict:
    settings = settings_row(conn, tenant)
    return {"settingsSaved": bool(settings), "channels": [{
        "channel": channel,
        "enabled": bool((settings.get("channelEnabled") or {}).get(channel)) if settings else False,
        "configured": _configured(channel, settings) if settings else False,
        "provider": _provider(channel, settings), "pharmacySends": SENDS[channel],
        "events": [{"eventId": event, "on": _event_on(settings, event, channel) if settings
                    else False} for event in EVENTS]} for channel in STATUS_CHANNELS]}


def log_filters(user, query: dict) -> tuple:
    """The period and the where/params the message log and summary share."""
    window = period(query.get("dateFrom"), query.get("dateTo"))
    where = ['l."tenantId" = :tenant', 'l."createdAt" >= :from_',
             'l."createdAt" < :to_']
    params = {"tenant": user.tenant_id, "from_": window["fromUtc"],
              "to_": window["toUtcExclusive"]}
    if query.get("branchId"):
        where.append('(l."branchId" = :branch OR l."branchId" IS NULL)')
        params["branch"] = query["branchId"]
    return window, where, params


def message_log(engine, user, query: dict, page_query: dict):
    _, where, params = log_filters(user, query)
    for key, column in (("channel", "channel"), ("status", "status"), ("eventId", '"eventId"')):
        if query.get(key):
            where.append(f"l.{column} = :{key}")
            params[key] = query[key]
    with engine.connect() as conn:
        rows, meta, links = repo.paginate_log(conn, page_query, where, params)
    return [present(r) for r in rows], meta, links
