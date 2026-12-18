"""AI RAG module wiring. The app loader serves `router` from here.

Importing this module (which create_app does for every package) arms the embedding hooks."""

from app.modules.ai_rag.service import ai_rag_hooks_service as hooks
from app.modules.ai_rag.controller.ai_rag_controller import router

hooks.install()

__all__ = ["router"]
