"""IPD packages module wiring. The app loader serves `router` from here."""

from app.modules.ipd_packages.controller.ipd_packages_controller import router

__all__ = ["router"]
