"""Procedure packages module wiring. The app loader serves `router` from here."""

from app.modules.procedure_packages.controller.procedure_packages_controller import router

__all__ = ["router"]
