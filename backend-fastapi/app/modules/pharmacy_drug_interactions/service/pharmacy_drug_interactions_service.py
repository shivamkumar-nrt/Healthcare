"""TenantPharmacyDrugInteractionsService."""

from sqlalchemy.exc import IntegrityError

from app.core.pharmacy_common import conflict
from app.common.filters.errors import bad_request
from app.modules.ipd_ai.service.ipd_ai_medicines_service import _ingredient, _ingredients, _mentions
from app.modules.pharmacy_drug_interactions.repository import pharmacy_drug_interactions_repository as repo
from app.modules.pharmacy_drug_interactions.entity.pharmacy_drug_interactions_entity import FIELDS, RANK, STARTER

def _present(row) -> dict:
    return {"id": str(row["id"]), **{k: row[k] for k in FIELDS}}


def list_rules(conn, tenant: str, query: dict) -> list:
    rows = repo.list_all(conn, tenant, query.get("includeInactive"))
    term = _ingredient(query.get("search"))
    return [_present(r) for r in rows
            if not term or term in _ingredient(r["ingredientA"])
            or term in _ingredient(r["ingredientB"])]


def _values(dto: dict) -> dict:
    return {"ingredientA": dto["ingredientA"], "ingredientB": dto["ingredientB"],
            "severity": dto["severity"], "effect": dto["effect"],
            "advice": (dto.get("advice") or "").strip() or None}


def _assert_pair(dto: dict) -> None:
    if _ingredient(dto["ingredientA"]) == _ingredient(dto["ingredientB"]):
        raise bad_request("An interaction needs two different ingredients.")


def _unique(save):
    try:
        return save()
    except IntegrityError as error:
        if getattr(error.orig, "pgcode", None) == "23505":
            raise conflict("This pair of ingredients is already in the list.") from None
        raise


def create(conn, tenant: str, dto: dict) -> dict:
    _assert_pair(dto)
    active = dto.get("isActive")
    values = {"tenantId": tenant, **_values(dto), "source": "manual",
              "isActive": True if active is None else active}
    return _present(_unique(lambda: repo.insert(conn, values)))


def update_rule(conn, tenant: str, row_id: str, dto: dict) -> dict:
    _assert_pair(dto)
    row = repo.find_or_404(conn, tenant, row_id)
    active = dto.get("isActive")
    values = {**_values(dto), "isActive": row["isActive"] if active is None else active}
    return _present(_unique(lambda: repo.update(conn, row, values)))


def remove(conn, tenant: str, row_id: str) -> dict:
    row = repo.find_or_404(conn, tenant, row_id)
    repo.soft_delete(conn, tenant, row["id"])
    return {"id": row_id}


def load_starter_list(conn, tenant: str) -> dict:
    def pair(a, b):
        return tuple(sorted((_ingredient(a), _ingredient(b))))

    have = {pair(r["ingredientA"], r["ingredientB"]) for r in repo.live_rules(conn, tenant)}
    fresh = [rule for rule in STARTER if pair(rule[0], rule[1]) not in have]
    for a, b, severity, effect, advice in fresh:
        repo.insert(conn, {"tenantId": tenant, "ingredientA": a, "ingredientB": b,
                           "severity": severity, "effect": effect, "advice": advice,
                           "source": "starter", "isActive": True})
    return {"added": len(fresh), "skipped": len(STARTER) - len(fresh)}


def _match(rule, first: tuple, second: tuple):
    a = next((x for x in first[1] if _mentions(x, rule["ingredientA"])), None)
    b = next((x for x in second[1] if _mentions(x, rule["ingredientB"])), None)
    return (first, a, second, b) if a and b else None


def check(conn, tenant: str, medicine_ids: list) -> list:
    ids = list(dict.fromkeys(medicine_ids))
    if len(ids) < 2:
        return []
    medicines = repo.medicines_by_ids(conn, tenant, ids)
    rules = repo.active_rules(conn, tenant)
    if not rules:
        return []
    items = [(m, _ingredients(m)) for m in medicines]

    def side(hit, name):
        return {"medicineId": str(hit[0]["id"]), "name": hit[0]["name"], "ingredient": name}

    found = []
    for i, left in enumerate(items):
        for right in items[i + 1:]:
            for rule in rules:
                hit = _match(rule, left, right) or _match(rule, right, left)
                if hit:
                    found.append({"ruleId": str(rule["id"]), "severity": rule["severity"],
                                  "effect": rule["effect"], "advice": rule["advice"],
                                  "first": side(hit[0], hit[1]), "second": side(hit[2], hit[3])})
    return sorted(found, key=lambda f: RANK[f["severity"]])
