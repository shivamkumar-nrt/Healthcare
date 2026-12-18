"""General / branding setting constants (one branding_settings row per clinic)."""

import re

TABLE = "branding_settings"
HEX = re.compile(r"#?([0-9A-F]{3}|[0-9A-F]{4}|[0-9A-F]{6}|[0-9A-F]{8})", re.IGNORECASE)
BRANDING_KEYS = ("primaryColor", "secondaryColor", "accentColor", "appName", "tagline",
                 "description", "metaTitle", "metaDescription", "supportEmail",
                 "currencySymbol", "logoUrl", "faviconUrl")
