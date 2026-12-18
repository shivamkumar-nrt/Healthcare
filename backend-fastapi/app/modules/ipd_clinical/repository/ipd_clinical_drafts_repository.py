"""AI draft SQL: finding and accepting the dictation a saved row came from."""

from app.modules.ipd_beds.service import ipd_beds_common_service as common


def lock_draft(conn, draft_id, tenant_id: str, admission_id: str) -> dict | None:
    return common.one(
        conn, 'SELECT * FROM ipd_ai_drafts WHERE id = :id AND "tenantId" = :tenant'
        ' AND "admissionId" = :admission AND "deletedAt" IS NULL FOR UPDATE',
        id=draft_id, tenant=tenant_id, admission=admission_id)


def accept_draft(conn, draft: dict, user_id: str, at) -> None:
    common.update(conn, "ipd_ai_drafts", draft, {
        "status": "Accepted", "resolvedByUserId": user_id, "resolvedAt": at})
