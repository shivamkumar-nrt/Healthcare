"""The staff notice a package raises for its clinician (notifyStaff): the in-app row,
the live bell push, and the clinic's e-mail and webhook channels for the event."""

import logging

from sqlalchemy.engine import Engine

from app.core import staff_notify

logger = logging.getLogger("klinivate")
EVENT = "staff_procedure_assigned"
MONTHS = ("Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec")


def notice_date(value: str) -> str:
    year, month, day = value[:10].split("-")
    return f"{int(day)} {MONTHS[int(month) - 1]} {year}"


def notice_amount(value) -> str:
    """Intl en-IN: the last three digits, then groups of two."""
    whole, paise = f"{float(value):.2f}".split(".")
    head, grouped = whole[:-3], whole[-3:]
    while head:
        head, grouped = head[:-2], f"{head[-2:]},{grouped}"
    return f"Rs. {grouped}.{paise}"


def notify_clinician(engine: Engine, *, tenant_id: str, clinician_id: str, actor_id: str,
                     title: str, message: str, entity_type: str, entity_id: str,
                     patient_id: str) -> None:
    """Never fails the caller: a notice that cannot be delivered is only logged."""
    if clinician_id == actor_id:
        return
    staff_notify.notify_staff(
        engine, tenant_id, EVENT, title=title, message=message, entity_type=entity_type,
        entity_id=entity_id, user_ids=[clinician_id], actor_user_id=actor_id,
        action_label="Open patient", action_url=f"/patients/all-patients/{patient_id}")
