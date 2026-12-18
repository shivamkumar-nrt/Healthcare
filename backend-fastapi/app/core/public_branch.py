"""public-branch.mapper.ts: which branches a clinic's public website lists, and their public view."""

import re

# Only the places patients walk into; warehouses, billing points and outside operators' branches
# (those with a host branch) stay off the site.
PUBLIC_BRANCH_TYPES = ("clinic", "branch")

# JavaScript's String.prototype.trim / \s set.
JS_SPACE = "\t\n\v\f\r    -     　﻿"
_TRIM = re.compile(f"^[{JS_SPACE}]+|[{JS_SPACE}]+$")


def js_trim(value):
    return _TRIM.sub("", value) if isinstance(value, str) else value


def clean(value) -> str | None:
    trimmed = js_trim(value) if isinstance(value, str) else None
    return trimmed or None


def format_branch_address(branch) -> str | None:
    """Street, city, state and PIN as one line; None when none is set."""
    city_line = ", ".join(p for p in (clean(branch.get("city")), clean(branch.get("state"))) if p)
    with_zip = " - ".join(p for p in (city_line, clean(branch.get("zip"))) if p)
    parts = [p for p in (clean(branch.get("street")), with_zip) if p]
    return ", ".join(parts) if parts else None


def to_public_branch(branch) -> dict:
    """The public view of a branch: an explicit allow-list of fields."""
    return {
        "name": branch["name"],
        "address": format_branch_address(branch),
        "phone": clean(branch.get("phone")),
        "email": clean(branch.get("email")),
        "operatingHours": clean(branch.get("operatingHours")),
        "isPrimary": bool(branch.get("isPrimary")),
    }
