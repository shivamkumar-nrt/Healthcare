"""Request validation schema for settings/telecrm."""

from app.core.dto import Field, boolean, string
from app.modules.settings.entity.telecrm import NAME, SCOPES


def _optional(*rules, **kwargs) -> Field:
    return Field(*rules, optional=True, **kwargs)


def _field_name(key: str) -> tuple:
    return (lambda v: isinstance(v, str) and bool(NAME.fullmatch(v)),
            f"{key} must be a valid TeleCRM field API name.")


def fields(body) -> dict:
    fields = {
        "enabled": _optional(*boolean("enabled")),
        "dataScopes": _optional(
            (lambda v: isinstance(v, dict), "dataScopes must be an object"),
            (lambda v: isinstance(v, (dict, list)),
             "nested property dataScopes must be either object or array"),
            items={scope: _optional(*boolean(scope)) for scope in SCOPES}),
        "enterpriseId": _optional(*string("enterpriseId", 120)),
        "asyncAccessToken": _optional(*string("asyncAccessToken", 1000)),
        "leadIdentifierApiName": _optional(_field_name("leadIdentifierApiName"),
                                           *string("leadIdentifierApiName", 100, 1)),
        "sourceFieldApiName": _optional(_field_name("sourceFieldApiName"),
                                        *string("sourceFieldApiName", 100)),
        "sourceFieldValue": _optional(*string("sourceFieldValue", 200)),
    }
    if isinstance(body, dict) and body.get("sourceFieldApiName") == "":
        fields["sourceFieldApiName"] = Field()  # "" clears it, unchecked
    return fields
