"""Email templates module wiring. The app loader serves `router` from here."""

from app.modules.email_templates.controller.email_templates_controller import router

__all__ = ["router"]
