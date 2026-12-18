"""Files only an authorised endpoint may hand out. Port of private-file-storage.util.ts.

They live under <root>/<tenantId>/...; the root is PRIVATE_STORAGE_DIR, else ./private.
"""

import hashlib
import os
import time
from pathlib import Path

PREFIX = "/private/"
_EXTENSIONS = {"image/jpeg": ".jpg", "image/png": ".png", "image/webp": ".webp",
               "application/pdf": ".pdf"}


def _root() -> Path:
    return Path(os.environ.get("PRIVATE_STORAGE_DIR") or "private").resolve()


def save(tenant_id: str, sub_dir: str, data: bytes, mime_type: str) -> str:
    """Writes the bytes and returns the virtual storage path."""
    digest = hashlib.sha256(data + str(int(time.time() * 1000)).encode()).hexdigest()[:24]
    name = digest + _EXTENSIONS.get(mime_type, "")
    directory = _root() / tenant_id / sub_dir
    directory.mkdir(parents=True, exist_ok=True)
    (directory / name).write_bytes(data)
    return f"{PREFIX}{sub_dir}/{name}"


def resolve(tenant_id: str, storage_path: str) -> Path | None:
    """The file on disk, refusing anything outside the tenant's own folder."""
    if not storage_path.startswith(PREFIX):
        return None
    tenant_root = _root() / tenant_id
    found = (tenant_root / storage_path[len(PREFIX):]).resolve()
    if tenant_root not in found.parents:
        return None
    return found if found.is_file() else None


def delete(tenant_id: str, storage_path: str) -> None:
    found = resolve(tenant_id, storage_path)
    if found:
        found.unlink(missing_ok=True)
