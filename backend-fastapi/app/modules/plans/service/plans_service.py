"""Subscription plans. Port of plans.service.ts and plans.repository.ts."""

import json
from datetime import UTC, datetime

from fastapi import Request
from sqlalchemy.engine import Connection, Engine

from app.core.activity import mask
from app.core.cross_tenant_audit import write_log
from app.common.guards.auth import User, is_uuid
from app.common.filters.errors import ApiError, bad_request, not_found
from app.core.feature_categories import category_meta
from app.common.interceptors.response import iso_utc
from app.modules.plans.repository import plans_repository as repo
from app.modules.plans.entity.plans_entity import DECIMALS as _DECIMALS, LIMITS as _LIMITS
from app.modules.tenants.service.tenants_service import capture_entitlements


def _features(conn: Connection, plan_id) -> list[dict]:
    return repo.features_of(conn, plan_id)


def _load(conn: Connection, plan_id) -> dict | None:
    if not is_uuid(str(plan_id)):
        raise ApiError(500, "Internal server error")  # Postgres refuses the id in NestJS too
    row = repo.find_row(conn, plan_id)
    return {**row, "features": _features(conn, plan_id)} if row else None


def _feature_response(feature: dict) -> dict:
    category = category_meta(feature["category"])
    return {"id": str(feature["id"]), "slug": feature["slug"], "title": feature["title"],
            "description": feature["description"], "category": feature["category"],
            "categoryLabel": category["label"], "categoryDescription": category["description"],
            "categoryOrder": category["order"], "isActive": feature["isActive"]}


def response(plan: dict, stats: dict | None = None, tenant_name: str | None = None) -> dict:
    stats = stats or {}
    return {
        "id": str(plan["id"]),
        **{k: plan[k] for k in ("name", "description", "type", "isActive")},
        "tenantId": str(plan["tenantId"]) if plan["tenantId"] else None,
        "tenantName": tenant_name,
        "billingCycle": plan["billingCycle"],
        "basePrice": f"{plan['basePrice']:.2f}",
        **{k: plan[k] for k in ("usersLimit", "branchesLimit", "storageLimitGb")},
        "aiCreditsIncluded": f"{plan['aiCreditsIncluded']:.2f}",
        "color": plan["color"],
        "features": [_feature_response(f) for f in plan["features"]],
        "popularFeatures": plan["popularFeatures"] or [],
        "durationOptions": [
            {k: o[k] for k in ("durationMonths", "pricePerMonth") if k in o}
            for o in plan["durationOptions"] or []
        ],
        "totalSubscriptions": stats.get("totalSubscriptions", plan["totalSubscriptions"]),
        "totalRevenue": stats.get("totalRevenue", f"{plan['totalRevenue']:.2f}"),
        "createdAt": iso_utc(plan["createdAt"]),
        "updatedAt": iso_utc(plan["updatedAt"]),
        "deletedAt": iso_utc(plan["deletedAt"]),
    }


def _journal(value: dict) -> dict:
    """maskSensitiveFields over a plan: its Dates are journalled as {}."""
    def entity(row: dict) -> dict:
        out = {}
        for key, item in row.items():
            if key in ("createdAt", "updatedAt") or isinstance(item, datetime):
                out[key] = {}
            elif key in _DECIMALS:
                out[key] = item if isinstance(item, str) else f"{item:.2f}"
            elif key == "features":
                out[key] = [entity(f) for f in item]
            elif key in ("id", "tenantId") and item is not None:
                out[key] = str(item)
            else:
                out[key] = item
        return out

    return mask(entity(value))


def _stats(conn: Connection, ids: list) -> dict:
    return repo.stats(conn, ids)


def _tenant_names(conn: Connection, ids) -> dict:
    """The platform's own tenant is not a clinic, so it names nobody."""
    wanted = list({str(i) for i in ids if i})
    if not wanted:
        return {}
    return repo.tenant_names(conn, wanted)


def _tenant_name(conn: Connection, plan: dict) -> str | None:
    return _tenant_names(conn, [plan["tenantId"]]).get(str(plan["tenantId"]))


def list_plans(engine: Engine, query: dict):
    with engine.connect() as conn:
        rows, meta, links = repo.paginate_ids(conn, query)
        ids = [str(r["id"]) for r in rows]
        stats, plans = _stats(conn, ids), [_load(conn, i) for i in ids]
        names = _tenant_names(conn, [p["tenantId"] for p in plans])
    data = [response(p, stats.get(str(p["id"])), names.get(str(p["tenantId"]))) for p in plans]
    return data, meta, links


def public_plans(engine: Engine) -> list[dict]:
    with engine.connect() as conn:
        rows = repo.public_plan_rows(conn)
        kept: dict = {}
        for plan_id, feature_id in rows:
            kept.setdefault(str(plan_id), set())
            if feature_id:
                kept[str(plan_id)].add(str(feature_id))
        plans = []
        for plan_id, features in kept.items():
            plan = _load(conn, plan_id)
            plan["features"] = [f for f in plan["features"] if str(f["id"]) in features]
            plans.append(response(plan))
    return plans


def _find(conn: Connection, plan_id) -> dict:
    plan = _load(conn, plan_id)
    if not plan:
        raise not_found("Plan not found")
    return plan


def get_plan(engine: Engine, plan_id: str) -> dict:
    with engine.connect() as conn:
        plan = _find(conn, plan_id)
        stats = _stats(conn, [str(plan["id"])]).get(str(plan["id"]))
        return response(plan, stats, _tenant_name(conn, plan))


def _assert_unique_durations(options) -> None:
    seen = set()
    for option in options or []:
        months = option["durationMonths"]
        if months in seen:
            raise bad_request(
                f"Duration {months} month{'' if months == 1 else 's'} is added more than once."
                " Each duration can appear only once per plan.")
        seen.add(months)


def _assert_unique_name(conn: Connection, name: str, exclude=None) -> None:
    found = repo.name_owner(conn, name)
    if found and str(found) != exclude:
        raise bad_request("Plan name already exists.")


def _feature_ids(conn: Connection, ids) -> list[str]:
    wanted = list(dict.fromkeys(ids or []))
    if not wanted:
        return []
    found = repo.existing_features(conn, wanted)
    if len(found) != len(wanted):
        raise bad_request("One or more selected features do not exist.")
    return wanted


def _assigned_tenant(conn: Connection, tenant_id) -> str:
    if not tenant_id:
        raise bad_request("Select the tenant this custom plan is for.")
    found = repo.assignable_tenant(conn, tenant_id)
    if not found:
        raise bad_request("The selected tenant was not found.")
    return str(found)


def _text_array(values) -> list[str]:
    return list(dict.fromkeys(v.strip() for v in values or [] if v.strip()))


def _json_number(value):
    """As JSON.stringify writes it: 99.0 is 99."""
    return int(value) if isinstance(value, float) and value.is_integer() else value


def _options(values) -> str:
    return json.dumps([{k: _json_number(v) for k, v in o.items()} for o in values or []])


def _set_features(conn: Connection, plan_id: str, ids: list[str]) -> None:
    repo.set_features(conn, plan_id, ids)


def _given(dto: dict, key: str, default):
    value = dto.get(key)
    return default if value is None else value


def create_plan(request: Request, user: User, dto: dict) -> dict:
    _assert_unique_durations(dto.get("durationOptions"))
    with request.app.state.engine.begin() as conn:
        _assert_unique_name(conn, dto["name"])
        features = _feature_ids(conn, dto.get("featureIds"))
        kind = (dto.get("type") or "").strip() or "standard"
        tenant_id = None if kind.lower() == "standard" \
            else _assigned_tenant(conn, dto.get("assignedTenantId"))
        values = {
            "name": dto["name"].strip(),
            "description": (dto.get("description") or "").strip() or None,
            "type": kind, "isActive": _given(dto, "isActive", True), "tenantId": tenant_id,
            "billingCycle": (dto.get("billingCycle") or "").strip() or "monthly",
            "basePrice": _given(dto, "basePrice", 0),
            "usersLimit": _given(dto, "usersLimit", 0),
            "branchesLimit": _given(dto, "branchesLimit", 1),
            "storageLimitGb": _given(dto, "storageLimitGb", -1),
            "aiCreditsIncluded": _given(dto, "aiCreditsIncluded", 0),
            "color": _given(dto, "color", "#915287"),
            "popularFeatures": _text_array(dto.get("popularFeatures")),
            "durationOptions": _options(dto.get("durationOptions")),
            "totalSubscriptions": _given(dto, "totalSubscriptions", 0),
            "totalRevenue": _given(dto, "totalRevenue", 0),
        }
        plan_id = repo.insert(conn, values)
        _set_features(conn, plan_id, features)
        plan = _load(conn, plan_id)
        write_log(conn, request, user, user.tenant_id, "CREATE", "plan", plan_id, None,
                  _journal(plan))
        return response(plan, None, _tenant_name(conn, plan))


def _store_snapshot(conn: Connection, subscription_id, snapshot: dict) -> None:
    repo.store_snapshot(conn, subscription_id, snapshot)


def _read_snapshot(value) -> dict | None:
    if not isinstance(value, dict) or not isinstance(value.get("featureSlugs"), list):
        return None
    number = lambda v: _json_number(float(v)) if isinstance(v, (int, float, str)) else 0
    return {"version": 1, "planId": str(value.get("planId") or ""),
            "planName": str(value.get("planName") or ""),
            "capturedAt": str(value.get("capturedAt") or ""),
            "featureSlugs": [s for s in value["featureSlugs"] if isinstance(s, str) and s],
            **{k: number(value.get(k) or 0) for k in _LIMITS}}


def _higher(current, new):
    return -1 if -1 in (current, new) else max(current, new)


def _protect_subscribers(conn: Connection, prior: dict, new: dict, apply: bool) -> int:
    """Freeze pre-snapshot subscribers to the old terms; hand over additions only if asked."""
    repo.freeze_unsnapshotted(conn, prior)
    if not apply:
        return 0
    running = repo.running_subscriptions(conn, new["planId"], datetime.now())
    updated = 0
    for subscription_id, stored in running:
        held = _read_snapshot(stored) or prior
        merged = {
            "version": 1, "planId": new["planId"], "planName": new["planName"],
            "capturedAt": iso_utc(datetime.now(UTC)),
            "featureSlugs": sorted({*held["featureSlugs"], *new["featureSlugs"]}),
            **{k: _higher(held[k], new[k]) for k in _LIMITS[:3]},
            "aiCreditsIncluded": max(held["aiCreditsIncluded"], new["aiCreditsIncluded"]),
        }
        gained = set(new["featureSlugs"]) - set(held["featureSlugs"])
        if not gained and all(merged[k] == held[k] for k in _LIMITS):
            continue
        _store_snapshot(conn, subscription_id, merged)
        updated += 1
    return updated


def _remove_from_subscribers(conn: Connection, plan: dict, prior: dict) -> int:
    offered = {f["slug"] for f in plan["features"]}
    rows = repo.live_subscriptions(conn, plan["id"])
    updated = 0
    for subscription_id, stored in rows:
        held = _read_snapshot(stored) or prior
        if all(s in offered for s in held["featureSlugs"]):
            continue
        _store_snapshot(conn, subscription_id, {
            **held, "capturedAt": iso_utc(datetime.now(UTC)),
            "featureSlugs": [s for s in held["featureSlugs"] if s in offered]})
        updated += 1
    return updated


def _changes(conn: Connection, plan: dict, dto: dict) -> tuple[dict, list | None]:
    """(column changes, feature ids or None). Explicit nulls fail as they do in NestJS."""
    changes, features = {}, None

    def required(key):
        if dto[key] is None:
            raise ApiError(500, "Internal server error")
        return dto[key]

    if "name" in dto:
        changes["name"] = required("name").strip()
    if "description" in dto:
        changes["description"] = (dto["description"] or "").strip() or None
    if "type" in dto:
        changes["type"] = required("type").strip()
    if "type" in dto or "assignedTenantId" in dto:
        if changes.get("type", plan["type"]).strip().lower() == "standard":
            changes["tenantId"] = None
        elif "assignedTenantId" in dto or not plan["tenantId"]:
            changes["tenantId"] = _assigned_tenant(conn, dto.get("assignedTenantId"))
    if "isActive" in dto:
        changes["isActive"] = required("isActive")
    if "billingCycle" in dto:
        changes["billingCycle"] = required("billingCycle").strip()
    for key in ("basePrice", "usersLimit", "branchesLimit"):
        if key in dto:
            changes[key] = required(key)
    if "storageLimitGb" in dto:
        changes["storageLimitGb"] = -1 if dto["storageLimitGb"] is None else dto["storageLimitGb"]
    for key in ("aiCreditsIncluded", "color"):
        if key in dto:
            changes[key] = required(key)
    if "featureIds" in dto:
        features = _feature_ids(conn, dto["featureIds"])
    if "popularFeatures" in dto:
        changes["popularFeatures"] = _text_array(dto["popularFeatures"])
    if "durationOptions" in dto:
        changes["durationOptions"] = _options(required("durationOptions"))
    for key in ("totalSubscriptions", "totalRevenue"):
        if key in dto:
            changes[key] = required(key)
    return changes, features


def update_plan(request: Request, user: User, plan_id: str, dto: dict) -> dict:
    with request.app.state.engine.begin() as conn:
        existing = _find(conn, plan_id)
        key = str(existing["id"])
        _assert_unique_durations(dto.get("durationOptions"))
        previous = response(existing) | {"createdAt": {}, "updatedAt": {}}
        prior = capture_entitlements(conn, key)
        name = dto.get("name")
        if name and name.strip().lower() != existing["name"].strip().lower():
            _assert_unique_name(conn, name, key)
        changes, features = _changes(conn, existing, dto)
        if changes:
            repo.update(conn, changes, key)
        if features is not None:
            _set_features(conn, key, features)
        updated = _load(conn, key)
        extra = {
            "existingSubscribersUpdated": _protect_subscribers(
                conn, prior, capture_entitlements(conn, key),
                dto.get("applyToExistingSubscribers") is True),
            "featuresRemovedFromSubscribers": 0,
        }
        if dto.get("removeFromExistingSubscribers") is True:
            extra["featuresRemovedFromSubscribers"] = _remove_from_subscribers(conn, updated, prior)
        write_log(conn, request, user, user.tenant_id, "UPDATE", "plan", key, previous,
                  {**_journal(updated), **extra})
        return response(updated, None, _tenant_name(conn, updated)) | extra


def delete_plan(request: Request, user: User, plan_id: str) -> dict:
    with request.app.state.engine.begin() as conn:
        plan = _find(conn, plan_id)
        before = response(plan)
        repo.soft_delete(conn, plan["id"])
        write_log(conn, request, user, user.tenant_id, "DELETE", "plan", before["id"],
                  mask(before | {"createdAt": {}, "updatedAt": {}}), None)
    return before
