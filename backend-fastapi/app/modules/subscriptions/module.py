"""Subscriptions module wiring. The app loader serves `router` from here."""

from app.modules.subscriptions.controller.subscriptions_controller import router

__all__ = ["router"]
