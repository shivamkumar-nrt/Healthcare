"""Port of ipd-ai-draft-link.ts."""

from app.common.guards.auth import User
from app.common.filters.errors import bad_request
from app.modules.ipd_beds.service import ipd_beds_common_service as common
from app.modules.ipd_clinical.repository import ipd_clinical_drafts_repository as repo


def claim_ai_draft(conn, user: User, draft_id, admission_id: str, use_cases: tuple) -> str | None:
    """Marks the dictation a saved row came from as Accepted, inside the caller's transaction."""
    if not draft_id:
        return None
    draft = repo.lock_draft(conn, draft_id, user.tenant_id, admission_id)
    if not draft:
        raise bad_request("That AI draft does not belong to this admission")
    if draft["useCase"] not in use_cases:
        raise bad_request("That AI draft was made for something else")
    if draft["status"] == "Discarded":
        raise common.conflict("That AI draft was discarded")
    if draft["status"] == "Draft":
        repo.accept_draft(conn, draft, user.id, common.now())
    return draft["id"]
