"""Intl.NumberFormat('en-IN') with two decimals: 1,23,456.70."""

from decimal import ROUND_HALF_UP, Decimal


def indian(amount: float) -> str:
    """The absolute value, grouped the Indian way (last three digits, then pairs)."""
    shown = Decimal(repr(abs(float(amount)))).quantize(Decimal("0.01"), ROUND_HALF_UP)
    whole, _, cents = f"{shown}".partition(".")
    head, tail = whole[:-3], whole[-3:]
    groups = []
    while len(head) > 2:
        groups.insert(0, head[-2:])
        head = head[:-2]
    if head:
        groups.insert(0, head)
    return ",".join([*groups, tail]) + "." + cents
