"""Patient portal documents module wiring. The app loader serves `router` from here."""

from app.modules.patient_portal_documents.controller.patient_portal_documents_controller import router

__all__ = ["router"]
