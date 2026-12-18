"""Port of blood-bank-qr.service.ts. The QR holds only the opaque token."""

import logging
import re

from sqlalchemy.engine import Engine

from app.core.blood_bank import core, db
from app.common.filters.errors import not_found
from app.modules.blood_bank_qr.service import blood_bank_qr_label_service as label_pdf
from app.modules.blood_bank_qr.service import blood_bank_qr_render_service as render
from app.modules.blood_bank_traceability.service.blood_bank_traceability_service import unit_traceability

logger = logging.getLogger(__name__)

TOKEN = re.compile(r"[A-Za-z0-9_-]{16,64}")
PERMISSIONS = {
    "VIEW": "qr:read",
    "VIEW_HISTORY": "qr:read",
    "PRINT_LABEL": "qr:create",
    "RESERVE": "reservation:create",
    "VIEW_RESERVATION": "reservation:read",
    "VIEW_ISSUE": "issue:read",
    "QUARANTINE": "inventory:status",
    "RELEASE_QUARANTINE": "inventory:status",
    "REQUEST_DISPOSAL": "disposal:create",
    "RECORD_TEST": "testing:results",
    "VERIFY_TEST": "testing:verify",
    "RELEASE_UNIT": "testing:verify",
    "PROCESS_COMPONENTS": "component:create",
}
COMPONENT_ACTIONS = {
    "AVAILABLE": ["VIEW", "PRINT_LABEL", "RESERVE", "QUARANTINE"],
    "QUARANTINE": ["VIEW", "PRINT_LABEL", "RELEASE_QUARANTINE"],
    "RESERVED": ["VIEW", "VIEW_RESERVATION"],
    "ISSUED": ["VIEW", "VIEW_ISSUE"],
    "RETURNED": ["VIEW"],
    "TRANSFERRED": ["VIEW"],
    "EXPIRED": ["VIEW", "REQUEST_DISPOSAL"],
    "REJECTED": ["VIEW", "REQUEST_DISPOSAL"],
    "DISPOSAL_PENDING": ["VIEW"],
    "TRANSFUSED": ["VIEW_HISTORY"],
    "DISPOSED": ["VIEW_HISTORY"],
}
UNIT_ACTIONS = {
    "COLLECTED": ["VIEW", "PRINT_LABEL", "RECORD_TEST"],
    "TESTING": ["VIEW", "PRINT_LABEL", "RECORD_TEST"],
    "QUARANTINE": ["VIEW", "PRINT_LABEL", "RECORD_TEST", "VERIFY_TEST", "RELEASE_UNIT"],
    "RELEASED": ["VIEW", "PRINT_LABEL", "PROCESS_COMPONENTS"],
    "PROCESSED": ["VIEW", "PRINT_LABEL"],
    "REJECTED": ["VIEW", "REQUEST_DISPOSAL"],
    "DISPOSAL_PENDING": ["VIEW"],
    "DISPOSED": ["VIEW_HISTORY"],
}
READ_ONLY = ("TRANSFUSED", "DISPOSED")


def _label(kind: str, unit: dict, *, component_number, component_code, components, expires_at,
           bank: dict | None, token: str) -> dict:
    group = unit["bloodGroup"]
    return {
        "kind": kind, "unitNumber": unit["unitNumber"], "componentNumber": component_number,
        "componentCode": component_code, "components": components, "bloodGroup": group,
        "abo": group[:-1], "rh": "NEGATIVE" if group.endswith("-") else "POSITIVE",
        "collectedAt": db.iso(unit["collectedAt"]), "expiresAt": db.iso(expires_at),
        "bloodBankName": bank["name"] if bank else "", "qrPayload": token,
        "scanPath": f"/blood-bank/scan/{token}", "qrPngDataUrl": render.png_data_url(token),
        "qrSvg": render.svg(token), "labelPrintCount": unit["labelPrintCount"],
    }


def unit_label(engine: Engine, tenant_id: str, unit_id: str) -> dict:
    with engine.connect() as conn:
        unit = db.find_one(conn, "blood_bank_units", tenant_id, id=unit_id)
        if not unit:
            raise not_found("Blood unit not found")
        bank = db.find_one(conn, "blood_banks", tenant_id, id=unit["bloodBankId"])
        components = db.find(conn, "blood_bank_components", tenant_id, unitId=unit_id)
    return _label("UNIT", unit, component_number=None, component_code=None,
                  components=[c["componentCode"] for c in components],
                  expires_at=min((c["expiresAt"] for c in components), default=None),
                  bank=bank, token=unit["qrToken"])


def component_label(engine: Engine, tenant_id: str, component_id: str) -> dict:
    with engine.connect() as conn:
        component = db.find_one(conn, "blood_bank_components", tenant_id, id=component_id)
        if not component:
            raise not_found("Blood component not found")
        unit = db.find_one(conn, "blood_bank_units", tenant_id, id=component["unitId"])
        bank = db.find_one(conn, "blood_banks", tenant_id, id=component["bloodBankId"])
    if not unit:
        raise not_found("Blood unit not found")
    return _label("COMPONENT", unit, component_number=component["componentNumber"],
                  component_code=component["componentCode"],
                  components=[component["componentCode"]], expires_at=component["expiresAt"],
                  bank=bank, token=component["qrToken"])


def label_file(label: dict) -> tuple[str, bytes]:
    """(file name, PDF bytes)."""
    name = label["componentNumber"] if label["componentNumber"] is not None \
        else label["unitNumber"]
    grey = render.pixels(render.modules(label["qrPayload"]))
    return f"{name}-label.pdf", label_pdf.render(label, grey)


def mark_unit_label_printed(engine: Engine, ctx: core.Ctx, unit_id: str) -> dict:
    with engine.begin() as conn:
        unit = core.lock_unit(conn, ctx.tenant_id, unit_id)
        printed_at = db.now()
        previous = unit["labelPrintCount"]
        count = previous + 1
        db.update(conn, "blood_bank_units", unit, {
            "labelPrintCount": count, "labelPrintedAt": printed_at,
            "updatedByUserId": ctx.user_id})
        core.record_event(conn, ctx.tenant_id, unit_id=unit_id, event_type="LABEL_PRINTED",
                          actor_user_id=ctx.user_id, data={"printCount": count},
                          occurred_at=printed_at)
        core.audit(conn, ctx, "UPDATE", "blood_bank_unit", unit_id,
                   {"labelPrintCount": previous}, {"labelPrintCount": count})
    return {"id": unit["id"], "unitNumber": unit["unitNumber"], "labelPrintCount": count,
            "labelPrintedAt": db.iso(printed_at)}


def _by_token(conn, table: str, token: str) -> dict | None:
    return db.row(conn, f'SELECT * FROM {table} WHERE "qrToken" = :token'
                        ' AND "deletedAt" IS NULL', token=token)


def scan(engine: Engine, ctx: core.Ctx, token: str) -> dict:
    """Read-only. Another clinic's token is answered exactly like an unknown one."""
    unknown = not_found("QR code not recognised")
    if not TOKEN.fullmatch(token):
        raise unknown
    with engine.connect() as conn:
        component = None
        unit = _by_token(conn, "blood_bank_units", token)
        if not unit:
            component = _by_token(conn, "blood_bank_components", token)
            if not component or component["tenantId"] != ctx.tenant_id:
                raise unknown
            unit = db.find_one(conn, "blood_bank_units", ctx.tenant_id, id=component["unitId"])
        if not unit or unit["tenantId"] != ctx.tenant_id:
            raise unknown

        kind = "COMPONENT" if component else "UNIT"
        status = (component or unit)["status"]
        traceability = unit_traceability(conn, ctx, unit["id"])
        table = COMPONENT_ACTIONS if component else UNIT_ACTIONS
        granted: dict[str, bool] = {}

        def allowed(action: str) -> bool:
            key = f"tenant:blood_bank.{PERMISSIONS[action]}"
            if key not in granted:
                granted[key] = core.has_permission(conn, ctx.user_id, ctx.user_type,
                                                   ctx.tenant_id, key)
            return granted[key]

        actions = [a for a in table.get(status, ["VIEW"]) if allowed(a)]

    try:
        with engine.begin() as conn:
            core.audit(conn, ctx, "VIEW",
                       "blood_bank_component" if component else "blood_bank_unit",
                       (component or unit)["id"], None, {"via": "qr_scan"})
    except Exception:  # a scan still resolves when its audit row cannot be written
        logger.warning("Scan audit failed", exc_info=True)

    return {
        "kind": kind, "status": status,
        "componentId": component["id"] if component else None,
        "componentNumber": component["componentNumber"] if component else None,
        "unitId": unit["id"], "allowedActions": actions, "readOnly": status in READ_ONLY,
        "traceability": traceability,
    }
