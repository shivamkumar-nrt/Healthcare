"""CMS pages module wiring. The app loader serves `router` from here."""

from app.modules.cms_pages.controller.cms_pages_controller import router

__all__ = ["router"]
