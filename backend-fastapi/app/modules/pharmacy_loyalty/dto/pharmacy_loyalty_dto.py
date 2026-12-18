"""Request validation schema for pharmacy loyalty."""

from app.core.pharmacy_http import whole

REDEEM = {"points": whole("points", 1, optional=False)}
