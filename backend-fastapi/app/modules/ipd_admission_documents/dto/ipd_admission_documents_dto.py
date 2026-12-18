"""Upload validation rules for consent documents."""

from app.common.filters.errors import bad_request
from app.modules.ipd_admission_documents.entity.ipd_admission_documents_entity import EXTENSIONS, MAGIC, MAX_BYTES


def validate_file(data: bytes, declared: str) -> str:
    """The type to store: what was declared and the first bytes must agree."""
    if not data:
        raise bad_request("The uploaded file is empty.")
    if len(data) > MAX_BYTES:
        raise bad_request("The file is too large. The limit is 8 MB.")
    declared = declared.lower()
    if declared not in EXTENSIONS:
        raise bad_request("Upload a PDF, JPEG or PNG file.")
    if not data.startswith(MAGIC[declared]):
        raise bad_request("The file does not look like a valid PDF, JPEG or PNG.")
    return declared


def _strip_controls(value: str) -> str:
    return "".join(c for c in value if ord(c) > 0x1F and ord(c) != 0x7F)


def display_name(name: str | None, extension: str) -> str:
    """Display text only; never a path."""
    base = _strip_controls(name or "").replace("\\", "/").split("/")[-1]
    base = base.translate({ord(c): "_" for c in '"<>:|?*'}).strip()[-120:]
    return base if base and base not in (".", "..") else f"consent.{extension}"


def read_text(fields: dict, name: str, limit: int) -> str | None:
    value = fields.get(name)
    if not isinstance(value, str):
        return None
    value = _strip_controls(value).strip()
    if len(value) > limit:
        raise bad_request(f"{name} is too long.")
    return value or None
