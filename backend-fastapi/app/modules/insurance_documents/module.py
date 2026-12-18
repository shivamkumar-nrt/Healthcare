"""Insurance documents module wiring. The app loader serves `router` from here."""

from app.modules.insurance_documents.controller.insurance_documents_controller import router

__all__ = ["router"]
