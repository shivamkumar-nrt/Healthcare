"""Realtime streams module wiring. The app loader serves `router` from here."""

from app.modules.realtime_streams.controller.realtime_streams_controller import router

__all__ = ["router"]
