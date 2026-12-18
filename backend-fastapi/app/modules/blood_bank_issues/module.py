"""Blood bank issues module wiring. The app loader serves `router` from here."""

from app.modules.blood_bank_issues.controller.blood_bank_issues_controller import router

__all__ = ["router"]
