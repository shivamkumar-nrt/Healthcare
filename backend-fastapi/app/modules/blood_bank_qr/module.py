"""Blood Bank Qr module wiring. The app loader serves `router` from here."""

from app.modules.blood_bank_qr.controller.blood_bank_qr_controller import router

__all__ = ["router"]
