"""Request-body limit as in NestJS main.ts: Fastify refuses a non-multipart body over 4 MiB with
413 in the usual error envelope. Multipart is left alone: NestJS checks auth first and enforces
its 10 MiB file limit inside the upload handler (a 500), which the routes already reproduce."""

from app.common.filters.errors import ApiError, error_response

JSON_LIMIT = 4 * 1024 * 1024
MESSAGE = "Request body is too large"


class BodyLimitMiddleware:
    def __init__(self, app, json_limit: int = JSON_LIMIT):
        self.app, self.json_limit = app, json_limit

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http" or scope["method"] in ("GET", "HEAD", "OPTIONS"):
            await self.app(scope, receive, send)
            return
        headers = dict(scope["headers"])
        if headers.get(b"content-type", b"").lower().startswith(b"multipart/"):
            await self.app(scope, receive, send)
            return
        limit = self.json_limit
        declared = headers.get(b"content-length", b"")
        if declared.isdigit() and int(declared) > limit:
            await error_response(413, MESSAGE)(scope, receive, send)
            return
        seen = 0

        async def limited():
            nonlocal seen
            message = await receive()
            if message["type"] == "http.request":
                seen += len(message.get("body", b""))
                if seen > limit:  # chunked bodies declare no length
                    raise ApiError(413, MESSAGE)
            return message

        await self.app(scope, limited, send)
