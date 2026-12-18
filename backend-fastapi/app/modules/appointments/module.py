"""Appointments module wiring. The app loader serves `router` from here."""

from fastapi import APIRouter

from app.modules.appointments.controller import appointments_controller as controller
from app.modules.appointments.controller import appointments_prescription_templates_controller as controller_prescription_templates

router = APIRouter(prefix="/api/v1", tags=["tenant-appointments"])
router.include_router(controller_prescription_templates.router)
router.include_router(controller.router)

__all__ = ["router"]
