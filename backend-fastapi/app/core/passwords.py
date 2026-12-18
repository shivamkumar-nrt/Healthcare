"""Argon2 password hashes (node-argon2 defaults) and the clinic password policy.

argon2 is imported on first use so that the app starts without it.
"""

import re

from app.common.filters.errors import bad_request

DEFAULT_POLICY = {
    "minPasswordLength": 8,
    "requireUppercase": True,
    "requireLowercase": True,
    "requireNumbers": True,
    "requireSpecialChars": True,
    "allowedSpecialChars": "!@#$%^&*()_+-=[]{}|;:,.<>?",
}


def _hasher():
    import argon2

    return argon2.PasswordHasher(
        time_cost=3, memory_cost=65536, parallelism=4, hash_len=32, salt_len=16,
        type=argon2.Type.ID,
    )


def hash_password(password: str) -> str:
    return _hasher().hash(password)


def verify_strict(stored: str, password: str) -> bool:
    """False for a wrong password; raises for a stored value that is not a hash."""
    from argon2.exceptions import VerifyMismatchError

    try:
        return _hasher().verify(stored, password)
    except VerifyMismatchError:
        return False


def verify_password(stored: str | None, password: str) -> bool:
    """argon2.verify(...).catch(() => false)."""
    hasher = _hasher()  # outside the try: a missing library must not read as "wrong"
    try:
        return hasher.verify(stored or "", password)
    except Exception:
        return False


def policy_violation(password: str, policy) -> str | None:
    """findPasswordPolicyViolation. Length counts UTF-16 units, as JavaScript does."""
    if len(password.encode("utf-16-le")) // 2 < policy["minPasswordLength"]:
        return f"Password must be at least {policy['minPasswordLength']} characters long."
    if policy["requireUppercase"] and not re.search("[A-Z]", password):
        return "Password must include at least one uppercase letter."
    if policy["requireLowercase"] and not re.search("[a-z]", password):
        return "Password must include at least one lowercase letter."
    if policy["requireNumbers"] and not re.search("[0-9]", password):
        return "Password must include at least one number."
    if policy["requireSpecialChars"]:
        allowed = policy["allowedSpecialChars"] or ""
        if not allowed:
            return "Allowed special character set is empty in tenant security settings."
        if not any(char in allowed for char in password):
            return "Password must include at least one allowed special character."
        if any(re.match("[^a-zA-Z0-9]", char) and char not in allowed for char in password):
            return "Password contains special characters that are not allowed by tenant policy."
    return None


def assert_complies(password: str, policy) -> None:
    violation = policy_violation(password, policy)
    if violation:
        raise bad_request(violation)
