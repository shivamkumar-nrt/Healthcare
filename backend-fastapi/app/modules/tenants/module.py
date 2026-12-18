"""Tenants module wiring. The app loader serves `router` from here."""

from app.modules.tenants.controller.tenants_controller import router

__all__ = ["router"]
