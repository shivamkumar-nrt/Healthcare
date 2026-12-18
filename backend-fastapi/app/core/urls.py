"""validator.js isURL, as far as the DTOs use it."""

import ipaddress
import re
from urllib.parse import urlsplit


def is_url(value, *, require_tld: bool = True, require_protocol: bool = False,
           protocols: tuple = ("http", "https", "ftp")) -> bool:
    if not isinstance(value, str) or not value or len(value) >= 2084:
        return False
    if re.search(r"[\s<>]", value) or value.startswith(("mailto:", "//")):
        return False
    if "://" in value:
        if value.split("://", 1)[0].lower() not in protocols:
            return False
    elif require_protocol:
        return False
    try:
        parts = urlsplit(value if "://" in value else f"http://{value}")
        port, host = parts.port, parts.hostname
    except ValueError:
        return False
    if port == 0 or not host:
        return False
    try:
        ipaddress.ip_address(host)
        return True
    except ValueError:
        pass
    labels = host.split(".")
    if require_tld and not (len(labels) > 1 and re.fullmatch(
            r"(?i)[a-z\u00a1-\uffff]{2,}|xn--[a-z0-9-]{2,}", labels[-1])):
        return False
    return not labels[-1].isdigit() and all(
        re.fullmatch(r"(?i)[a-z0-9\u00a1-\uffff-]{1,63}", label)
        and not label.startswith("-") and not label.endswith("-") for label in labels)
