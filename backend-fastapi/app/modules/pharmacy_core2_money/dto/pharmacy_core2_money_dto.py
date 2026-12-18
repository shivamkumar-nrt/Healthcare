"""Request validation schema for a patient's advance."""

from app.core.pharmacy_http import money, text_field

TOP_UP = {
    "amount": money("amount", False, 0.01),
    "reference": text_field("reference", 120),
    "note": text_field("note", 500),
}
