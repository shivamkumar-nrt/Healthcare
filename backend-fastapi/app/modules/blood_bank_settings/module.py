"""Blood bank settings module wiring. The app loader serves `router` from here."""

from app.modules.blood_bank_settings.controller.blood_bank_settings_controller import router

__all__ = ["router"]
