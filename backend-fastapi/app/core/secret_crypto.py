"""Port of secret-crypto.util.ts (AES-256-GCM, "iv.tag.data" in base64).

The venv has no `cryptography` package, so the cipher is the OpenSSL library that
Python itself ships with. Replace with cryptography's AESGCM if it is added.
"""

import base64
import ctypes
import ctypes.util
import functools
import hashlib
import os
import secrets
import sys
from pathlib import Path

_GET_TAG, _SET_TAG = 0x10, 0x11


def _key() -> bytes:
    if (os.environ.get("NODE_ENV", "").lower() == "production"
            and os.environ.get("SECURITY_STRICT", "true").lower() != "false"
            and not os.environ.get("TOTP_ENCRYPTION_KEY")):
        raise RuntimeError("TOTP_ENCRYPTION_KEY is required in production")
    source = (os.environ.get("TOTP_ENCRYPTION_KEY") or os.environ.get("JWT_SECRET")
              or "klinivate-fallback-secret")
    return hashlib.sha256(source.encode()).digest()


@functools.cache
def _openssl() -> ctypes.CDLL:
    import _ssl  # noqa: F401  loads the library Python was built with

    found = sorted((Path(sys.base_prefix) / "DLLs").glob("libcrypto*.dll"))
    name = str(found[0]) if found else ctypes.util.find_library("crypto")
    if not name:
        raise RuntimeError("OpenSSL libcrypto is not available")
    lib = ctypes.CDLL(name)
    pointer, number = ctypes.c_void_p, ctypes.c_int
    lib.EVP_CIPHER_CTX_new.restype = pointer
    lib.EVP_CIPHER_CTX_free.argtypes = [pointer]
    lib.EVP_aes_256_gcm.restype = pointer
    lib.EVP_CIPHER_CTX_ctrl.argtypes = [pointer, number, number, pointer]
    for direction in ("Encrypt", "Decrypt"):
        getattr(lib, f"EVP_{direction}Init_ex").argtypes = [
            pointer, pointer, pointer, ctypes.c_char_p, ctypes.c_char_p]
        getattr(lib, f"EVP_{direction}Update").argtypes = [
            pointer, pointer, ctypes.POINTER(number), ctypes.c_char_p, number]
        getattr(lib, f"EVP_{direction}Final_ex").argtypes = [
            pointer, pointer, ctypes.POINTER(number)]
    return lib


def _run(direction: str, iv: bytes, data: bytes, tag: bytes | None) -> tuple[bytes, bytes]:
    lib = _openssl()
    context = lib.EVP_CIPHER_CTX_new()
    try:
        out = ctypes.create_string_buffer(len(data) + 16)
        length = ctypes.c_int(0)
        if not getattr(lib, f"EVP_{direction}Init_ex")(
                context, lib.EVP_aes_256_gcm(), None, _key(), iv):
            raise ValueError("Cipher could not start")
        if not getattr(lib, f"EVP_{direction}Update")(
                context, out, ctypes.byref(length), data, len(data)):
            raise ValueError("Cipher failed")
        result = out.raw[: length.value]
        if tag is not None:
            buffer = ctypes.create_string_buffer(tag, len(tag))
            lib.EVP_CIPHER_CTX_ctrl(context, _SET_TAG, len(tag), buffer)
        if getattr(lib, f"EVP_{direction}Final_ex")(context, out, ctypes.byref(length)) != 1:
            raise ValueError("Unsupported state or unable to authenticate data")
        result += out.raw[: length.value]
        produced = ctypes.create_string_buffer(16)
        if tag is None:
            lib.EVP_CIPHER_CTX_ctrl(context, _GET_TAG, 16, produced)
        return result, produced.raw
    finally:
        lib.EVP_CIPHER_CTX_free(context)


def encrypt_secret(plain: str) -> str:
    iv = secrets.token_bytes(12)
    data, tag = _run("Encrypt", iv, plain.encode(), None)
    return ".".join(base64.b64encode(part).decode() for part in (iv, tag, data))


def decrypt_secret(payload: str) -> str:
    parts = payload.split(".")
    if len(parts) < 3 or not all(parts[:3]):
        raise ValueError("Invalid secret payload")
    iv, tag, data = (base64.b64decode(part) for part in parts[:3])
    if len(iv) != 12 or len(tag) != 16:
        raise ValueError("Invalid secret payload")
    return _run("Decrypt", iv, data, tag)[0].decode("utf-8", "replace")
