"""Procedure workflow module wiring. The app loader serves `router` from here."""

from app.modules.procedure_workflow.controller.procedure_workflow_controller import router

__all__ = ["router"]
