import re

from fastapi import Request


def resolve_subdomain(request: Request, root_domains: frozenset[str]) -> str | None:
    """x-tenant-subdomain from the proxy first, the Host header otherwise."""
    header = request.headers.get("x-tenant-subdomain")
    if header:
        return header
    host = request.headers.get("host", "").split(":")[0].lower()
    parts = [p for p in host.split(".") if p]
    if (
        not host
        or host == "localhost"
        or host.endswith(".localhost")
        or re.fullmatch(r"\d{1,3}(\.\d{1,3}){3}", host)
        or host in root_domains
        or len(parts) <= 2
    ):
        return None
    return parts[0]
