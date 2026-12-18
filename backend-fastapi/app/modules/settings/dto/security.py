"""Request validation schema for settings/security."""

from app.core.dto import Field, boolean, integer
from app.modules.settings.entity.security import KEYS, NUMBERS


def _field(key: str) -> Field:
    if key in NUMBERS:
        return Field(*integer(key, *NUMBERS[key]), optional=True)
    if key == "allowedSpecialChars":
        return Field((lambda v: isinstance(v, str), f"{key} must be a string"), optional=True)
    return Field(*boolean(key), optional=True)


FIELDS = {key: _field(key) for key in KEYS}
