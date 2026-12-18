"""Magic-byte check for uploads: the content must match the declared type.

    from app.common.pipes.upload_check import check_upload
    check_upload(data, declared_mime=file.content_type, filename=file.filename)  # raises ApiError(400)

Set UPLOAD_SNIFF=false to disable (check_upload then returns without checking).
"""

import io
import os
import zipfile

from app.common.filters.errors import ApiError

_ALIASES = {"image/jpg": "image/jpeg", "application/x-pdf": "application/pdf",
            "application/csv": "text/csv", "application/vnd.ms-excel": "text/csv"}
_EXT = {"png": "image/png", "jpg": "image/jpeg", "jpeg": "image/jpeg", "gif": "image/gif",
        "webp": "image/webp", "pdf": "application/pdf", "csv": "text/csv",
        "xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document"}
XLSX = _EXT["xlsx"]
DOCX = _EXT["docx"]


def sniff(data: bytes) -> str | None:
    """Detected mime type, or None when unrecognised."""
    if data.startswith(b"\x89PNG\r\n\x1a\n"):
        return "image/png"
    if data.startswith(b"\xff\xd8\xff"):
        return "image/jpeg"
    if data[:6] in (b"GIF87a", b"GIF89a"):
        return "image/gif"
    if data[:4] == b"RIFF" and data[8:12] == b"WEBP":
        return "image/webp"
    if data[:1024].lstrip().startswith(b"%PDF-") or b"%PDF-" in data[:1024]:
        return "application/pdf"
    if data[:4] == b"PK\x03\x04":
        try:
            names = zipfile.ZipFile(io.BytesIO(data)).namelist()
        except zipfile.BadZipFile:
            return None
        if any(n.startswith("xl/") for n in names):
            return XLSX
        if any(n.startswith("word/") for n in names):
            return DOCX
        return None
    if _looks_like_csv(data):
        return "text/csv"
    return None


def _looks_like_csv(data: bytes) -> bool:
    head = data[:4096]
    if not head or b"\x00" in head:
        return False
    try:
        text = head.decode("utf-8-sig")
    except UnicodeDecodeError:
        try:
            text = head.decode("latin-1")
        except UnicodeDecodeError:
            return False
    if text.lstrip()[:1] == "<" or text.lstrip().startswith("%PDF"):
        return False  # markup/other formats are not csv
    return all(c.isprintable() or c in "\r\n\t" for c in text)


def check_upload(data: bytes, declared_mime: str | None = None, filename: str | None = None,
                 allowed: set[str] | None = None) -> str:
    """Returns the detected mime; raises ApiError(400) on mismatch or a disallowed type."""
    if os.environ.get("UPLOAD_SNIFF", "true").strip().lower() == "false":
        return declared_mime or ""
    found = sniff(data)
    if found is None:
        raise ApiError(400, "Unsupported or unrecognised file content")
    declared = (declared_mime or "").split(";")[0].strip().lower()
    declared = _ALIASES.get(declared, declared)
    if declared in ("", "application/octet-stream") and filename and "." in filename:
        declared = _EXT.get(filename.rsplit(".", 1)[1].lower(), declared)
    if declared and declared != found:
        raise ApiError(400, "File content does not match its declared type")
    if filename and "." in filename:
        by_ext = _EXT.get(filename.rsplit(".", 1)[1].lower())
        if by_ext and by_ext != found:
            raise ApiError(400, "File content does not match its extension")
    if allowed is not None and found not in allowed:
        raise ApiError(400, "File type is not allowed")
    return found


def check_known_upload(data: bytes, declared_mime: str | None = None,
                       filename: str | None = None) -> None:
    """check_upload for the upload paths: only content whose declared type or extension is one
    we can recognise (png, jpeg, gif, webp, pdf, csv, xlsx, docx) is checked. Legacy or
    plain-text types (txt, doc, xls) pass through, as they did before."""
    if os.environ.get("UPLOAD_SNIFF", "true").strip().lower() == "false":
        return
    declared = (declared_mime or "").split(";")[0].strip().lower()
    declared = _ALIASES.get(declared, declared)
    extension = filename.rsplit(".", 1)[1].lower() if filename and "." in filename else ""
    if extension in ("xls", "doc", "txt") or not (
            declared in _EXT.values() or extension in _EXT):
        return
    check_upload(data, declared_mime, filename)
