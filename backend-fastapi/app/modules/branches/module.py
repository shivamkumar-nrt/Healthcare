"""Branches module wiring. The app loader serves `router` from here."""

from app.modules.branches.controller.branches_controller import router

__all__ = ["router"]
