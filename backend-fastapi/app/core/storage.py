"""Port of file-storage.util.ts. Files live under <cwd>/public/<tenantId>/, as in NestJS."""

import base64
import hashlib
import logging
import re
import shutil
from pathlib import Path

from app.common.filters.errors import bad_request

logger = logging.getLogger("klinivate")


def public_dir() -> Path:
    return Path.cwd() / "public"


def _decode(encoded: str) -> bytes:
    """Node's lenient base64: unknown characters are skipped, '=' ends the data."""
    clean = re.sub(r"[^A-Za-z0-9+/]", "", encoded.split("=")[0].replace("-", "+").replace("_", "/"))
    if len(clean) % 4 == 1:
        clean = clean[:-1]
    return base64.b64decode(clean + "=" * (-len(clean) % 4))


def save_base64_image(data: str, tenant_id: str, sub_dir: str = "uploads") -> str:
    if not data.startswith("data:image/"):
        return data
    match = re.fullmatch(r"data:image/([A-Za-z+]+);base64,(.+)", data)
    if not match:
        raise ValueError("Invalid base64 data")
    extension = "svg" if match[1] == "svg+xml" else match[1]
    content = _decode(match[2])
    name = f"{hashlib.sha256(content).hexdigest()[:16]}.{extension}"
    folder = public_dir() / tenant_id / sub_dir
    folder.mkdir(parents=True, exist_ok=True)
    (folder / name).write_bytes(content)
    return f"/public/uploads/{name}"


def delete_file_by_url(url: str | None, tenant_id: str) -> None:
    if not url or not url.startswith("/public/uploads/"):
        return
    relative = url.replace("/public/uploads/", "", 1)
    if not relative:
        return
    root = (public_dir() / tenant_id / "uploads").resolve()
    path = (root / relative).resolve()
    # The stored URL is user input; NestJS would follow ".." out of the folder.
    if root not in path.parents or not path.is_file():
        return
    try:
        path.unlink()
    except OSError:
        logger.warning("Failed to delete an uploaded file for tenant %s", tenant_id)


_UPLOAD_MIME_TYPES = {
    "image/jpeg", "image/png", "image/webp", "image/gif", "application/pdf", "text/plain",
    "application/msword",
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    "application/vnd.ms-excel",
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "text/csv",
}
_UPLOAD_EXTENSIONS = {"jpg", "jpeg", "png", "webp", "gif", "pdf", "txt", "doc", "docx", "xls",
                      "xlsx", "csv"}
_EXECUTABLES = {"js", "mjs", "cjs", "ts", "tsx", "jsx", "exe", "dll", "bat", "cmd", "com", "msi",
                "ps1", "sh", "bash", "zsh", "php", "py", "rb", "pl", "jar", "war", "class",
                "scr", "vbs"}


def assert_safe_upload(filename: str, mime_type: str | None) -> None:
    """assertSafeUploadFile of safe-upload.util.ts."""
    extension = filename.split(".")[-1].lower()
    mime = (mime_type or "").strip().lower()
    if not extension:
        raise bad_request("File extension is required")
    if extension in _EXECUTABLES:
        raise bad_request(f"Executable file uploads are not allowed: .{extension}")
    if extension not in _UPLOAD_EXTENSIONS:
        raise bad_request(f"Unsupported file extension: .{extension}")
    if mime and mime != "application/octet-stream" and mime not in _UPLOAD_MIME_TYPES:
        raise bad_request(f"Unsupported file type: {mime}")


def save_upload(filename: str, mime_type: str | None, content: bytes, tenant_id: str,
                sub_dir: str = "uploads") -> str:
    """saveMultipartFile. Run assert_safe_upload first if the content is read lazily."""
    assert_safe_upload(filename, mime_type)
    extension = filename.split(".")[-1].lower() or "bin"
    name = f"{hashlib.sha256(content).hexdigest()[:16]}.{extension}"
    folder = public_dir() / tenant_id / sub_dir
    folder.mkdir(parents=True, exist_ok=True)
    (folder / name).write_bytes(content)
    return f"/public/{sub_dir}/{name}"


def move_temp_to_uploads(url: str, tenant_id: str) -> str:
    """moveTempFileToUploads: /public/temp/x becomes /public/uploads/x."""
    if not url or not url.startswith("/public/temp/"):
        return url
    name = url.split("/")[-1]
    if not name or name in (".", "..") or "\\" in name:
        return url
    source = public_dir() / tenant_id / "temp" / name
    if not source.is_file():
        logger.warning("Temp file not found during move")
        return url
    uploads = public_dir() / tenant_id / "uploads"
    uploads.mkdir(parents=True, exist_ok=True)
    try:
        shutil.copyfile(source, uploads / name)
        source.unlink()
    except OSError:
        raise RuntimeError("Failed to persist uploaded file") from None
    return f"/public/uploads/{name}"
