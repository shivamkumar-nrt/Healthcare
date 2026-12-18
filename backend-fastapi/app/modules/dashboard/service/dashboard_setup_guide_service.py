"""The clinic's setup progress. Port of tenant-setup-guide-snapshot.service.ts and the
counts it reads."""

from sqlalchemy.engine import Engine

from app.modules.dashboard.repository import dashboard_repository as repo
from app.modules.dashboard.entity.dashboard_entity import STEPS


def snapshot(engine: Engine, tenant_id: str) -> dict:
    """Hides the guide for good the first time everything required is done."""
    params = {"tenant": tenant_id}
    with engine.begin() as conn:
        counts = repo.setup_counts(conn, params)
        gateway = repo.payment_gateway(conn, params)
        counts["gateway"] = int(bool(gateway and any(
            gateway[f"{name}Enabled"] and gateway[f"{name}PublishableKey"]
            and gateway[f"{name}SecretKey"] for name in ("razorpay", "stripe"))))
        hidden = repo.setup_guide_hidden(conn, params)
        steps = [{
            "id": step, "title": title, "description": description,
            "isCompleted": counts[key] >= 1, "isOptional": optional, "count": counts[key],
            "targetCount": 1, "ctaPath": path,
        } for step, title, description, key, optional, path in STEPS]
        required = [s for s in steps if not s["isOptional"]]
        done = sum(s["isCompleted"] for s in required)
        complete = done == len(required)
        if complete and not hidden:
            repo.hide_setup_guide(conn, params)
            hidden = True
    return {"isHidden": hidden, "isComplete": complete, "completedRequiredSteps": done,
            "totalRequiredSteps": len(required), "steps": steps}
