"""The error envelope. Mirrors HttpExceptionFilter: no stack or DB text ever leaves."""

import json
import logging

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from starlette.exceptions import HTTPException

logger = logging.getLogger("klinivate")

_CODES = {
    400: "VALIDATION_ERROR",
    401: "UNAUTHORIZED",
    403: "FORBIDDEN",
    404: "NOT_FOUND",
    409: "CONFLICT",
    429: "RATE_LIMITED",
}


class ApiError(Exception):
    def __init__(self, status: int, message: str, headers: dict | None = None):
        super().__init__(message)
        self.status = status
        self.message = message
        self.headers = headers


def bad_request(message: str) -> ApiError:
    return ApiError(400, message)


def unauthorized(message: str = "Unauthorized") -> ApiError:
    return ApiError(401, message)


def forbidden(message: str) -> ApiError:
    return ApiError(403, message)


def not_found(message: str) -> ApiError:
    return ApiError(404, message)


def _respond(request: Request, status: int, message: str, headers=None) -> JSONResponse:
    code = _CODES.get(status, "INTERNAL_ERROR" if status >= 500 else "VALIDATION_ERROR")
    if status in (401, 403, 429):
        # Path only: a query string can carry somebody's data, and so can the message.
        logger.warning(
            json.dumps(
                {
                    "category": "request_refused",
                    "event": code,
                    "status": status,
                    "method": request.method,
                    "path": request.url.path,
                }
            )
        )
    return JSONResponse(
        {"statusCode": status, "message": message, "data": None, "error": code},
        status_code=status,
        headers=headers,
    )


def error_response(status: int, message: str) -> JSONResponse:
    """The envelope for a refusal made outside a request handler (a middleware)."""
    code = _CODES.get(status, "INTERNAL_ERROR" if status >= 500 else "VALIDATION_ERROR")
    return JSONResponse({"statusCode": status, "message": message, "data": None, "error": code},
                        status_code=status)


def install_error_handlers(app: FastAPI) -> None:
    @app.exception_handler(RequestValidationError)
    async def invalid_request(request: Request, exc: RequestValidationError):
        # NestJS's ValidationPipe answers 400, never 422.
        return _respond(request, 400,
                        "Some details are not filled in correctly. Check the form and try again.")

    @app.exception_handler(ApiError)
    async def api_error(request: Request, exc: ApiError):
        return _respond(request, exc.status, exc.message, exc.headers)

    @app.exception_handler(HTTPException)
    async def http_error(request: Request, exc: HTTPException):
        # NestJS answers an unknown route or method with 404 "Cannot METHOD /path".
        if exc.status_code in (404, 405):
            return _respond(request, 404, f"Cannot {request.method} {request.url.path}")
        return _respond(request, exc.status_code, str(exc.detail))

    @app.exception_handler(Exception)
    async def unhandled(request: Request, exc: Exception):
        logger.error(
            "Unhandled exception on %s %s", request.method, request.url.path, exc_info=exc
        )
        return _respond(request, 500, "Internal server error")
