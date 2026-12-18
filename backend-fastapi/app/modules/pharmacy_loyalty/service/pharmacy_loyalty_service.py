"""TenantPharmacyLoyaltyService."""

from app.common.guards.auth import User
from app.common.filters.errors import bad_request, not_found
from app.core.pharmacy_common import entity
from app.core.pharmacy_stock import pos_settings
from app.core.pharmacy_values import round2
from app.modules.pharmacy_loyalty.repository import pharmacy_loyalty_repository as repo
from app.modules.pharmacy_loyalty.entity.pharmacy_loyalty_entity import STATEMENT_KEYS


def _number(value, fallback: float) -> float | int:
    found = float(fallback if value is None else value)
    return int(found) if found.is_integer() else found


def _terms(conn, tenant: str) -> dict:
    row = pos_settings(conn, tenant)
    return {"enabled": bool(row.get("loyaltyEnabled")),
            "rupeesPerPoint": max(0, _number(row.get("loyaltyRupeesPerPoint"), 100)),
            "pointValue": max(0, _number(row.get("loyaltyPointValue"), 1)),
            "minRedeemPoints": max(0, int(_number(row.get("loyaltyMinRedeemPoints"), 0)))}


def _balance(conn, tenant: str, patient_id: str) -> int:
    return int(repo.balance(conn, tenant, patient_id))


def _value(points: int, terms: dict):
    return _number(round2(max(0, points) * terms["pointValue"]), 0)


def statement(conn, tenant: str, patient_id: str) -> dict:
    balance, terms = _balance(conn, tenant, patient_id), _terms(conn, tenant)
    rows = repo.recent_entries(conn, tenant, patient_id)
    keys = STATEMENT_KEYS
    return {"patientId": patient_id, "balance": balance, "valueInRupees": _value(balance, terms),
            "terms": terms,
            "entries": [{k: v for k, v in entity(r).items() if k in keys} for r in rows]}


def _problem(points: int, balance: int, terms: dict) -> str | None:
    if not terms["enabled"]:
        return "Loyalty points are switched off for this clinic."
    if points > balance:
        return f"The patient holds {balance} points; {points} cannot be converted."
    if points < terms["minRedeemPoints"]:
        return f"At least {terms['minRedeemPoints']} points are needed to convert."
    if _value(points, terms) <= 0:
        return "A point has no value set, so there is nothing to convert."
    return None


def redeem(conn, user: User, patient_id: str, points: int) -> dict:
    tenant = user.tenant_id
    if not repo.patient_link(conn, tenant, patient_id):
        raise not_found("Patient not found")
    balance, terms = _balance(conn, tenant, patient_id), _terms(conn, tenant)
    problem = _problem(points, balance, terms)
    if problem:
        raise bad_request(problem)
    value = _value(points, terms)
    held = float(repo.wallet_held(conn, tenant, patient_id))
    advance = repo.insert_wallet_entry(conn, {
        "tenantId": tenant, "patientId": patient_id, "amount": value,
        "source": "loyalty_redemption", "note": f"{points} loyalty points converted",
        "runningBalance": round2(held + value), "actorUserId": user.id})
    repo.insert_loyalty_entry(conn, {
        "tenantId": tenant, "patientId": patient_id, "kind": "redeem", "points": -points,
        "reference": f"Advance {str(advance['id'])[:8]}", "actorUserId": user.id})
    return statement(conn, tenant, patient_id)
