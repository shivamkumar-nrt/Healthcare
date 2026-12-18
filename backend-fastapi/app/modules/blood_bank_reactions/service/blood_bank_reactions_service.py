"""Port of blood-bank-reactions.service.ts. Records and tracks reaction reports only;
treatment protocols are deliberately not modelled."""

from sqlalchemy.engine import Engine

from app.core.blood_bank import codes, core, db, http
from app.core.blood_bank.constants import REACTION_INVESTIGATION_STATUSES
from app.core.blood_bank.utils import parse_date
from app.common.filters.errors import ApiError, not_found
from app.modules.blood_bank_reactions.repository import blood_bank_reactions_repository as repo
from app.modules.blood_bank_reactions.entity.blood_bank_reactions_entity import CONFIG, ENTITY, REPORTABLE, TABLE
from app.modules.blood_bank_transfusions.service.blood_bank_transfusions_service import assert_not_future, equals



def response(row: dict) -> dict:
    return {
        **{k: row[k] for k in ("id", "reactionNumber", "transfusionId", "patientId", "unitId",
                               "category", "reportedByUserId", "notes", "investigationStatus",
                               "resolution")},
        "occurredAt": db.iso(row["occurredAt"]),
    }


def list_reactions(request, tenant_id: str, query: dict):
    where, params = equals(query, ("investigationStatus", "transfusionId", "patientId",
                                   "unitId", "category"))
    with request.app.state.engine.connect() as conn:
        return http.list_page(conn, request, CONFIG, TABLE, tenant_id, response,
                              where=where, params=params)


def _require(conn, tenant_id: str, reaction_id: str, *, lock: bool = False) -> dict:
    found = repo.find_reaction(conn, tenant_id, reaction_id, lock=lock)
    if not found:
        raise not_found("Transfusion reaction not found")
    return found


def get(engine: Engine, tenant_id: str, reaction_id: str) -> dict:
    with engine.connect() as conn:
        return response(_require(conn, tenant_id, reaction_id))


def create(engine: Engine, ctx: core.Ctx, dto: dict) -> dict:
    tenant, category = ctx.tenant_id, dto.get("category")
    occurred = parse_date(dto["occurredAt"])
    assert_not_future(occurred, "occurredAt")

    with db.unique_conflict("Reaction number already in use"), engine.begin() as conn:
        transfusion = repo.find_transfusion_locked(conn, tenant, dto["transfusionId"])
        if not transfusion:
            raise not_found("Transfusion not found")
        previous = transfusion["status"]
        if previous not in REPORTABLE:
            raise ApiError(409, f"Transfusion is {previous} and cannot take a reaction report")
        if category:
            core.require_master(conn, tenant, "REACTION_CATEGORY", category)

        number = codes.next_number(conn, tenant, "REACTION", "RXN")
        saved = repo.insert_reaction(conn, {
            "tenantId": tenant, "reactionNumber": number, "transfusionId": transfusion["id"],
            "patientId": transfusion["patientId"], "unitId": transfusion["unitId"],
            "occurredAt": occurred, "category": category, "reportedByUserId": ctx.user_id,
            "notes": dto.get("notes"), "investigationStatus": "REPORTED", "resolution": None,
        })
        if previous != "REACTION":
            repo.update_transfusion(conn, transfusion, {"status": "REACTION"})
            core.audit(conn, ctx, "STATUS_CHANGE", "blood_bank_transfusion", transfusion["id"],
                       {"status": previous}, {"status": "REACTION"})
        core.record_event(
            conn, tenant, unit_id=transfusion["unitId"],
            component_id=transfusion["componentId"], event_type="REACTION_REPORTED",
            ref_type="reaction", ref_id=saved["id"],
            data={"transfusionId": transfusion["id"], "category": category},
            occurred_at=occurred, actor_user_id=ctx.user_id)
        core.audit(conn, ctx, "CREATE", ENTITY, saved["id"], None, {
            "reactionNumber": number, "transfusionId": transfusion["id"], "category": category,
            "investigationStatus": "REPORTED"})
        return response(saved)


def update(engine: Engine, ctx: core.Ctx, reaction_id: str, dto: dict) -> dict:
    if not any(key in dto for key in ("investigationStatus", "resolution", "notes")):
        raise http.bad_request("Nothing to update")

    with engine.begin() as conn:
        reaction = _require(conn, ctx.tenant_id, reaction_id, lock=True)
        source = reaction["investigationStatus"]
        if source == "RESOLVED":
            raise ApiError(409, "A resolved reaction can no longer be changed")
        target = dto.get("investigationStatus") or source
        # Investigation only moves forward; re-sending the current status is a no-op.
        if REACTION_INVESTIGATION_STATUSES.index(target) < \
                REACTION_INVESTIGATION_STATUSES.index(source):
            raise ApiError(409, f"Investigation cannot move from {source} back to {target}")
        resolution = dto.get("resolution")
        if resolution is None:
            resolution = reaction["resolution"]
        if target == "RESOLVED" and not resolution:
            raise http.bad_request("A resolution is required to resolve a reaction")

        changes = {"investigationStatus": target, "resolution": resolution}
        if "notes" in dto:
            changes["notes"] = dto["notes"]
        saved = repo.update_reaction(conn, reaction, changes)
        core.audit(conn, ctx, "UPDATE", ENTITY, reaction_id,
                   {"investigationStatus": source}, {"investigationStatus": target})
        return response(saved)
