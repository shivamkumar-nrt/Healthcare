"""Request validation for sending a pharmacy invoice."""

from app.core.dto import Field, check
from app.common.filters.errors import bad_request
from app.modules.pharmacy_pos_invoice.entity.pharmacy_pos_invoice_entity import CHANNELS, MAX_BYTES


def _each_known(value) -> bool:
    return all(isinstance(v, str) and v in CHANNELS
               for v in (value if isinstance(value, list) else [value]))


SEND = {"channels": Field(
    (_each_known,
     f"each value in channels must be one of the following values: {', '.join(CHANNELS)}"),
    (lambda v: isinstance(v, list) and len(v) > 0, "channels should not be empty"),
    (lambda v: isinstance(v, list), "channels must be an array"),
    optional=True)}


def parse_body(body) -> list | None:
    return check(body, SEND).get("channels")


def parse_upload(channels, file_name: str, content: bytes) -> tuple[list | None, str]:
    """parseInvoiceSendUpload: (channels, attachment name); a fault is a 400."""
    requested = [v for v in (p.strip().lower() for p in (channels or "").split(",")) if v]
    unknown = [v for v in requested if v not in CHANNELS]
    if unknown:
        raise bad_request(f"Unknown channel: {', '.join(unknown)}.")
    if not content:
        raise bad_request("The invoice PDF is missing.")
    if len(content) > MAX_BYTES:
        raise bad_request("The invoice PDF is too large to send.")
    if content[:5].decode("latin-1") != "%PDF-":
        raise bad_request("The attached file is not a PDF.")
    return requested or None, content
