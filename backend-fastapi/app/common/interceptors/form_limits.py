"""Starlette >= 0.40 caps a form at 1000 fields/files and a text part at 1 MB.

NestJS (and Starlette 0.38 before it) had no such caps: the services here apply
their own limits (field truncation, 10 MB files, the body limit middleware). This
restores the unlimited defaults for every `request.form()` call.
"""

from starlette.requests import Request

_original = Request.form


def _form(self, *, max_files=float("inf"), max_fields=float("inf"),
          max_part_size=1 << 40):
    return _original(self, max_files=max_files, max_fields=max_fields,
                     max_part_size=max_part_size)


def install() -> None:
    Request.form = _form
