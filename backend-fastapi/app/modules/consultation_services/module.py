"""Consultation services module wiring. The app loader serves `router` from here."""

from app.modules.consultation_services.controller.consultation_services_controller import router

__all__ = ["router"]
