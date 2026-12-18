"""Biomedical masters module wiring. The app loader serves `router` from here."""

from app.modules.biomedical_masters.controller.biomedical_masters_controller import router

__all__ = ["router"]
