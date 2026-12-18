"""Audit module wiring. The app loader serves `router` from here."""

from app.modules.audit.controller.audit_controller import router

__all__ = ["router"]
