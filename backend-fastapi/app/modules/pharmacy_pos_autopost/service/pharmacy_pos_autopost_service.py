"""getStatus and run of TenantPharmacyAutoPostingService."""

import logging
from datetime import UTC, datetime

from sqlalchemy.engine import Engine

from app.core import pharmacy_auto_post as post
from app.common.guards.auth import User
from app.core.branches import resolve_scope
from app.common.filters.errors import ApiError, forbidden
from app.modules.pharmacy_accounting.service.pharmacy_accounting_rules_service import financial_year_of, financial_year_range
from app.modules.pharmacy_pos_autopost.repository import pharmacy_pos_autopost_repository as repo
from app.modules.pharmacy_pos_autopost.entity.pharmacy_pos_autopost_entity import FAILURE_REPORT_LIMIT, RUN_DOCUMENT_LIMIT, SOURCES

logger = logging.getLogger("klinivate")


def _sync(conn, tenant: str, source: str, row_id, actor: str) -> dict:
    hooks = {"POS Sale": post.sale, "Credit Note": post.credit_note,
             "Supplier Bill": post.supplier_bill, "Supplier Payment": post.supplier_payment,
             "Purchase Return": post.sync_purchase_return, "Stock Write-off": post.sync_write_off,
             "COD Remittance": post.cod_remittance, "Cash Closure": post.cash_closure}
    return hooks[source](conn, tenant, row_id, actor)


def _assert_tenant_wide(conn, user: User) -> None:
    scope = resolve_scope(conn, user)
    if scope.tenant_wide:
        return
    active = repo.active_branch_ids(conn, user.tenant_id)
    if not active or any(b not in scope.branch_ids for b in active):
        raise forbidden("Auto-posting covers every branch, so it needs clinic-wide access.")


def _period(query: dict) -> tuple[str, str]:
    to = query.get("to")
    if to is None:
        to = datetime.now(UTC).date().isoformat()
    start = query.get("from")
    if start is None:
        start = financial_year_range(financial_year_of(to))[0]
    return (start, to) if start <= to else (to, start)


def status(engine: Engine, user: User, query: dict) -> dict:
    with engine.connect() as conn:
        _assert_tenant_wide(conn, user)
        start, to = _period(query)
        ready = repo.has_ledger_accounts(conn, user.tenant_id)
        sources = []
        for source, label in SOURCES:
            row = repo.source_counts(conn, user.tenant_id, source, start, to)
            documents, posted = int(row["documents"]), int(row["posted"])
            sources.append({"sourceType": source, "label": label, "documents": documents,
                            "posted": posted, "missing": max(documents - posted, 0)})
    return {"from": start, "to": to, "chartReady": ready, "sources": sources,
            "totalDocuments": sum(s["documents"] for s in sources),
            "totalMissing": sum(s["missing"] for s in sources)}


def run(engine: Engine, user: User, body: dict) -> dict:
    with engine.connect() as conn:
        _assert_tenant_wide(conn, user)
    start, to = _period(body)
    dry = body.get("dryRun") is True
    tenant = user.tenant_id
    if not dry:
        # An explicit run is somebody opting into the books.
        with engine.begin() as conn:
            post.ensure_system_ledgers(conn, tenant)
    by_type, failures = [], []
    budget, more = RUN_DOCUMENT_LIMIT, False
    for source, label in SOURCES:
        if source == "POS Payment":  # posted by their sale's sync
            continue
        summary = {"sourceType": source, "label": label, "documents": 0, "vouchers": 0, "failed": 0}
        by_type.append(summary)
        if budget <= 0:
            more = True
            continue
        with engine.connect() as conn:
            rows = repo.candidate_ids(conn, tenant, source, start, to, budget + 1)
        if len(rows) > budget:
            more = True
        ids = [str(i) for i in rows[:budget]]
        budget -= len(ids)
        for row_id in ids:
            summary["documents"] += 1
            try:
                # A dry run is the same work rolled back, voucher numbers included.
                with engine.connect() as conn, conn.begin() as tx:
                    post.ensure_system_ledgers(conn, tenant)
                    summary["vouchers"] += _sync(conn, tenant, source, row_id, user.id)["vouchers"]
                    if dry:
                        tx.rollback()
            except Exception as error:
                summary["failed"] += 1
                if len(failures) < FAILURE_REPORT_LIMIT:
                    failures.append({
                        "sourceType": source, "sourceId": row_id,
                        "reason": error.message if isinstance(error, ApiError)
                        else "Posting failed; see the server log."})
                logger.warning("Auto-posting backfill failed for %s %s: %s.", source, row_id,
                               type(error).__name__)
    return {"dryRun": dry, "from": start, "to": to,
            "documentsChecked": sum(r["documents"] for r in by_type),
            "vouchersPosted": sum(r["vouchers"] for r in by_type),
            "failedCount": sum(r["failed"] for r in by_type),
            "byType": by_type, "failures": failures, "moreRemaining": more}
