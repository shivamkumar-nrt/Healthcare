"""Patient portal notifications module wiring. The app loader serves `router` from here."""

from app.modules.patient_portal_notifications.controller.patient_portal_notifications_controller import router

__all__ = ["router"]
