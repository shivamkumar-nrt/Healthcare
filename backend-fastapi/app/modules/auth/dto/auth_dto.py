"""Request validation schemas for auth (class-validator rules, in the order they run)."""

from app.core.dto import Field, boolean, one_of, string, uuid_value
from app.common.pipes.validation import is_email, is_india_phone
from app.modules.auth.entity.auth_entity import MAX_PASSWORD, PROFILE_FIELDS


def _required(key: str) -> tuple:
    return ((lambda v: v is not None and v != "", f"{key} should not be empty"),)


def _text(key: str, maximum: int, minimum: int = 0) -> tuple:
    """@MaxLength, @MinLength?, @IsNotEmpty, @IsString in the order they run."""
    *lengths, is_string = string(key, maximum, minimum)
    return (*lengths, *_required(key), is_string)


def _is_string(key: str) -> tuple:
    return ((lambda v: isinstance(v, str), f"{key} must be a string"),)


def _email() -> tuple:
    return (
        (lambda v: isinstance(v, str) and len(v) <= 254,
         "email must be shorter than or equal to 254 characters"),
        *_required("email"),
        (is_email, "email must be an email"),
    )


def _code() -> tuple:
    return (
        (lambda v: isinstance(v, str) and len(v) == 6 and v.isascii() and v.isdigit(),
         "code must be a 6-digit number"),
        *_is_string("code"),
    )


LOGIN = {
    "email": Field(
        (lambda v: isinstance(v, str) and len(v) <= 254,
         "email must be shorter than or equal to 254 characters"),
        (is_email, "email must be an email"),
    ),
    "password": Field(*_text("password", MAX_PASSWORD)),
    "rememberDevice": Field(*boolean("rememberDevice"), optional=True),
}
VERIFY_OTP = {
    "userId": Field(*_required("userId"), *uuid_value("userId")),
    "code": Field(*_code()),
}
RESEND = {
    "userId": Field(*_required("userId"), *uuid_value("userId")),
    "channel": Field(*one_of("channel", ("email", "sms")), optional=True),
}
CHALLENGE = {"challengeToken": Field(*_text("challengeToken", 4096))}
AUTHENTICATOR = {**CHALLENGE, "code": Field(*_code())}
CODE = {"code": Field(*_code())}
FORGOT = {"email": Field(*_email())}
RESET = {
    "email": Field(*_email()),
    "code": Field(*_code()),
    "newPassword": Field(*_text("newPassword", MAX_PASSWORD, 6)),
}
SETUP = {
    "token": Field(
        (lambda v: isinstance(v, str) and 20 <= len(v) <= 128 and v.isascii()
         and all(c.isalnum() or c in "_-" for c in v),
         "This link is invalid or has expired."),
        *_is_string("token"),
    ),
    "newPassword": Field(*_text("newPassword", MAX_PASSWORD, 6)),
}
CHANGE = {
    "currentPassword": Field(*_text("currentPassword", MAX_PASSWORD)),
    "newPassword": Field(*_text("newPassword", MAX_PASSWORD, 6)),
}
INITIAL_CHANGE = {**CHALLENGE, **CHANGE}
PROFILE = {name: Field(*_is_string(name), optional=True) for name in PROFILE_FIELDS}
PROFILE["phoneNumber"] = Field(
    (is_india_phone, "phoneNumber must be a valid Indian phone number."),
    *_is_string("phoneNumber"), optional=True,
)
