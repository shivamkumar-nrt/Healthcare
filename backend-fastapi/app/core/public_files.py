"""GET /public/*: the @fastify/static mount of main.ts (root <cwd>/public, prefix /public/,
index off, no listing). Open to anyone, as in NestJS. Same headers (weak ETag
W/"<size hex>-<mtimeMs hex>", Last-Modified, Cache-Control: public, max-age=0, Accept-Ranges),
304 on If-None-Match / If-Modified-Since, a single byte range as 206, and the same error bodies.

One deliberate deviation: files served as svg/html also carry X-Content-Type-Options: nosniff
and a sandboxing Content-Security-Policy, so an uploaded markup file cannot run script."""

from datetime import UTC, datetime
from email.utils import format_datetime, parsedate_to_datetime
from urllib.parse import unquote, unquote_to_bytes

from fastapi import FastAPI, Request
from starlette.responses import Response

from app.common.filters.errors import error_response
from app.core.storage import public_dir

_TYPES = {
    ".html": "text/html", ".htm": "text/html", ".css": "text/css", ".txt": "text/plain",
    ".csv": "text/csv", ".md": "text/markdown", ".xml": "application/xml",
    ".js": "application/javascript", ".mjs": "application/javascript",
    ".json": "application/json", ".map": "application/json", ".svg": "image/svg+xml",
    ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".gif": "image/gif",
    ".webp": "image/webp", ".avif": "image/avif", ".ico": "image/x-icon", ".bmp": "image/bmp",
    ".pdf": "application/pdf", ".zip": "application/zip", ".mp4": "video/mp4",
    ".webm": "video/webm", ".mp3": "audio/mpeg", ".wav": "audio/wav",
    ".woff": "font/woff", ".woff2": "font/woff2", ".ttf": "font/ttf",
}
_ACTIVE = {"image/svg+xml", "text/html", "application/xhtml+xml"}
_CSP = "default-src 'none'; style-src 'unsafe-inline'; sandbox"


def content_type(name: str) -> str:
    ext = ("." + name.rsplit(".", 1)[1].lower()) if "." in name.rsplit("/", 1)[-1] else ""
    kind = _TYPES.get(ext) or ("application/xhtml+xml" if ext == ".xhtml" else None)
    kind = kind or "application/octet-stream"
    if kind.startswith("text/") or kind in ("application/json", "application/javascript"):
        kind += "; charset=utf-8"
    return kind


def _failure(status: int, message: str) -> Response:
    """The error envelope with Fastify's content type (charset included)."""
    reply = error_response(status, message)
    return Response(reply.body, status, media_type="application/json; charset=utf-8")


def _not_found(request: Request, target: str) -> Response:
    return _failure(404, f"Cannot {request.method} {target}")


def _bad_url(target: str) -> Response:
    import json
    body = {"error": "Bad Request", "code": "FST_ERR_BAD_URL",
            "message": f"'{target}' is not a valid url component", "statusCode": 400}
    return Response(json.dumps(body, separators=(",", ":")), 400, media_type="application/json")


def _target(request: Request) -> tuple[str, str]:
    raw = request.scope.get("raw_path") or request.url.path.encode()
    path = raw.decode("latin-1").split("?", 1)[0]
    query = request.scope.get("query_string", b"").decode("latin-1")
    return path, (path + ("?" + query if query else ""))


def _locate(path: str):
    """The file for the raw path, or ('404'|'500'|'400', None)."""
    rest = path[len("/public/"):]
    if rest == "" or rest.endswith("/"):
        return "500", None
    kept: list[str] = []
    for part in rest.split("/"):
        if part in ("", "."):
            continue
        if part == "..":
            if not kept:
                return "404", None
            kept.pop()
            continue
        try:
            name = unquote_to_bytes(part).decode("utf-8")
        except UnicodeDecodeError:
            return "400", None
        if "\x00" in name:
            return "500", None
        if name in ("..", ".") or "/" in name or "\\" in name or ":" in name:
            return "404", None
        kept.append(name)
    root = public_dir().resolve()
    try:
        full = root.joinpath(*kept).resolve()
        full.relative_to(root)
    except (ValueError, OSError):
        return "404", None
    return ("ok", full) if full.is_file() else ("404", None)


def _http_date(seconds: int) -> str:
    return format_datetime(datetime.fromtimestamp(seconds, UTC), usegmt=True)


def _weak(tag: str) -> str:
    return tag[2:] if tag.startswith("W/") else tag


def _fresh(request: Request, etag: str, mtime_s: int) -> bool:
    match = request.headers.get("if-none-match")
    if match is not None:
        tags = [_weak(t.strip()) for t in match.split(",")]
        return "*" in tags or _weak(etag) in tags
    since = request.headers.get("if-modified-since")
    if since:
        try:
            return mtime_s <= int(parsedate_to_datetime(since).timestamp())
        except (TypeError, ValueError):
            return False
    return False


def _range(header: str, size: int):
    """(start, end) for one valid range, None to ignore (several ranges), 'bad' otherwise."""
    if not header.lower().startswith("bytes="):
        return "bad"
    specs = [s.strip() for s in header[6:].split(",") if s.strip()]
    if len(specs) != 1 or "-" not in specs[0]:
        return None if len(specs) > 1 else "bad"
    first, last = (p.strip() for p in specs[0].split("-", 1))
    try:
        if first == "":
            length = int(last)
            start, end = max(size - length, 0), size - 1
        else:
            start = int(first)
            end = min(int(last), size - 1) if last != "" else size - 1
    except ValueError:
        return "bad"
    return (start, end) if 0 <= start <= end < size else "bad"


async def serve(request: Request) -> Response:
    path, target = _target(request)
    if request.method not in ("GET", "HEAD"):
        return _not_found(request, target)
    status, found = ("404", None) if path == "/public" else _locate(path)
    if status == "400":
        return _bad_url(target)
    if status == "500":
        return _failure(500, "Internal server error")
    if status != "ok":
        return _not_found(request, target)
    stat = found.stat()
    size, mtime_ms = stat.st_size, stat.st_mtime_ns // 1_000_000
    mtime_s = mtime_ms // 1000
    etag = f'W/"{size:x}-{mtime_ms:x}"'
    headers = {"accept-ranges": "bytes", "cache-control": "public, max-age=0",
               "last-modified": _http_date(mtime_s), "etag": etag}
    if _fresh(request, etag, mtime_s):
        return Response(status_code=304, headers=headers)
    kind = content_type(found.name)
    headers["content-type"] = kind
    if kind.split(";")[0] in _ACTIVE:
        headers["x-content-type-options"] = "nosniff"
        headers["content-security-policy"] = _CSP
    start, end, code = 0, size - 1, 200
    asked = request.headers.get("range")
    if asked:
        if_range = request.headers.get("if-range")
        usable = if_range is None or if_range in (etag, headers["last-modified"])
        picked = _range(asked, size) if usable else None
        if picked == "bad":
            return _failure(500, "Internal server error")
        if picked:
            start, end = picked
            code = 206
            headers["content-range"] = f"bytes {start}-{end}/{size}"
    length = end - start + 1 if size else 0
    headers["content-length"] = str(length)
    if request.method == "HEAD":
        return Response(status_code=code, headers=headers)
    with open(found, "rb") as handle:
        handle.seek(start)
        body = handle.read(length)
    return Response(body, status_code=code, headers=headers)


def install_public_files(app: FastAPI) -> None:
    app.add_route("/public/{rest:path}", serve,
                  methods=["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
                  include_in_schema=False)
    app.add_route("/public", serve, methods=["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE"],
                  include_in_schema=False)
