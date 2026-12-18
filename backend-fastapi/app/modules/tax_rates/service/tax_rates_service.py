"""The GST & Taxes master. Port of tax-rates.service.ts.

Every query is scoped by the tenant id from the token.
"""

import unicodedata
from decimal import ROUND_HALF_UP, Decimal

from sqlalchemy.engine import Connection, Engine

from app.common.filters.errors import bad_request, not_found
from app.modules.tax_rates.repository import tax_rates_repository as repo
from app.modules.tax_rates.entity.tax_rates_entity import DEFAULT_RATES


def _fixed(value) -> str:
    """JavaScript's Number(value).toFixed(2)."""
    number = float(value) if value is not None else 0.0
    return str(Decimal(number).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP))


def _name_key(name: str):
    """Close to localeCompare: letters first, then accents, then lowercase first."""
    decomposed = unicodedata.normalize("NFD", name)
    base = "".join(c for c in decomposed if not unicodedata.combining(c))
    return (base.casefold(), decomposed.casefold(), name.swapcase())


def _response(row, usage_count: int) -> dict:
    rate = float(row["ratePercent"])
    return {
        "id": str(row["id"]),
        "name": row["name"],
        "ratePercent": int(rate) if rate.is_integer() else rate,
        "isExempt": row["isExempt"],
        "isActive": row["isActive"],
        "description": row["description"],
        "usageCount": usage_count,
    }


def _usage_by_rate(conn: Connection, tenant_id: str) -> dict[str, int]:
    usage: dict[str, int] = {}
    for rate_id in repo.usage_ids(conn, tenant_id):
        usage[str(rate_id)] = usage.get(str(rate_id), 0) + 1
    return usage


def _find_or_404(conn: Connection, tenant_id: str, rate_id: str) -> dict:
    row = repo.find_by_id(conn, tenant_id, rate_id)
    if not row:
        raise not_found("Tax not found")
    return dict(row)


def _assert_name_free(conn: Connection, tenant_id: str, name: str, except_id=None) -> None:
    if repo.name_taken(conn, tenant_id, name, except_id):
        raise bad_request(f'A tax named "{name}" already exists.')


def list_rates(engine: Engine, tenant_id: str) -> list[dict]:
    """Active first. A clinic with no taxes gets the standard rates on first look."""
    with engine.begin() as conn:
        rows = repo.find_all(conn, tenant_id)
        if not rows:
            repo.insert_defaults(conn, [
                {"tenant": tenant_id, "name": name, "rate": rate, "exempt": exempt}
                for name, rate, exempt in DEFAULT_RATES
            ])
            rows = repo.find_all(conn, tenant_id)
        usage = _usage_by_rate(conn, tenant_id)
    ordered = sorted(
        rows,
        key=lambda r: (
            not r["isActive"],
            not r["isExempt"],
            r["ratePercent"],
            _name_key(r["name"]),
        ),
    )
    return [_response(row, usage.get(str(row["id"]), 0)) for row in ordered]


def create_rate(engine: Engine, tenant_id: str, dto: dict) -> dict:
    name = dto["name"].strip()
    exempt = dto.get("isExempt") is True
    active = dto.get("isActive")
    with engine.begin() as conn:
        _assert_name_free(conn, tenant_id, name)
        row = repo.insert(conn, {
            "tenant": tenant_id,
            "name": name,
            "rate": "0.00" if exempt else _fixed(dto.get("ratePercent")),
            "exempt": exempt,
            "active": True if active is None else active,
            "description": (dto.get("description") or "").strip() or None,
        })
    return _response(row, 0)


def update_rate(engine: Engine, tenant_id: str, rate_id: str, dto: dict) -> dict:
    """A new rate or exemption reaches every master following the tax, in one transaction."""
    with engine.begin() as conn:
        rate = _find_or_404(conn, tenant_id, rate_id)
        before = dict(rate)
        if "name" in dto:
            name = dto["name"].strip()
            _assert_name_free(conn, tenant_id, name, rate_id)
            rate["name"] = name
        if "isExempt" in dto:
            rate["isExempt"] = dto["isExempt"]
        if "ratePercent" in dto:
            rate["ratePercent"] = Decimal(_fixed(dto["ratePercent"]))
        if rate["isExempt"]:
            rate["ratePercent"] = Decimal("0.00")
        if "isActive" in dto:
            rate["isActive"] = dto["isActive"]
        if "description" in dto:
            rate["description"] = (dto["description"] or "").strip() or None

        if rate != before:
            repo.update(conn, {**rate, "id": rate_id, "tenant": tenant_id})

        repo.update_following(conn, {
            "tenant": tenant_id,
            "id": rate_id,
            "percent": "0.00" if rate["isExempt"] else _fixed(rate["ratePercent"]),
            "treatment": "exempt" if rate["isExempt"] else "taxable",
        })

        usage = _usage_by_rate(conn, tenant_id)
    return _response(rate, usage.get(str(rate["id"]), 0))


def delete_rate(engine: Engine, tenant_id: str, rate_id: str) -> None:
    """Deletes a tax nothing follows; one in use must be deactivated instead."""
    with engine.begin() as conn:
        rate = _find_or_404(conn, tenant_id, rate_id)
        used = _usage_by_rate(conn, tenant_id).get(str(rate["id"]), 0)
        if used:
            plural, them = ("", "it") if used == 1 else ("s", "them")
            raise bad_request(
                f'"{rate["name"]}" is used by {used} item{plural}. Move {them}'
                " to another tax, or deactivate it instead."
            )
        repo.delete(conn, tenant_id, rate_id)
