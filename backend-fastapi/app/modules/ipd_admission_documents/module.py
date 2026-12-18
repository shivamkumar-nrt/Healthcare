"""IPD admission documents module wiring. The app loader serves `router` from here."""

from app.modules.ipd_admission_documents.controller.ipd_admission_documents_controller import router

__all__ = ["router"]
