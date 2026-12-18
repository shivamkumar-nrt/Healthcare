"""Request validation schemas for the CMS landing editor."""

from app.core.dto import Field, boolean, integer, object_list, one_of
from app.modules.cms_landing.entity.cms_landing_entity import AREAS, LINK_TYPES, SECTION_KEYS


def _text(key: str) -> tuple:
    return ((lambda v: isinstance(v, str), f"{key} must be a string"),)


def _choice(key: str, values: tuple) -> Field:
    return Field(*one_of(key, values), *_text(key))


CONTENT = {"content": Field((lambda v: isinstance(v, dict), "content must be an object"))}
VISIBILITY = {"enabled": Field(*boolean("enabled"))}
SECTION_ORDER = {"items": Field(*object_list("items", 20), items={
    "sectionKey": _choice("sectionKey", SECTION_KEYS),
    "sortOrder": Field(*integer("sortOrder", 1, 100)),
})}
ITEM = {
    "area": _choice("area", AREAS),
    "label": Field(*_text("label")),
    "url": Field(*_text("url")),
    "linkType": _choice("linkType", LINK_TYPES),
    "sortOrder": Field(*integer("sortOrder", 1, 1000), optional=True),
    "enabled": Field(*boolean("enabled"), optional=True),
    "openInNewTab": Field(*boolean("openInNewTab"), optional=True),
}
ITEM_ORDER = {"items": Field(*object_list("items", 200), items={
    "id": Field(*_text("id")),
    "sortOrder": Field(*integer("sortOrder", 1, 1000)),
})}
