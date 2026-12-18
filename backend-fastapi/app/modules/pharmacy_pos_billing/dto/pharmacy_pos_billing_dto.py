"""Request validation schemas for POS checkout and due collection (shared POS shapes)."""

from app.core import pharmacy_pos_dto as shapes

CHECKOUT = shapes.CHECKOUT
COLLECT = shapes.COLLECT
SALE_NESTED = shapes.SALE_NESTED
SALE_NUMBERS = shapes.SALE_NUMBERS
COLLECT_NESTED = {"payments": {"number": "amount"}}
