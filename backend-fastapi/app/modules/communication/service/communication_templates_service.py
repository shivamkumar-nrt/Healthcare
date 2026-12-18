"""communication-template.catalog.ts and .renderer.ts. catalog.json is dumped from the former."""

import re

from app.modules.communication.entity.communication_entity import (  # noqa: F401  (re-exported for callers)
    BY_EVENT, CATALOG, CHANNELS, EVENT_IDS, LANGUAGES,
)

_VARIABLE = re.compile(r"\{\{\s*([a-zA-Z][a-zA-Z0-9_]*)\s*\}\}")
_IF_OPEN = re.compile(r"\{\{\s*#if\s+([a-zA-Z][a-zA-Z0-9_]*)\s*\}\}")
_IF_BLOCK = re.compile(
    r"\{\{\s*#if\s+([a-zA-Z][a-zA-Z0-9_]*)\s*\}\}((?:(?!\{\{\s*#if(?![A-Za-z0-9_]))[\s\S])*?)"
    r"\{\{\s*/if\s*\}\}")
_ELSE = re.compile(r"\{\{\s*else\s*\}\}")
_TAG_LINE = re.compile(
    r"^[ \t]*(\{\{\s*(?:#if\s+[a-zA-Z][a-zA-Z0-9_]*|else|/if)\s*\}\})[ \t]*\n", re.MULTILINE)
MAX_BLOCKS = 50


def toggle_channels(definition: dict) -> list[str]:
    return ["whatsapp", "email"] if definition["singleMessage"] else list(definition["channels"])


def storage_channel(definition: dict, channel: str) -> str:
    return definition["channels"][0] if definition["singleMessage"] else channel


def resolve_language(language) -> str:
    return "hi" if str("en" if language is None else language).strip().lower().startswith("hi") \
        else "en"


def built_in(definition: dict, channel: str, language: str) -> dict | None:
    stored = storage_channel(definition, channel)
    defaults = definition["defaults"]
    return (defaults.get(language) or {}).get(stored) or (defaults.get("en") or {}).get(stored)


def sample_values(definition: dict) -> dict:
    return {v["name"]: v["sample"] for v in definition["variables"]}


def _variables(source: str) -> list[str]:
    found: list[str] = []
    for pattern in (_IF_OPEN, _VARIABLE):
        for name in pattern.findall(source):
            if name != "else" and name not in found:
                found.append(name)
    return found


def validate_text(source: str, allowed: list[str], required: bool, field: str) -> tuple:
    """(message or None, unknown variables)."""
    if not source.strip():
        return (f"{field} cannot be empty." if required else None), []
    unknown = [name for name in _variables(source) if name not in allowed]
    if unknown:
        names = ", ".join(f"{{{{{n}}}}}" for n in unknown)
        verb = "is not available" if len(unknown) == 1 else "are not available"
        available = ", ".join(f"{{{{{n}}}}}" for n in allowed)
        return f"{names} {verb} in this message. Available: {available}.", unknown
    opens = len(re.findall(r"\{\{\s*#if(?![A-Za-z0-9_])", source))
    closes = len(re.findall(r"\{\{\s*/if\s*\}\}", source))
    if opens != closes:
        return (f"{field} has {opens} {{{{#if}}}} but {closes} {{{{/if}}}}."
                " Every {{#if}} needs a matching {{/if}}."), []
    return None, []


def _has_value(value) -> bool:
    return value is not None and str(value).strip() != ""


def render_text(source: str, values: dict) -> str:
    output = _TAG_LINE.sub(r"\1", source.replace("\r\n", "\n"))
    for _ in range(MAX_BLOCKS):
        match = _IF_BLOCK.search(output)
        if not match:
            break
        parts = _ELSE.split(match[2])
        chosen = parts[0] if _has_value(values.get(match[1])) else \
            (parts[1] if len(parts) > 1 else "")
        output = output[:match.start()] + chosen + output[match.end():]
    output = _VARIABLE.sub(
        lambda m: str(values[m[1]]) if _has_value(values.get(m[1])) else "—", output)
    return re.sub(r"\n{3,}", "\n\n", output).strip()
