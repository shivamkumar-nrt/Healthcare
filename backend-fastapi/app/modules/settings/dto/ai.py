"""Request validation schemas for settings/ai-providers and settings/ai-reporting."""

from app.core.dto import Field, boolean, integer, string


def _optional(rules) -> Field:
    return Field(*rules, optional=True)


PROVIDER_FIELDS = {
    "anthropicEnabled": _optional(boolean("anthropicEnabled")),
    "anthropicApiKey": _optional(string("anthropicApiKey", 400)),
    "anthropicModel": _optional(string("anthropicModel", 120)),
    "anthropicMaxOutputTokens": _optional(integer("anthropicMaxOutputTokens", 1024, 200000)),
    "geminiEnabled": _optional(boolean("geminiEnabled")),
    "geminiApiKey": _optional(string("geminiApiKey", 400)),
    "geminiApiVersion": _optional(string("geminiApiVersion", 20)),
    "geminiTranscribeModel": _optional(string("geminiTranscribeModel", 120)),
    "geminiReportModel": _optional(string("geminiReportModel", 120)),
    "geminiStructuredModel": _optional(string("geminiStructuredModel", 120)),
    "geminiLabModel": _optional(string("geminiLabModel", 120)),
    "geminiTranscribeMaxAttempts": _optional(integer("geminiTranscribeMaxAttempts", 1, 10)),
    "geminiTranscribeFallbackModels": _optional(string("geminiTranscribeFallbackModels", 500)),
}


def _object(key: str, optional: bool = False) -> Field:
    return Field((lambda v: isinstance(v, dict), f"{key} must be an object"), optional=optional)


REPORTING_FIELDS = {
    "enabled": Field(*boolean("enabled")),
    "dataScopes": _object("dataScopes"),
    "featureToggles": _object("featureToggles", optional=True),
}
