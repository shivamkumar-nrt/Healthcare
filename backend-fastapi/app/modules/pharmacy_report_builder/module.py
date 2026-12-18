"""Report builder module wiring. The app loader serves `router` from here."""

from app.modules.pharmacy_report_builder.controller.pharmacy_report_builder_controller import router

__all__ = ["router"]
