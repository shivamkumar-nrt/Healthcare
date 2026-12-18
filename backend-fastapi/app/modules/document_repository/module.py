"""Document repository module wiring. The app loader serves `router` from here."""

from app.modules.document_repository.controller.document_repository_controller import router

__all__ = ["router"]
