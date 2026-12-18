"""Template preview. Handlebars is reproduced for variables and if/unless blocks only, and the
MJML layout is turned into plain HTML: neither library is available, so `html` is approximate."""

import os
import random
import re
from datetime import datetime

from app.core import email_templates as mail
from app.common.filters.errors import ApiError
from app.modules.email_templates.entity.email_templates_entity import DATA

_TOKEN = re.compile(r"\{\{\{(.*?)\}\}\}|\{\{(.*?)\}\}", re.S)
_ESCAPES = str.maketrans({"&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;",
                          "'": "&#x27;", "`": "&#x60;", "=": "&#x3D;"})
_PATH = re.compile(r"^[A-Za-z_][\w.-]*$")


def _failure(message: str) -> ApiError:
    return ApiError(500, message)


def normalize_text(value: str, maximum: int = 10_000) -> str:
    return "".join(c for c in value if ord(c) >= 32 and ord(c) != 127).strip()[:maximum]


def _text(value) -> str:
    if isinstance(value, bool):
        return "true" if value else "false"
    return "" if value is None else str(value)


def handlebars(source: str, variables: dict) -> str:
    broken = _failure("Failed to render Handlebars template")

    def lookup(name: str, column: int):
        value, found = variables, True
        for part in name.split("."):
            if not isinstance(value, dict) or part not in value:
                parent = "[object Object]" if found else "undefined"
                if not found or part == name.split(".")[-1]:
                    raise _failure(f'Failed to render Handlebars template: "{part}" not defined'
                                   f" in {parent} - 1:{column}")
                value, found = None, False
                continue
            value = value[part]
        return value

    out: list[str] = []
    stack: list[list] = []  # [block name, condition holds, past else]
    position = 0

    def emit(piece: str) -> None:
        if all(holds != past for _, holds, past in stack):
            out.append(piece)

    for match in _TOKEN.finditer(source):
        emit(source[position:match.start()])
        position = match.end()
        raw = match[1] is not None
        inner = (match[1] if raw else match[2]).strip().strip("~").strip()
        if inner.startswith("!"):
            continue
        words = inner.split()
        if inner.startswith("#"):
            if len(words) != 2 or words[0] not in ("#if", "#unless"):
                raise broken
            truth = bool(variables.get(words[1]))  # strict mode does not cover conditions
            stack.append([words[0][1:], truth if words[0] == "#if" else not truth, False])
        elif inner == "else" and stack:
            stack[-1][2] = True
        elif inner.startswith("/"):
            if not stack or stack.pop()[0] != inner[1:].strip():
                raise broken
        else:
            if not raw and inner.startswith("&"):
                raw, inner = True, inner[1:].strip()
            if not _PATH.match(inner):
                raise broken
            value = _text(lookup(inner, match.start() + match[0].index(inner)))
            emit(value if raw else value.translate(_ESCAPES))
    rest = source[position:]
    if stack or "{{" in rest:
        raise broken
    out.append(rest)
    return "".join(out)


def _sample_value(token: str):
    key = token.lower()
    has = lambda *words: any(w in key for w in words)
    if has("otp"):
        return str(random.randint(100000, 999999))
    if has("expiry", "minute"):
        return random.randint(5, 30)
    if has("email"):
        return f"user{random.randint(10, 99)}@example.com"
    if has("name", "user"):
        return random.choice(("Aarav", "Isha", "Noah", "Mia", "Anil", "Kavya"))
    if has("phone", "mobile"):
        return f"+91-98{random.randint(10000000, 99999999)}"
    if has("date"):
        return datetime.now().strftime("%d/%m/%Y")
    if has("time"):
        return datetime.now().strftime("%I:%M %p")
    if has("url", "link"):
        return "https://example.com/action"
    if has("company", "tenant"):
        return random.choice(("Nova Care", "Sunrise Clinic", "Klinivate Labs"))
    return random.choice(("Sample Value", "Preview Value", "Demo Value"))


_FORBIDDEN = (
    (r"<\s*mj-include\b", "mj-include is not allowed."),
    (r"<\s*mj-raw\b", "mj-raw is not allowed."),
    (r"<\s*script\b|<\s*style\b", "script/style tags are not allowed."),
    (r"\son[a-z]+\s*=", "inline event handlers are not allowed."),
    (r"""(href|src)\s*=\s*["']\s*javascript:""", "javascript URLs are not allowed."),
)


def _assert_safe(source: str) -> None:
    if len(source) > 120_000:
        raise _failure("MJML compilation failed: template is too large.")
    if len(re.findall(r"(?i)<\s*mj-[a-z0-9-]+", source)) > 2000:
        raise _failure("MJML compilation failed: template complexity exceeds allowed limit.")
    for pattern, reason in _FORBIDDEN:
        if re.search(pattern, source, re.I):
            raise _failure(f"MJML compilation failed: {reason}")


_TAGS = {"body": "div", "wrapper": "div", "section": "div", "group": "div", "column": "div",
         "text": "div", "button": "a", "image": "img", "divider": "hr", "spacer": "div",
         "table": "table"}
_STYLES = ("background-color", "color", "font-size", "font-weight", "letter-spacing",
           "line-height", "padding", "border", "border-top", "border-bottom", "border-left",
           "border-right", "border-radius", "width")


def _element(match: re.Match) -> str:
    closing, name, attributes, self_closing = match.groups()
    tag = _TAGS.get(name.lower())
    if not tag:
        raise _failure(f"MJML compilation failed: mj-{name} is not supported.")
    if closing:
        return "" if tag in ("img", "hr") else f"</{tag}>"
    found = dict(re.findall(r'([\w-]+)\s*=\s*"([^"]*)"', attributes))
    style = ";".join(f"{k}:{found[k]}" for k in _STYLES if k in found)
    if found.get("align"):
        style += f";text-align:{found['align']}"
    kept = "".join(f' {k}="{found[k]}"' for k in ("href", "src", "alt") if k in found)
    opened = f'<{tag}{kept} style="{style}">'
    return opened + (f"</{tag}>" if self_closing and tag not in ("img", "hr") else "")


def _html(mjml: str, preview: str) -> str:
    _assert_safe(mjml)
    body = re.search(r"(?s)<mj-body[^>]*>.*</mj-body>", mjml)[0]
    body = re.sub(r"<(/?)mj-([\w-]+)((?:\"[^\"]*\"|'[^']*'|[^>\"'/]|/(?!>))*)(/?)>",
                  _element, body)
    hidden = preview.translate(str.maketrans(
        {"&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"}))
    return ('<!doctype html><html><head><meta charset="utf-8"></head>'
            '<body style="font-family:Arial,sans-serif;background-color:#F9FAFB">'
            f'<div style="display:none">{hidden}</div>{body}</body></html>')


def _approximate(body: str, layout: dict, variables: dict, preview: str) -> str:
    """No node/mjml here: plain HTML that only looks like the mail."""
    if not re.search(r"(?i)<\s*mj-[a-z0-9-]+", body):
        body = re.sub(r"(?is)<\s*(script|style)[\s\S]*?<\s*/\s*\1\s*>", "", body)
        body = re.sub(r"(?i)<p>\s*(?:&nbsp;|\s|<br\s*/?>)*\s*</p>", "", body).strip()
        body = ('<mj-section background-color="#FFFFFF" padding="24px 24px 8px 24px">'
                f'<mj-column><mj-text padding="0">{body or "&nbsp;"}</mj-text></mj-column>'
                "</mj-section>")
    mjml = ("<mj-body>" + handlebars(layout["headerMjml"], variables) + body
            + handlebars(layout["footerMjml"], variables) + "</mj-body>")
    return _html(mjml, normalize_text(preview)[:300])


def render(dto: dict, branding: dict) -> dict:
    """renderTemplateDefinition: the template as typed, filled with sample values."""
    identifier = dto["identifier"]
    subject = normalize_text(dto["subject"], 5000)
    content = normalize_text(dto["htmlContent"], 120_000)
    preview = normalize_text(dto.get("previewText") or "", 300)
    app_name = branding["appName"]
    colour = branding["primaryColor"]
    variables = {
        key: normalize_text(value, 1000) if isinstance(value, str) else value
        for key, value in DATA["samples"][identifier].items()
    }
    variables.update(
        appName=app_name, logoUrl=branding["logoUrl"] or "",
        supportEmail=branding["supportEmail"], primaryColor=colour,
        company_name=app_name, support_email=branding["supportEmail"], primary_color=colour)
    for source in (subject, content, preview):
        for token in re.findall(r"\{\{\s*([a-zA-Z_]\w*)\s*\}\}", source):
            if token not in variables:
                variables[token] = _sample_value(token)
    rendered_subject = handlebars(subject, variables)
    body = handlebars(content, variables)
    preview = handlebars(preview, variables)
    layout = DATA["layouts"][dto["layoutKey"]]
    if mail.mjml_available():
        try:
            html = mail.build_and_compile(body, layout, variables, normalize_text(preview)[:300])
        except mail.TemplateError as error:
            raise _failure(str(error)) from None
    else:
        html = _approximate(body, layout, variables, preview)

    def chosen(key: str, limit: int) -> str:
        return normalize_text(normalize_text(dto.get(key) or "", limit))

    return {
        "subject": normalize_text(rendered_subject, 5000),
        "html": html,
        "fromName": chosen("fromName", 200) or f"{app_name} Support",
        "fromEmail": chosen("fromEmail", 320)
        or os.environ.get("MAIL_FROM_ADDRESS", "").strip() or "anil@nrt.co.in",
        "replyTo": chosen("replyTo", 320) or branding["supportEmail"],
    }
