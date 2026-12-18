"""Settings module wiring: every settings screen under one prefix, one controller per area.
The app loader serves `router` from here."""

from fastapi import APIRouter

from app.modules.settings.controller import (ai, appearance, calling, general, layout, menu,
                                               notifications, payment, security, telecrm)

router = APIRouter(prefix="/api/v1/settings", tags=["settings"])
for area in (general, security, layout, appearance, menu, payment, ai, notifications,
             calling, telecrm):
    router.include_router(area.router)

__all__ = ["router"]
