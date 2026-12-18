"""/pharmacy/reports/{grn-register,supplier-recovery,audit-trail,movement}: HTTP routes only."""

from fastapi import APIRouter, Depends, Request

from app.common.guards.auth import User
from app.core.pharmacy_common import redact
from app.core.pharmacy_core2 import PREFIX, allow, may_costs, read
from app.core.pharmacy_http import ok, query_dto
from app.modules.pharmacy_core2_opsreports.service import pharmacy_core2_opsreports_service as service
from app.modules.pharmacy_core2_opsreports.dto.pharmacy_core2_opsreports_dto import AUDIT, GRN, MOVEMENT, RANGE
from app.modules.pharmacy_core2_opsreports.entity.pharmacy_core2_opsreports_entity import RECOVERY_COSTS

router = APIRouter(prefix=PREFIX, tags=["pharmacy"])


def _report(request, user, work, hidden=None):
    """`hidden`: cost keys beyond the standard ones; None means nothing is redacted."""
    def run(conn):
        data = work(conn)
        if hidden is not None and not may_costs(conn, user):
            data = redact(data, hidden)
        return data

    return read(request, run)


@router.get("/reports/grn-register")
def grn_register(request: Request,
                 user: User = Depends(allow("inventory:purchase", "accounting:read"))):
    query = query_dto(request, user, GRN)
    return ok(_report(request, user, lambda c: service.grn_register(c, user.tenant_id, query)),
              "GRN register built successfully")


@router.get("/reports/supplier-recovery")
def supplier_recovery(request: Request,
                      user: User = Depends(allow("inventory:expiry", "accounting:read"))):
    query = query_dto(request, user, RANGE)
    return ok(_report(request, user,
                      lambda c: service.supplier_recovery(c, user.tenant_id, query),
                      RECOVERY_COSTS), "Supplier recovery report built successfully")


@router.get("/reports/audit-trail")
def audit_trail(request: Request,
                user: User = Depends(allow("accounting:read", "inventory:stock"))):
    query = query_dto(request, user, AUDIT, number="limit")
    return ok(_report(request, user, lambda c: service.audit_trail(c, user.tenant_id, query)),
              "Audit trail built successfully")


@router.get("/reports/movement")
def movement(request: Request, user: User = Depends(allow("inventory:stock"))):
    query = query_dto(request, user, MOVEMENT, number="windowDays")
    return ok(_report(request, user, lambda c: service.movement(c, user.tenant_id, query), ()),
              "Movement analysis generated successfully")
