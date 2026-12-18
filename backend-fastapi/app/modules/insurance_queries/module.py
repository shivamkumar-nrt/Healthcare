"""Insurance queries module wiring. The app loader serves `router` from here."""

from app.modules.insurance_queries.controller.insurance_queries_controller import router

__all__ = ["router"]
