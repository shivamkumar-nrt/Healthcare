"""Uploaded files on local disk, laid out as NestJS does: <public>/<tenant>/uploads/...

Both servers must share the folder, so PUBLIC_DIR names it (default: ./public,
as NestJS resolves it from its working directory).
"""

import base64
import hashlib
import os
import re
from pathlib import Path

from fastapi import Request
from starlette.datastructures import UploadFile

from app.common.filters.errors import bad_request

MAX_FILE_BYTES = 10 * 1024 * 1024
MAX_FIELD_BYTES = 1024 * 1024

_ALLOWED_MIME = {
    "image/jpeg", "image/png", "image/webp", "image/gif", "application/pdf", "text/plain",
    "application/msword",
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    "application/vnd.ms-excel",
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "text/csv",
}
_ALLOWED_EXTENSIONS = {"jpg", "jpeg", "png", "webp", "gif", "pdf", "txt", "doc", "docx", "xls",
                       "xlsx", "csv"}
_BLOCKED_EXTENSIONS = {"js", "mjs", "cjs", "ts", "tsx", "jsx", "exe", "dll", "bat", "cmd", "com",
                       "msi", "ps1", "sh", "bash", "zsh", "php", "py", "rb", "pl", "jar", "war",
                       "class", "scr", "vbs"}


def public_dir() -> Path:
    return Path(os.environ.get("PUBLIC_DIR") or "public").resolve()


def extname(name: str) -> str:
    """Node's path.extname for a bare file name."""
    dot = name.rfind(".")
    return "" if dot <= 0 or name == ".." else name[dot:]


def stem(name: str) -> str:
    name = re.split(r"[\\/]", name)[-1]
    extension = extname(name)
    return name[: len(name) - len(extension)]


class Upload:
    def __init__(self, filename: str, mimetype: str, part: UploadFile):
        self.filename, self.mimetype, self._part = filename, mimetype, part

    async def read(self, truncate: bool = False) -> bytes:
        """A file over 10 MB answers 500, unless the caller takes its first 10 MB."""
        data = await self._part.read(MAX_FILE_BYTES + 1)
        if len(data) > MAX_FILE_BYTES:
            if not truncate:
                raise RuntimeError("Uploaded file is larger than 10 MB")
            data = data[:MAX_FILE_BYTES]
        return data


def _upload(part: UploadFile) -> Upload:
    # As busboy, which NestJS uses: the base name only.
    name = re.split(r"[\\/]", part.filename or "")[-1]
    name = "" if name in (".", "..") else name
    mimetype = (part.content_type or "text/plain").split(";")[0].strip().lower()
    return Upload(name, mimetype, part)


async def _form(request: Request):
    if not request.headers.get("content-type", "").lower().startswith("multipart"):
        raise bad_request("Request is not multipart")
    return await request.form()


async def read_file(request: Request) -> Upload:
    """The first file part, as `req.file()` returns it."""
    for _, value in (await _form(request)).multi_items():
        if isinstance(value, UploadFile):
            return _upload(value)
    raise bad_request("No file uploaded")


async def read_file_and_field(request: Request, field: str) -> tuple[Upload, str | None]:
    """The first named file part and the last value of one text field."""
    upload, raw = None, None
    for key, value in (await _form(request)).multi_items():
        if isinstance(value, UploadFile):
            candidate = _upload(value)
            if candidate.filename and not upload:
                upload = candidate
        elif key == field:
            encoded = value.encode("utf-8")
            raw = value if len(encoded) <= MAX_FIELD_BYTES else encoded[:MAX_FIELD_BYTES].decode(
                "utf-8", "replace")
    if not upload:
        raise bad_request("No file uploaded")
    return upload, raw


def assert_safe_upload(filename: str, mimetype: str | None) -> None:
    extension = filename.split(".")[-1].lower()
    mimetype = (mimetype or "").strip().lower()
    if not extension:
        raise bad_request("File extension is required")
    if extension in _BLOCKED_EXTENSIONS:
        raise bad_request(f"Executable file uploads are not allowed: .{extension}")
    if extension not in _ALLOWED_EXTENSIONS:
        raise bad_request(f"Unsupported file extension: .{extension}")
    if mimetype and mimetype != "application/octet-stream" and mimetype not in _ALLOWED_MIME:
        raise bad_request(f"Unsupported file type: {mimetype}")


def save_base64_image(data_url: str, tenant_id: str) -> str:
    """saveBase64Image: returns the public URL; anything else comes back unchanged."""
    if not data_url.startswith("data:image/"):
        return data_url
    match = re.fullmatch(r"data:image/([A-Za-z+]+);base64,([^\r\n]+)", data_url)
    if not match:
        raise ValueError("Invalid base64 data")
    extension = "svg" if match[1] == "svg+xml" else match[1]
    # Node stops at the first '=' and ignores a dangling character.
    encoded = re.sub(r"[^A-Za-z0-9+/]", "", match[2].split("=")[0])
    if len(encoded) % 4 == 1:
        encoded = encoded[:-1]
    content = base64.b64decode(encoded + "=" * (-len(encoded) % 4))
    name = f"{hashlib.sha256(content).hexdigest()[:16]}.{extension}"
    folder = public_dir() / tenant_id / "uploads"
    folder.mkdir(parents=True, exist_ok=True)
    (folder / name).write_bytes(content)
    return f"/public/uploads/{name}"


def delete_by_url(url: str, tenant_id: str) -> None:
    """Never leaves the clinic's own upload folder; a failure leaves a stale file."""
    if not url.startswith("/public/uploads/"):
        return
    root = public_dir() / tenant_id / "uploads"
    try:
        path = (root / url.removeprefix("/public/uploads/")).resolve()
        if path.is_relative_to(root) and path.is_file():
            path.unlink()
    except (OSError, ValueError):
        pass
