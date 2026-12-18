"""Request validation schema for tax rates."""

from app.common.pipes.validation import Boolean, Number, String

FIELDS = {
    "name": String(80, required=True, not_empty=True),
    "ratePercent": Number(0, 100, decimals=2, required=True),
    "isExempt": Boolean(),
    "isActive": Boolean(),
    "description": String(255),
}
