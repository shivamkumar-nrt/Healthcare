"""The doctor-approved substitution list."""

from app.core import clock
from app.common.filters.errors import bad_request
from app.core.pharmacy_common import entity, find, insert, journal, num, update
from app.core.pharmacy_core2 import require
from app.core.pharmacy_values import round2
from app.modules.pharmacy_core2_substitutions.repository import pharmacy_core2_substitutions_repository as repo
from app.modules.pharmacy_core2_substitutions.entity.pharmacy_core2_substitutions_entity import KIND as _KIND, TABLE as _TABLE


def _medicines(conn, tenant: str, ids, extra: str = "") -> dict:
    rows = repo.medicines_by_id(conn, tenant, ids, extra)
    return {str(r["id"]): r for r in rows}


def _identify(medicine) -> dict | None:
    if not medicine:
        return None
    return {"id": str(medicine["id"]), "code": medicine["code"], "name": medicine["name"],
            "genericName": medicine["genericName"], "strength": medicine["strength"],
            "dosageForm": medicine["dosageForm"]}


def listing(conn, tenant: str, medicine_id, include_inactive: bool) -> list:
    rows = repo.list_substitutions(conn, tenant, medicine_id, include_inactive)
    medicines = _medicines(conn, tenant, [r[k] for r in rows for k in
                                          ("prescribedMedicineId", "substituteMedicineId")])
    return [{**entity(r),
             "prescribedMedicine": _identify(medicines.get(str(r["prescribedMedicineId"]))),
             "substituteMedicine": _identify(medicines.get(str(r["substituteMedicineId"])))}
            for r in rows]


def create(conn, request, user, body: dict) -> dict:
    prescribed, substitute = body["prescribedMedicineId"], body["substituteMedicineId"]
    if prescribed == substitute:
        raise bad_request("A medicine cannot be a substitute for itself.")
    if len(_medicines(conn, user.tenant_id, [prescribed, substitute])) != 2:
        raise bad_request("Both the prescribed medicine and the substitute must exist in this"
                          " pharmacy.")
    profile = repo.user_name_parts(conn, user.id)
    name = " ".join(p for p in (profile["firstName"], profile["lastName"]) if p).strip() \
        if profile else ""
    existing = repo.find_pair(conn, user.tenant_id, prescribed, substitute)
    both = body.get("isBidirectional")
    values = {"approvedByUserId": user.id, "approvedByName": name or "Prescriber",
              "approvedAt": clock.now_local(),
              "isBidirectional": False if both is None else both, "isActive": True,
              "notes": (body.get("notes") or "").strip() or None}
    if existing:
        row = update(conn, _TABLE, existing, values)
    else:
        row = insert(conn, _TABLE, {"tenantId": user.tenant_id,
                                    "prescribedMedicineId": prescribed,
                                    "substituteMedicineId": substitute, **values})
    saved = entity(row)
    journal(conn, request, user, "UPDATE" if existing else "CREATE", _KIND, row["id"], None,
            {k: saved[k] for k in ("prescribedMedicineId", "substituteMedicineId",
                                   "isBidirectional", "approvedByName")})
    return saved


def withdraw(conn, request, user, row_id: str) -> dict:
    row = require(find(conn, _TABLE, user.tenant_id, row_id),
                  "Substitution approval not found.")
    saved = update(conn, _TABLE, row, {"isActive": False})
    journal(conn, request, user, "UPDATE", _KIND, saved["id"], {"isActive": True},
            {"isActive": False})
    return entity(saved)


def options(conn, tenant: str, prescribed: str) -> list:
    approvals = repo.active_approvals_for(conn, tenant, prescribed)
    if not approvals:
        return []
    candidates, allowed, approved_by = set(), set(), {}
    for a in approvals:
        first, second = str(a["prescribedMedicineId"]), str(a["substituteMedicineId"])
        candidates |= {first, second}
        approved_by[second if first == prescribed else first] = a["approvedByName"]
        if first == prescribed:
            allowed.add(second)
        elif a["isBidirectional"] and second == prescribed:
            allowed.add(first)
    candidates.discard(prescribed)
    found = []
    for medicine in _medicines(conn, tenant, candidates, ' AND "isActive"').values():
        medicine_id = str(medicine["id"])
        if medicine_id not in allowed:
            continue
        found.append({
            "medicineId": medicine_id, "name": medicine["name"], "strength": medicine["strength"],
            "stockQty": num(medicine["stockQty"]),
            "salesUnitLabel": medicine["salesUnitLabel"] or None,
            "purchaseUnitLabel": medicine["purchaseUnitLabel"] or None,
            "unitsPerPurchaseUnit": max(1, num(medicine["unitsPerPurchaseUnit"]) or 1),
            "sellingPrice": round2(medicine["sellingPrice"]),
            "approvedByName": approved_by.get(medicine_id) or "Prescriber"})
    return sorted(found, key=lambda c: (c["stockQty"] <= 0, -c["stockQty"]))
