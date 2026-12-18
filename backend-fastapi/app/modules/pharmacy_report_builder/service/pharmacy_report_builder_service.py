"""TenantPharmacyReportBuilderService and PharmacyReportSchedulerService (run now)."""

import base64
import json
import re
from datetime import datetime, timezone

from fastapi import Request
from sqlalchemy.exc import DBAPIError

from app.core import pharmacy_outbound
from app.common.guards.auth import User
from app.core.branches import assert_branch_allowed, resolve_scope
from app.common.filters.errors import ApiError, bad_request, forbidden, not_found
from app.common.pipes.pagination import parse_query
from app.core.pharmacy_common import entity, has_permission, journal
from app.core.pharmacy_values import plain
from app.common.interceptors.response import paginated
from app.modules.pharmacy_report_builder.entity import pharmacy_report_builder_registry_entity as registry
from app.modules.pharmacy_report_builder.repository import pharmacy_report_builder_repository as repo
from app.modules.pharmacy_report_builder.service import pharmacy_report_builder_compiler_service as compiler
from app.modules.pharmacy_report_builder.service import pharmacy_report_builder_scheduling_service as scheduling

def _engine(request: Request):
    return request.app.state.engine


# ---------------------------------------------------------------- permissions and scope

def permissions(conn, user: User) -> set:
    """Every permission the builder may ask about, resolved once per request."""
    return {key for key in registry.permission_keys() if has_permission(conn, user, key)}


def _assert_builder_access(held: set) -> None:
    if registry.BUILDER not in held and registry.ACCOUNTING not in held:
        raise forbidden("Your role may not use the report builder.")


def _can_use(dataset: dict, held: set) -> bool:
    return any(key in held for key in dataset["requiredPermissionsAny"])


def resolve_branch_ids(conn, user: User, active: str, dataset: dict, requested, held: set):
    """The branches a run may read; None means clinic-wide."""
    scope = resolve_scope(conn, user)
    if not dataset["branchPredicate"]:
        if requested:
            raise bad_request(f'"{dataset["label"]}" is clinic-wide and cannot be filtered by'
                              " branch.")
        if not scope.tenant_wide and registry.ACCOUNTING not in held:
            raise forbidden(f'"{dataset["label"]}" covers the whole clinic and needs'
                            " clinic-wide or accounting access.")
        return None
    if requested:
        assert_branch_allowed(conn, user, requested)
        return [requested]
    if active and active in scope.branch_ids:
        return [active]
    if scope.tenant_wide:
        return None
    if scope.branch_ids:
        return [scope.branch_ids[0]]
    raise forbidden("You are not assigned to any branch. Ask an admin to add you to one.")


def prepare(conn, user: User, active: str, spec_input, mode: str, held: set | None = None):
    """All checks, no execution. Used by run, save and schedule alike."""
    held = permissions(conn, user) if held is None else held
    _assert_builder_access(held)
    spec = compiler.normalize(spec_input, mode)
    dataset = registry.find_dataset(spec["dataset"])
    if not _can_use(dataset, held):
        raise forbidden(f'Your role may not report on "{dataset["label"]}".')
    allow_cost = registry.COSTS in held
    compiler.assert_cost_access(dataset, spec, allow_cost)
    branch_ids = resolve_branch_ids(conn, user, active, dataset, spec.get("branchId"), held)
    compiled = compiler.compile_report(spec, user.tenant_id, branch_ids, allow_cost, mode)
    return compiled, branch_ids


def _execute(request: Request, compiled: dict) -> list:
    """Read-only, under a fixed statement timeout, on one pinned connection."""
    try:
        with _engine(request).connect() as conn:
            with conn.begin():
                return repo.run_report(conn, compiled)
    except DBAPIError as error:
        if getattr(error.orig, "pgcode", None) == "57014":
            raise bad_request("The report took too long to build. Narrow the date range or add"
                              " filters.") from None
        raise ApiError(500, "The report could not be built.") from None


def _active_branch(request: Request) -> str:
    return (request.headers.get("x-active-branch-id") or "").strip()


def run_spec(request: Request, user: User, spec_input, mode: str, held: set | None = None,
             active: str | None = None) -> dict:
    active = _active_branch(request) if active is None else active
    with _engine(request).connect() as conn:
        compiled, branch_ids = prepare(conn, user, active, spec_input, mode, held)
    raw = _execute(request, compiled)
    rows, truncated = compiler.shape_rows(compiled, raw)
    return {"compiled": compiled, "rows": rows, "truncated": truncated, "branchIds": branch_ids}


def _result(execution: dict) -> dict:
    compiled, branch_ids = execution["compiled"], execution["branchIds"]
    return {"dataset": compiled["dataset"]["key"],
            "columns": [{k: c[k] for k in ("key", "label", "type")} for c in compiled["columns"]],
            "rows": execution["rows"], "rowCount": len(execution["rows"]),
            "truncated": execution["truncated"], "limit": compiled["limit"],
            "period": compiled["period"],
            "branchId": branch_ids[0] if branch_ids and len(branch_ids) == 1 else None}


# ---------------------------------------------------------------- catalogue and preview

def _dataset_response(dataset: dict, allow_cost: bool) -> dict:
    fields = []
    for key, field in dataset["fields"].items():
        if field["sensitivity"] == "phi" or (field["sensitivity"] == "cost" and not allow_cost):
            continue
        fields.append({
            "key": key, "label": field["label"], "type": field["type"],
            **({"enumValues": list(field["enumValues"])} if field["enumValues"] else {}),
            "groupable": field["groupable"], "aggregates": list(field["aggregates"]),
            "filterOps": list(field["filterOps"]),
            **({"sensitivity": field["sensitivity"]} if field["sensitivity"] else {})})
    return {"key": dataset["key"], "label": dataset["label"],
            "description": dataset["description"],
            "branchScoped": dataset["branchPredicate"] is not None,
            "dateFieldLabel": dataset["dateField"]["label"] if dataset["dateField"] else None,
            "fields": fields}


def catalogue(request: Request, user: User) -> dict:
    with _engine(request).connect() as conn:
        held = permissions(conn, user)
        _assert_builder_access(held)
        scope = resolve_scope(conn, user)
    allow_cost = registry.COSTS in held
    clinic_wide = scope.tenant_wide or registry.ACCOUNTING in held
    datasets = [_dataset_response(d, allow_cost) for d in registry.DATASETS.values()
                if _can_use(d, held) and (d["branchPredicate"] is not None or clinic_wide)]
    keys = ("maxRangeDays", "maxColumns", "maxGroupBy", "maxFilters", "maxAggregates",
            "maxSort", "maxScreenRows", "maxExportRows")
    return {"datasets": datasets, "limits": {k: compiler.LIMITS[k] for k in keys}}


def preview(request: Request, user: User, spec) -> dict:
    return _result(run_spec(request, user, spec, "screen"))


# ---------------------------------------------------------------- saved definitions

def _can_edit(definition: dict, user: User, held: set) -> bool:
    if str(definition["ownerUserId"]) == user.id:
        return True
    return definition["visibility"] == "shared" and registry.ACCOUNTING in held


def _definition_response(definition: dict, can_edit: bool) -> dict:
    row = entity(definition)
    return {"id": row["id"], "name": row["name"], "dataset": row["dataset"],
            "visibility": row["visibility"], "spec": definition["spec"],
            "ownerUserId": row["ownerUserId"], "canEdit": can_edit,
            "createdAt": row["createdAt"], "updatedAt": row["updatedAt"]}


def find_visible(conn, user: User, row_id: str) -> dict:
    """Their own report or a shared one; anything else is not disclosed."""
    definition = repo.find_visible_definition(conn, user.tenant_id, row_id)
    if not definition or (definition["visibility"] != "shared"
                          and str(definition["ownerUserId"]) != user.id):
        raise not_found("Report not found")
    return definition


def list_definitions(request: Request, user: User) -> dict:
    with _engine(request).connect() as conn:
        held = permissions(conn, user)
        rows, meta, links = repo.paginate_definitions(
            conn, parse_query(request), user.tenant_id, user.id)
        data = [_definition_response(dict(r), _can_edit(dict(r), user, held)) for r in rows]
    return plain(paginated(data, meta, links, "Saved reports retrieved"))


def get_definition(request: Request, user: User, row_id: str) -> dict:
    with _engine(request).connect() as conn:
        held = permissions(conn, user)
        definition = find_visible(conn, user, row_id)
    return _definition_response(definition, _can_edit(definition, user, held))


def _validate_for_save(request: Request, user: User, spec, held: set) -> dict:
    with _engine(request).connect() as conn:
        prepare(conn, user, _active_branch(request), spec, "screen", held)
    return compiler.normalize(spec, "screen")


def create_definition(request: Request, user: User, body: dict) -> dict:
    with _engine(request).connect() as conn:
        held = permissions(conn, user)
    spec = _validate_for_save(request, user, body.get("spec"), held)
    with _engine(request).begin() as conn:
        row = repo.insert_definition(conn, {
            "tenantId": user.tenant_id, "name": body["name"].strip(), "dataset": spec["dataset"],
            "spec": spec, "visibility": body["visibility"], "ownerUserId": user.id,
            "createdBy": user.id, "updatedBy": None})
        journal(conn, request, user, "CREATE", "pharmacy_report_definition", row["id"], None,
                {"name": row["name"], "dataset": row["dataset"], "visibility": row["visibility"],
                 "spec": row["spec"]})
    return _definition_response(row, True)


def update_definition(request: Request, user: User, row_id: str, body: dict) -> dict:
    with _engine(request).connect() as conn:
        held = permissions(conn, user)
        definition = find_visible(conn, user, row_id)
    if not _can_edit(definition, user, held):
        raise forbidden("Only the owner or an accounting reader may edit this report.")
    if body.get("visibility") and body["visibility"] != definition["visibility"] \
            and str(definition["ownerUserId"]) != user.id:
        raise forbidden("Only the owner may change who can see this report.")
    before = {"name": definition["name"], "visibility": definition["visibility"],
              "spec": definition["spec"]}
    values: dict = {}
    if body.get("spec"):
        spec = _validate_for_save(request, user, body["spec"], held)
        values["spec"], values["dataset"] = spec, spec["dataset"]
    if "name" in body:
        values["name"] = body["name"].strip()  # null fails here, as `null.trim()` does
    if body.get("visibility"):
        values["visibility"] = body["visibility"]
    values["updatedBy"] = user.id
    with _engine(request).begin() as conn:
        changed = {k: v for k, v in values.items() if definition.get(k) != v
                   and str(definition.get(k)) != str(v)}
        row = definition
        if changed:
            row = repo.update_definition(conn, definition["id"], user.tenant_id, changed)
        journal(conn, request, user, "UPDATE", "pharmacy_report_definition", row["id"], before,
                {"name": row["name"], "visibility": row["visibility"], "spec": row["spec"]})
    return _definition_response(row, True)


def delete_definition(request: Request, user: User, row_id: str) -> None:
    with _engine(request).connect() as conn:
        held = permissions(conn, user)
        definition = find_visible(conn, user, row_id)
    if not _can_edit(definition, user, held):
        raise forbidden("Only the owner or an accounting reader may delete this report.")
    with _engine(request).begin() as conn:
        repo.delete_definition(conn, user.tenant_id, definition["id"])
        journal(conn, request, user, "DELETE", "pharmacy_report_definition", definition["id"],
                {"name": definition["name"], "dataset": definition["dataset"]}, None)


def _with_overrides(definition: dict, overrides: dict) -> dict:
    spec = dict(definition["spec"])
    for key in ("dateFrom", "dateTo", "branchId", "limit"):
        if overrides.get(key):
            spec[key] = overrides[key]
    return spec


def run_definition(request: Request, user: User, row_id: str, overrides: dict) -> dict:
    with _engine(request).connect() as conn:
        definition = find_visible(conn, user, row_id)
    return _result(run_spec(request, user, _with_overrides(definition, overrides), "screen"))


def report_file_name(name: str, period: dict) -> str:
    slug = re.sub(r"^-+|-+$", "", re.sub(r"[^a-z0-9]+", "-", name.lower()))[:60] or "report"
    return f"{slug}-{period['from']}-to-{period['to']}.csv"


def export_definition(request: Request, user: User, row_id: str, query: dict) -> dict:
    with _engine(request).connect() as conn:
        definition = find_visible(conn, user, row_id)
    execution = run_spec(request, user, _with_overrides(definition, query), "export")
    compiled = execution["compiled"]
    csv = compiler.to_csv(compiled["columns"], execution["rows"])
    with _engine(request).begin() as conn:
        journal(conn, request, user, "EXPORT", "pharmacy_report_definition", definition["id"],
                None, {"dataset": definition["dataset"], "format": query["format"],
                       "rowCount": len(execution["rows"]), "period": compiled["period"]})
    return {"fileName": report_file_name(definition["name"], compiled["period"]),
            "contentType": "text/csv",
            "base64": base64.b64encode(("﻿" + csv).encode("utf-8")).decode("ascii"),
            "rowCount": len(execution["rows"]), "truncated": execution["truncated"]}


# ---------------------------------------------------------------- schedules

def _schedule_response(schedule: dict, name, can_edit: bool) -> dict:
    row = entity(schedule)
    keys = ("id", "reportDefinitionId")
    return {**{k: row[k] for k in keys}, "reportName": name, "frequency": row["frequency"],
            "hour": row["hour"], "dayOfWeek": row["dayOfWeek"], "dayOfMonth": row["dayOfMonth"],
            "rangePreset": row["rangePreset"], "format": row["format"],
            "recipients": list(schedule["recipients"] or []), "enabled": row["enabled"],
            "nextRunAt": row["nextRunAt"], "lastRunAt": row["lastRunAt"],
            "createdBy": row["createdBy"], "canEdit": can_edit, "createdAt": row["createdAt"],
            "updatedAt": row["updatedAt"]}


def _can_manage(schedule: dict, user: User, held: set) -> bool:
    return str(schedule["createdBy"]) == user.id or registry.ACCOUNTING in held


def manageable_schedule(conn, user: User, row_id: str, held: set | None = None) -> dict:
    """A schedule the caller may manage, with its report's name; others' are not found."""
    held = permissions(conn, user) if held is None else held
    schedule = repo.find_manageable_schedule(conn, user.tenant_id, row_id)
    if not schedule or not _can_manage(schedule, user, held):
        raise not_found("Schedule not found")
    return schedule


_EXTRA = ("reportName", "definitionId", "definitionSpec", "definitionVisibility",
          "definitionOwner")


def _bare(schedule: dict) -> dict:
    return {k: v for k, v in schedule.items() if k not in _EXTRA}


def list_schedules(request: Request, user: User) -> dict:
    with _engine(request).connect() as conn:
        held = permissions(conn, user)
        where = ['s."tenantId" = :tenant', 's."deletedAt" IS NULL']
        params = {"tenant": user.tenant_id}
        if registry.ACCOUNTING not in held:
            where.append('s."createdBy" = :user')
            params["user"] = user.id
        rows, meta, links = repo.paginate_schedules(conn, parse_query(request), where, params)
        data = [_schedule_response(_bare(dict(r)), r["reportName"],
                                   _can_manage(dict(r), user, held)) for r in rows]
    return plain(paginated(data, meta, links, "Report schedules retrieved"))


def get_schedule(request: Request, user: User, row_id: str) -> dict:
    with _engine(request).connect() as conn:
        schedule = manageable_schedule(conn, user, row_id)
    return _schedule_response(_bare(schedule), schedule["reportName"], True)


def _timing(frequency: str, hour: int, day_of_week, day_of_month) -> dict:
    if frequency == "weekly" and day_of_week is None:
        raise bad_request("A weekly schedule needs a day of the week.")
    if frequency == "monthly" and day_of_month is None:
        raise bad_request("A monthly schedule needs a day of the month.")
    return {"frequency": frequency, "hour": hour,
            "dayOfWeek": day_of_week if frequency == "weekly" else None,
            "dayOfMonth": day_of_month if frequency == "monthly" else None}


def _recipients(values: list) -> list:
    return list(dict.fromkeys(email.strip().lower() for email in values))


def _snapshot(schedule: dict) -> dict:
    return {"reportDefinitionId": str(schedule["reportDefinitionId"]),
            "frequency": schedule["frequency"], "hour": schedule["hour"],
            "dayOfWeek": schedule["dayOfWeek"], "dayOfMonth": schedule["dayOfMonth"],
            "rangePreset": schedule["rangePreset"], "format": schedule["format"],
            "recipientCount": len(schedule["recipients"] or []), "enabled": schedule["enabled"]}


def _assert_can_schedule(request: Request, user: User, spec) -> None:
    with _engine(request).connect() as conn:
        prepare(conn, user, _active_branch(request), spec, "export")


def create_schedule(request: Request, user: User, body: dict) -> dict:
    with _engine(request).connect() as conn:
        definition = find_visible(conn, user, body["reportDefinitionId"])
    _assert_can_schedule(request, user, definition["spec"])
    timing = _timing(body["frequency"], body["hour"], body.get("dayOfWeek"),
                     body.get("dayOfMonth"))
    enabled = True if body.get("enabled") is None else body["enabled"]
    now = datetime.now(timezone.utc)
    with _engine(request).begin() as conn:
        row = repo.insert_schedule(conn, {
            "tenantId": user.tenant_id, "reportDefinitionId": definition["id"], **timing,
            "rangePreset": body["rangePreset"], "format": body.get("format") or "csv",
            "recipients": json.dumps(_recipients(body["recipients"])), "enabled": enabled,
            "nextRunAt": scheduling.next_run_at(timing, now) if enabled else None,
            "lastRunAt": None, "createdBy": user.id, "updatedBy": None})
        journal(conn, request, user, "CREATE", "pharmacy_report_schedule", row["id"], None,
                _snapshot(row))
    return _schedule_response(row, definition["name"], True)


def update_schedule(request: Request, user: User, row_id: str, body: dict) -> dict:
    with _engine(request).connect() as conn:
        schedule = manageable_schedule(conn, user, row_id)
    base = _bare(schedule)
    before = _snapshot(base)
    timing_changed = any(k in body for k in ("frequency", "hour", "dayOfWeek", "dayOfMonth"))
    timing = _timing(body.get("frequency") or base["frequency"],
                     body["hour"] if body.get("hour") is not None else base["hour"],
                     body["dayOfWeek"] if "dayOfWeek" in body else base["dayOfWeek"],
                     body["dayOfMonth"] if "dayOfMonth" in body else base["dayOfMonth"])
    enabling = body.get("enabled") is True and not base["enabled"]
    if enabling and schedule["definitionId"]:
        _assert_can_schedule(request, user, schedule["definitionSpec"])

    values = dict(timing)
    if body.get("rangePreset"):
        values["rangePreset"] = body["rangePreset"]
    if body.get("format"):
        values["format"] = body["format"]
    if body.get("recipients"):
        values["recipients"] = _recipients(body["recipients"])
    enabled = body["enabled"] if body.get("enabled") is not None else base["enabled"]
    values["enabled"] = enabled
    if not enabled:
        values["nextRunAt"] = None
    elif timing_changed or enabling or not base["nextRunAt"]:
        values["nextRunAt"] = scheduling.next_run_at(timing, datetime.now(timezone.utc))
    values["updatedBy"] = user.id
    changed = {}
    for key, value in values.items():
        old = base.get(key)
        if isinstance(old, datetime) and isinstance(value, datetime):
            same = old == value
        elif key == "recipients":
            same = list(old or []) == value
        else:
            same = old == value or (old is not None and value is not None
                                    and str(old) == str(value))
        if not same:
            changed[key] = value
    with _engine(request).begin() as conn:
        row = base
        if changed:
            row = repo.update_schedule(conn, base["id"], user.tenant_id, changed)
        journal(conn, request, user, "UPDATE", "pharmacy_report_schedule", row["id"], before,
                _snapshot(row))
    return _schedule_response(row, schedule["reportName"], True)


def delete_schedule(request: Request, user: User, row_id: str) -> None:
    with _engine(request).connect() as conn:
        schedule = manageable_schedule(conn, user, row_id)
    with _engine(request).begin() as conn:
        repo.delete_schedule(conn, user.tenant_id, schedule["id"])
        journal(conn, request, user, "DELETE", "pharmacy_report_schedule", schedule["id"],
                _snapshot(schedule), None)


def list_runs(request: Request, user: User, row_id: str) -> dict:
    with _engine(request).connect() as conn:
        schedule = manageable_schedule(conn, user, row_id)
        rows, meta, links = repo.paginate_runs(
            conn, parse_query(request), user.tenant_id, str(schedule["id"]))
        data = [_run_response(dict(r)) for r in rows]
    return plain(paginated(data, meta, links, "Report runs retrieved"))


def _run_response(run: dict) -> dict:
    row = entity(run)
    return {k: row[k] for k in ("id", "scheduleId", "startedAt", "finishedAt", "status",
                                "rowCount", "recipientCount", "failureReason", "triggeredBy")}


# ---------------------------------------------------------------- run now

def _outcome(status: str, reason: str | None, rows: int = 0, sent: int = 0) -> dict:
    return {"status": status, "rowCount": rows, "recipientCount": sent, "failureReason": reason}


def _owner(conn, schedule: dict) -> User | None:
    """The creator as a request user, or None if they may no longer act."""
    owner = repo.find_owner(conn, str(schedule["createdBy"]), str(schedule["tenantId"]))
    if not owner or not owner["isActive"] or owner["userType"] != "TENANT":
        return None
    return User(str(owner["id"]), "TENANT", str(schedule["tenantId"]), owner["role"])


def _build(request: Request, schedule: dict, definition: dict | None, owner: User | None,
           now: datetime) -> dict:
    if not definition:
        return _outcome("SKIPPED", "report_deleted")
    if owner is None:
        return _outcome("SKIPPED", "owner_inactive")
    if definition["visibility"] != "shared" and str(definition["ownerUserId"]) != owner.id:
        return _outcome("SKIPPED", "report_not_visible_to_owner")
    period = scheduling.resolve_range(schedule["rangePreset"], scheduling.local_date(now))
    try:
        execution = run_spec(request, owner, {**definition["spec"], "dateFrom": period["from"],
                                              "dateTo": period["to"]}, "export", active="")
    except ApiError as error:
        if error.status in (403, 404):
            return _outcome("SKIPPED", "owner_lost_access")
        if error.status == 400:
            return _outcome("FAILED", "report_invalid_or_too_slow")
        raise
    rows = execution["rows"]
    csv = compiler.to_csv(execution["compiled"]["columns"], rows)
    attachment = (report_file_name(definition["name"], period),
                  ("﻿" + csv).encode("utf-8"), "text/csv")
    title = (f"Scheduled report: {definition['name']} ({period['from']} to {period['to']})")
    message = (f'Your scheduled pharmacy report "{definition["name"]}" for {period["from"]} to'
               f' {period["to"]} is attached ({len(rows)} row(s)'
               f'{", truncated at the export limit" if execution["truncated"] else ""}).')
    sent, reasons = 0, []
    for email in schedule["recipients"] or []:
        status, reason = pharmacy_outbound.send_single(
            _engine(request), str(schedule["tenantId"]), "pharmacy_scheduled_report", "email",
            title, message, email=email, entity_type="pharmacy_report_schedule",
            entity_id=str(schedule["id"]), source="pharmacy", summary=title,
            attachments=[attachment])
        if status == "SENT":
            sent += 1
        else:
            code = (reason or "email_skipped") if status == "SKIPPED" else "email_delivery_failed"
            if code not in reasons:
                reasons.append(code)
    total = len(schedule["recipients"] or [])
    reason = ",".join(reasons) if reasons else None
    if total > 0 and sent == total:
        return _outcome("SENT", None, len(rows), sent)
    if sent > 0:
        return _outcome("PARTIAL", reason, len(rows), sent)
    if reasons and all(r != "email_delivery_failed" for r in reasons):
        return _outcome("SKIPPED", reason, len(rows), 0)
    return _outcome("FAILED", reason or "no_recipients", len(rows), 0)


def execute_schedule(request, schedule: dict, trigger: str, now: datetime) -> dict:
    """Build, mail and record one run of a schedule (`request` only supplies the engine)."""
    base = _bare(schedule)
    started = datetime.now(timezone.utc)
    started = started.replace(microsecond=started.microsecond // 1000 * 1000)
    try:
        with _engine(request).connect() as conn:
            definition = repo.find_visible_definition(
                conn, str(base["tenantId"]), str(base["reportDefinitionId"]))
            owner = _owner(conn, base)
        outcome = _build(request, base, definition, owner, now)
    except Exception:
        outcome = _outcome("FAILED", "report_failed")
    with _engine(request).begin() as conn:
        repo.mark_schedule_ran(conn, str(base["id"]), str(base["tenantId"]), started)
        run = repo.insert_run(conn, {
            "tenantId": str(base["tenantId"]), "scheduleId": str(base["id"]),
            "startedAt": started, "finishedAt": datetime.now(timezone.utc),
            "status": outcome["status"], "rowCount": outcome["rowCount"],
            "recipientCount": outcome["recipientCount"],
            "failureReason": (outcome["failureReason"] or None) and outcome["failureReason"][:300],
            "triggeredBy": trigger})
    return run


def run_now(request: Request, user: User, row_id: str) -> dict:
    """Build and email a scheduled report now, recorded as a manual run."""
    with _engine(request).connect() as conn:
        schedule = manageable_schedule(conn, user, row_id)
    return _run_response(execute_schedule(request, schedule, "manual", datetime.now(timezone.utc)))
