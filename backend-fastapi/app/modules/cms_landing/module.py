"""CMS landing module wiring. The app loader serves `router` from here."""

from app.modules.cms_landing.controller.cms_landing_controller import router

__all__ = ["router"]
