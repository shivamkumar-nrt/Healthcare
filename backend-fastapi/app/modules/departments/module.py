"""Departments module wiring. The app loader serves `router` from here."""

from app.modules.departments.controller.departments_controller import router

__all__ = ["router"]
