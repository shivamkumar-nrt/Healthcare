"""Baseline security headers on every response. Headers a route already set are kept
(e.g. the CSP on served svg/html). HSTS only for https requests behind a trusted proxy."""

import os

STATIC = [
    (b"x-content-type-options", b"nosniff"),
    (b"x-frame-options", b"DENY"),
    (b"referrer-policy", b"no-referrer"),
    (b"permissions-policy", b"camera=(), microphone=(), geolocation=(), payment=()"),
]
HSTS = (b"strict-transport-security", b"max-age=31536000; includeSubDomains")


def enabled() -> bool:
    return os.environ.get("SECURITY_HEADERS", "true").strip().lower() != "false"


class SecurityHeadersMiddleware:
    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http" or not enabled():
            await self.app(scope, receive, send)
            return
        headers = dict(scope["headers"])
        secure = scope.get("scheme") == "https"
        if os.environ.get("TRUST_PROXY_HEADERS", "").strip().lower() == "true":
            secure = secure or headers.get(b"x-forwarded-proto", b"").split(b",")[0].strip().lower() == b"https"
        extra = STATIC + ([HSTS] if secure else [])

        async def wrapped(message):
            if message["type"] == "http.response.start":
                present = {k.lower() for k, _ in message.get("headers", [])}
                message = dict(message)
                message["headers"] = list(message.get("headers", [])) + [
                    h for h in extra if h[0] not in present]
            await send(message)

        await self.app(scope, receive, wrapped)
