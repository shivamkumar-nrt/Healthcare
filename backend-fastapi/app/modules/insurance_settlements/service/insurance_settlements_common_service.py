"""Loading, linked-claim lookup and writes shared by settlements and reconciliations."""

from sqlalchemy.engine import Connection

from app.core.insurance import attach, load
from app.core.insurance_workflow import LINK_RELATION, LINK_SECRETS
from app.modules.insurance_settlements.entity.insurance_settlements_entity import CLAIM_TABLES, NOT_LINKED



def claim_with_link(conn: Connection, claim: dict) -> dict:
    attach(conn, claim, {"patientInsuranceLink": LINK_RELATION})
    link = claim["patientInsuranceLink"]
    if link is not None:
        for name in LINK_SECRETS:
            link.pop(name, None)
    return claim


def claim_names(conn: Connection, claim: dict | None) -> dict:
    """The claim number, patient and insurer a money record is shown with."""
    if claim is None:
        return NOT_LINKED
    link = claim_with_link(conn, dict(claim))["patientInsuranceLink"] or {}
    return {"claimReference": claim["claimNumber"],
            "patientName": (link.get("patient") or {}).get("fullName"),
            "insurerName": (link.get("insurer") or {}).get("name")}


def claim_of(conn: Connection, claim_type: str, claim_id: str, tenant_id: str | None,
             branch_id: str | None = None) -> dict | None:
    table = CLAIM_TABLES.get(claim_type)
    claim = None if table is None else load(conn, table, claim_id, tenant_id)
    if claim is None or (branch_id is not None and claim["branchId"] != branch_id):
        return None
    return claim
