"""Blood bank reports module wiring. The app loader serves `router` from here."""

from app.modules.blood_bank_reports.controller.blood_bank_reports_controller import router

__all__ = ["router"]
