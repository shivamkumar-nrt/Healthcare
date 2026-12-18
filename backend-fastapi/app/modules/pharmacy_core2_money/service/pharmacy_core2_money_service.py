"""A patient's advance: top the wallet up."""

from app.core.pharmacy_common import entity
from app.modules.pharmacy_core2_money.repository import pharmacy_core2_money_repository as repo
from app.modules.pharmacy_core2_money.entity.pharmacy_core2_money_entity import TOP_UP_SOURCE


def top_up(conn, user, patient_id: str, body: dict) -> dict:
    amount = body["amount"]
    balance = float(repo.balance(conn, user.tenant_id, patient_id))
    values = {"tenantId": user.tenant_id, "patientId": patient_id, "amount": amount,
              "source": TOP_UP_SOURCE, "reference": body.get("reference"),
              "note": body.get("note"), "runningBalance": balance + amount,
              "actorUserId": user.id}
    row = repo.add_entry(conn, values)
    return {**entity(row), "amount": amount}
