"""Request validation schemas for settings/menu-visibility."""

from app.core.dto import Field, string_list, uuid_value

FIELDS = {"hiddenItems": Field(*string_list("hiddenItems", 500, 120))}
PARAMS = {"roleId": Field(*uuid_value("roleId"))}
