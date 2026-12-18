"""Decisions and response rules shared by pre- and discharge authorisations."""

from datetime import UTC, datetime

from sqlalchemy.engine import Connection

from app.core import insurance_gateway as gateway
from app.common.filters.errors import bad_request
from app.core.insurance_workflow import append, approved_amount


def vings(conn: Connection, entity: dict, operation: str, request: dict) -> dict:
    """A VINGS call for the case's branch; unset keys are left out, as undefined is."""
    return gateway.vings(conn, entity["tenantId"], entity["branchId"], operation,
                         {k: v for k, v in request.items() if v is not None})


def decision(entity: dict, dto_: dict, kind: str) -> dict:
    """The columns a manual decision stores. `entity` is the freshly read row."""
    status = dto_["status"]
    if entity["status"] not in ("SUBMITTED", "UNDER_REVIEW"):
        raise bad_request(f"Only submitted or under-review {kind} can be decided.")
    values = {"status": status,
              "approvedAmount": approved_amount(entity, dto_, "requestedAmount", "requested")}
    reference = (dto_.get("externalReference") or "").strip()
    if reference:
        values["externalReference"] = reference
    remark = (dto_.get("remarks") or "").strip()
    if remark:
        # Appended, so the query thread is not lost when the case is decided.
        values["remarks"] = append(entity["remarks"], f"{status}: {remark}")
    if status not in ("QUERY", "UNDER_REVIEW"):
        values["decisionAt"] = datetime.now(UTC)
    return values


def cancellable(entity: dict, statuses: tuple, kind: str) -> None:
    if entity["status"] not in statuses:
        word = entity["status"].lower().replace("_", " ", 1)
        raise bad_request(f"A {word} {kind} cannot be cancelled.")
