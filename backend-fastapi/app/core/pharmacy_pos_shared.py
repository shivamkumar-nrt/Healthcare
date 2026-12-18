"""Small rules of TenantPharmacyService that several POS packages use."""

from fastapi import Request
from sqlalchemy.engine import Connection

from app.common.guards.auth import User
from app.core.branches import assert_branch_allowed, resolve_scope
from app.common.filters.errors import bad_request, forbidden, not_found
from app.core.pharmacy_common import fetch_one, find, insert, scalar
from app.core.pharmacy_values import round2


def write_branch(conn: Connection, user: User, request: Request, branch_id=None,
                 pharmacy_id=None) -> str | None:
    """resolveWriteBranchId: the same rule as the read interceptor, for a write."""
    if pharmacy_id:
        counter = find(conn, "pharmacy_locations", user.tenant_id, pharmacy_id)
        if not counter:
            raise not_found("Pharmacy counter not found")
        assert_branch_allowed(conn, user, str(counter["branchId"]) if counter["branchId"] else None)
    if branch_id:
        assert_branch_allowed(conn, user, str(branch_id))
        return str(branch_id)
    if pharmacy_id:
        return None
    scope = resolve_scope(conn, user)
    active = (request.headers.get("x-active-branch-id") or "").strip()
    if active and active in scope.branch_ids:
        return active
    if scope.tenant_wide:
        return None
    if not scope.branch_ids:
        raise forbidden("You are not assigned to any branch. Ask an admin to add you to one.")
    return scope.branch_ids[0]


def wallet_balance(conn: Connection, tenant: str, patient_id) -> float:
    return float(scalar(
        conn, 'SELECT COALESCE(SUM(amount), 0) FROM patient_wallet_entries WHERE'
              ' "tenantId" = :t AND "patientId" = :p AND "deletedAt" IS NULL',
        t=tenant, p=patient_id) or 0)


def wallet_entry(conn: Connection, user: User, patient_id, amount: float, source: str,
                 reference=None, note=None) -> dict:
    """Positive credits the patient, negative spends; a spend never goes below zero."""
    balance = wallet_balance(conn, user.tenant_id, patient_id)
    if amount < 0 and -amount > balance:
        raise bad_request(f"The advance holds ₹{balance:.2f}; ₹{-amount:.2f} cannot be"
                          " taken from it.")
    return insert(conn, "patient_wallet_entries", {
        "tenantId": user.tenant_id, "patientId": patient_id, "amount": amount, "source": source,
        "reference": reference, "note": note, "runningBalance": round2(balance + amount),
        "actorUserId": user.id})


def assert_sale_scope(conn: Connection, user: User, sale_id) -> None:
    """assertSaleInBranchScope."""
    sale = fetch_one(conn, 'SELECT "branchId" FROM pharmacy_pos_sales WHERE id = :i'
                           ' AND "tenantId" = :t AND "deletedAt" IS NULL',
                     i=sale_id, t=user.tenant_id)
    if sale and sale["branchId"]:
        assert_branch_allowed(conn, user, str(sale["branchId"]))
