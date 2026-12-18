"""Insurance settings module wiring. The app loader serves `router` from here."""

from app.modules.insurance_settings.controller.insurance_settings_controller import router

__all__ = ["router"]
