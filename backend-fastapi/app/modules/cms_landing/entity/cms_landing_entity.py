"""CMS landing entity: default content, field lists and SELECT lists."""

import json
from pathlib import Path

# Generated from cms-landing.defaults.ts.
DEFAULTS = json.loads((Path(__file__).parents[1] / "defaults.json").read_text("utf-8"))
SECTION_KEYS = tuple(s["sectionKey"] for s in DEFAULTS["sections"])
AREAS = ("header", "footer_quick_links", "footer_departments")
LINK_TYPES = ("internal", "external")

SECTION_FIELDS = ("sectionKey", "enabled", "sortOrder", "content", "updatedAt")
ITEM_FIELDS = ("id", "area", "label", "url", "linkType", "sortOrder", "enabled",
               "openInNewTab", "updatedAt")
SECTIONS_SELECT = ('SELECT id::text AS id, "sectionKey", enabled, "sortOrder", content,'
                   ' "updatedAt" FROM cms_landing_sections WHERE "tenantId" = :t'
                   ' AND "deletedAt" IS NULL')
ITEMS_SELECT = ('SELECT id::text AS id, area, label, url, "linkType", "sortOrder", enabled,'
                ' "openInNewTab", "updatedAt" FROM cms_navigation_items WHERE "tenantId" = :t'
                ' AND "deletedAt" IS NULL')
