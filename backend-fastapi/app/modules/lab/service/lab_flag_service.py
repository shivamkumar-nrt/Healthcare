"""lab-flag.ts: where a value sits against its reference range."""

import re

_NUM = r"[-+]?\d*\.?\d+"
_BELOW = re.compile(rf"^(?:(<=)|<|up\s*to)\s*({_NUM})", re.IGNORECASE | re.ASCII)
_ABOVE = re.compile(rf"^(>=|>)\s*({_NUM})", re.ASCII)
_RANGE = re.compile(rf"({_NUM})\s*(?:-|to)\s*({_NUM})", re.IGNORECASE | re.ASCII)
_BARE = re.compile(rf"^({_NUM})(?![\d.])", re.ASCII)
_LEADING = re.compile(r"\s*[+-]?(\d+(\.\d*)?|\.\d+)([eE][+-]?\d+)?", re.ASCII)


def parse_float(value: str) -> float | None:
    """JavaScript's parseFloat."""
    match = _LEADING.match(value)
    return float(match[0]) if match else None


def _bounds(ref_range: str):
    """(minimum, maximum, minimum excluded, maximum excluded)."""
    text = re.sub("[‐-―−]", "-", ref_range).replace(",", "")
    text = text.replace("≤", "<=").replace("≥", ">=").strip()
    if match := _BELOW.search(text):
        strict = match[1] is None and text.startswith("<")
        return None, float(match[2]), False, strict
    if match := _ABOVE.search(text):
        return float(match[2]), None, match[1] == ">", False
    if match := _RANGE.search(text):
        a, b = float(match[1]), float(match[2])
        return min(a, b), max(a, b), False, False
    if match := _BARE.search(text):
        return None, float(match[1]), False, False
    return None


def compute_flag(value: str, ref_range: str) -> str:
    number = parse_float(value.replace(",", ""))
    bounds = _bounds(ref_range or "")
    if number is None or bounds is None:
        return "Normal"
    minimum, maximum, above_only, below_only = bounds
    if minimum is not None and (number <= minimum if above_only else number < minimum):
        return "Critical" if minimum > 0 and number < minimum * 0.7 else "Low"
    if maximum is not None and (number >= maximum if below_only else number > maximum):
        return "Critical" if maximum > 0 and number > maximum * 1.5 else "High"
    return "Normal"
