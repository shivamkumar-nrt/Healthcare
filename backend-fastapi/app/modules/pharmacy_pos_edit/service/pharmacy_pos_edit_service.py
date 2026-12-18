"""POS edit service: runs the settings update and the bill adjustment in their transactions."""

from fastapi import Request
from sqlalchemy.engine import Engine

from app.core import pharmacy_pos_view as view
from app.core.pharmacy_common import find, has_permission
from app.core.pharmacy_stock import write_tx
from app.common.guards.auth import User
from app.modules.pharmacy_pos_edit.service import pharmacy_pos_edit_adjust_service as adjust
from app.modules.pharmacy_pos_edit.service import pharmacy_pos_edit_settings_service as settings


def update_pos_settings(engine: Engine, user: User, request: Request, body: dict) -> dict:
    with engine.connect() as conn:
        may = settings.permissions(conn, user, body)
    with write_tx(engine) as conn:
        data = settings.update_settings(conn, request, user, body, may)
    patch = body.get("alertSettings")
    with engine.begin() as conn:
        alerts = settings.update_alerts(conn, request, user, patch) if patch is not None \
            else settings.resolve_alerts(settings.pos_settings(conn, user.tenant_id)[
                "alertSettings"])
    return {**data, "alertSettings": alerts}


def adjust_pos_sale(engine: Engine, user: User, request: Request, sale_id: str,
                    body: dict) -> dict:
    with engine.connect() as conn:
        may = has_permission(conn, user, "tenant:pharmacy.billing:refund")
    with write_tx(engine) as conn:
        adjust.adjust_sale(conn, request, user, sale_id, body, may)
    with engine.connect() as conn:
        return view.detail(conn, user.tenant_id,
                           find(conn, "pharmacy_pos_sales", user.tenant_id, sale_id))
