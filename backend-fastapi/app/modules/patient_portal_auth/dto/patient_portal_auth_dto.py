"""dto/patient.dto.ts, the patient sign-in classes. Rules run decorators bottom-up."""

import re
import unicodedata

from app.core.dto import Field, one_of, string, uuid_value
from app.common.pipes.validation import is_email
from app.modules.patients.dto.patients_dto import PATIENT

_EMAIL_RULE = (is_email, "email must be an email")


def _code(optional: bool = False) -> Field:
    return Field(
        (lambda v: isinstance(v, str) and bool(re.fullmatch(r"[0-9]{6}", v)),
         "code must match /^\\d{6}$/ regular expression"),
        (lambda v: isinstance(v, str), "code must be a string"),
        optional=optional)


def _password(key: str) -> Field:
    return Field(*string(key, 72, 8))


REGISTER = {
    "email": Field(_EMAIL_RULE),
    "fullName": Field(*string("fullName", 160, 2), optional=True),
}
VERIFY_OTP = {"patientId": Field(*uuid_value("patientId")), "code": _code()}
LOGIN = {
    "email": Field(_EMAIL_RULE, optional=True),
    "identifier": Field(*string("identifier", 254), optional=True),
    "password": _password("password"),
}
IDENTIFIER = {
    "email": Field(_EMAIL_RULE, optional=True),
    "identifier": Field(*string("identifier", 254), optional=True),
}
FINISH = {  # reset-password and setup-password/complete
    "email": Field(_EMAIL_RULE, optional=True),
    "code": _code(optional=True),
    "verificationToken": Field(*string("verificationToken", 2048), optional=True),
    "patientId": Field(*uuid_value("patientId"), optional=True),
    "newPassword": _password("newPassword"),
}
PHONE_VERIFY = {
    "phone": Field(*string("phone", 20)),
    "code": _code(),
    "purpose": Field(*one_of("purpose", ("password_setup", "password_reset"))),
}
RESEND = {"patientId": Field(*uuid_value("patientId"))}


def _letters_and_spaces(value) -> bool:
    """/^[\\p{L}][\\p{L}\\p{M} .'-]*$/u"""
    if not isinstance(value, str) or not value:
        return False
    kinds = [unicodedata.category(c)[0] for c in value]
    return kinds[0] == "L" and all(k in "LM" or c in " .'-" for k, c in zip(kinds, value))


def _portal_choice(test, message: str) -> Field:
    """An overridden property: class-validator drops the parent's rules; '' skips it."""
    return Field((lambda v: v == "" or test(v), message), optional=True)


def _pattern(pattern: str):
    return lambda v: isinstance(v, str) and bool(re.fullmatch(pattern, v, re.IGNORECASE | re.ASCII))


_OWN = {
    "gender": _portal_choice(_pattern(r"male|female|other"),
                             "gender must be Male, Female or Other."),
    "bloodGroup": _portal_choice(_pattern(r"(A|B|AB|O)[+-]"),
                                 "bloodGroup must be one of A+, A-, B+, B-, AB+, AB-, O+, O-."),
    "relationship": _portal_choice(_letters_and_spaces,
                                   "relationship can contain only letters and spaces."),
    "policyNumber": _portal_choice(
        _pattern(r"[a-z0-9][a-z0-9 ./-]*"),
        "policyNumber can contain only letters, digits, spaces and - / . characters."),
    "avatar": Field(*string("avatar", 3000000), optional=True),
}
# The decorated class's own properties report before the inherited ones.
PROFILE = {**_OWN, **{k: v for k, v in PATIENT.items() if k not in _OWN}}
