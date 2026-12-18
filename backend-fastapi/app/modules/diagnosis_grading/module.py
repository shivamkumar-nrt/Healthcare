"""Diagnosis grading module wiring. The app loader serves `router` from here."""

from app.modules.diagnosis_grading.controller.diagnosis_grading_controller import router

__all__ = ["router"]
