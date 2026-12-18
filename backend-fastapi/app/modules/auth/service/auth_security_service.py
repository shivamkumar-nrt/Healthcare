"""Sign-in secrets: the encrypted login payload, one-time codes, TOTP and the
per-account wrong-attempt limiter.

`cryptography` is imported on first use so that the app starts without it.
"""

import base64
import hashlib
import hmac
import math
import os
import secrets
import struct
import threading
import time
import urllib.parse


def rsa_decrypt(encrypted: str) -> str:
    """JSEncrypt's RSA PKCS#1 v1.5 decryption. Raises when it cannot."""
    from cryptography.hazmat.primitives.asymmetric import padding
    from cryptography.hazmat.primitives.serialization import load_pem_private_key

    pem = os.environ.get("RSA_PRIVATE_KEY")
    if not pem:
        raise RuntimeError("RSA_PRIVATE_KEY is not defined in environment variables")
    key = load_pem_private_key(pem.replace("\\n", "\n").encode(), password=None)
    plain = key.decrypt(base64.b64decode(encrypted), padding.PKCS1v15()).decode("utf-8")
    if not plain:
        raise ValueError("Decryption failed")
    return plain


def generate_code() -> str:
    return str(100000 + secrets.randbelow(900000))


def hash_code(jwt_secret: str, subject_id, code: str) -> str:
    return hmac.new(jwt_secret.encode(), f"{subject_id}:{code}".encode(), "sha256").hexdigest()


def sha256_hex(value: str) -> str:
    return hashlib.sha256(value.encode()).hexdigest()


def _secret_key(jwt_secret: str) -> bytes:
    if os.environ.get("NODE_ENV", "").lower() == "production":
        from app.core.secret_crypto import _key  # no JWT_SECRET fallback in production
        return _key()
    source = os.environ.get("TOTP_ENCRYPTION_KEY") or jwt_secret or "klinivate-fallback-secret"
    return hashlib.sha256(source.encode()).digest()


def encrypt_secret(jwt_secret: str, plain: str) -> str:
    """AES-256-GCM, stored as iv.tag.data."""
    from cryptography.hazmat.primitives.ciphers.aead import AESGCM

    iv = secrets.token_bytes(12)
    sealed = AESGCM(_secret_key(jwt_secret)).encrypt(iv, plain.encode(), None)
    return ".".join(base64.b64encode(p).decode() for p in (iv, sealed[-16:], sealed[:-16]))


def decrypt_secret(jwt_secret: str, payload: str) -> str:
    from cryptography.hazmat.primitives.ciphers.aead import AESGCM

    parts = payload.split(".")
    if len(parts) < 3 or not all(parts[:3]):
        raise ValueError("Invalid secret payload")
    iv, tag, data = (base64.b64decode(p) for p in parts[:3])
    return AESGCM(_secret_key(jwt_secret)).decrypt(iv, data + tag, None).decode()


def generate_totp_secret() -> str:
    return base64.b32encode(secrets.token_bytes(20)).decode()


def otpauth_uri(email: str, secret: str, issuer: str = "Klinivate") -> str:
    encode = lambda value: urllib.parse.quote(value, safe="!'()*-._~")
    return (f"otpauth://totp/{encode(issuer)}:{encode(email)}?secret={secret}"
            f"&issuer={encode(issuer)}&algorithm=SHA1&digits=6&period=30")


def totp_at(secret: str, counter: int) -> str:
    normalized = "".join(secret.upper().rstrip("=").split())
    alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567"
    bits = "".join(f"{alphabet.index(c):05b}" for c in normalized)  # ValueError if invalid
    key = bytes(int(bits[i:i + 8], 2) for i in range(0, len(bits) // 8 * 8, 8))
    digest = hmac.new(key, struct.pack(">Q", counter), "sha1").digest()
    offset = digest[-1] & 0x0F
    number = struct.unpack(">I", digest[offset:offset + 4])[0] & 0x7FFFFFFF
    return f"{number % 1_000_000:06d}"


def verify_totp(secret: str, code: str) -> bool:
    code = code.strip()
    if len(code) != 6 or not code.isascii() or not code.isdigit():
        return False
    now = int(time.time() // 30)
    return any(hmac.compare_digest(totp_at(secret, now + offset), code) for offset in (-1, 0, 1))


class AttemptLimiter:
    """Five wrong tries, then 30s, 60s ... 15 minutes. In memory, as in NestJS."""

    def __init__(self, maximum: int = 5, base: int = 30, longest: int = 900, window: int = 3600):
        self.maximum, self.base, self.longest, self.window = maximum, base, longest, window
        self._attempts: dict[str, tuple[int, float | None, float]] = {}
        self._lock = threading.Lock()

    def remaining(self, key: str) -> float:
        state = self._attempts.get(key)
        return max(0.0, state[1] - time.time()) if state and state[1] else 0.0

    def fail(self, key: str) -> bool:
        """True when this failure reached the limit."""
        now = time.time()
        with self._lock:
            if len(self._attempts) >= 5000:
                self._attempts = {
                    k: v for k, v in self._attempts.items()
                    if (v[1] and v[1] > now) or now - v[2] <= self.window
                }
            current = self._attempts.get(key)
            count = 1 if not current or now - current[2] > self.window else current[0] + 1
            reached = count >= self.maximum
            locked = (
                now + min(self.base * 2 ** min(count - self.maximum, 20), self.longest)
                if reached else None
            )
            self._attempts[key] = (count, locked, now)
        return reached

    def clear(self, key: str) -> None:
        self._attempts.pop(key, None)


def describe_wait(seconds: float) -> str:
    whole = max(1, math.ceil(seconds))
    if whole < 60:
        return f"{whole} second{'' if whole == 1 else 's'}"
    minutes = math.ceil(whole / 60)
    return f"{minutes} minute{'' if minutes == 1 else 's'}"
