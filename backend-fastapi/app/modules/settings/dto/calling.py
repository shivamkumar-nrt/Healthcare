"""Request validation schema for settings/calling."""

from app.core.dto import Field, boolean, enum_of, string


def _optional(rules) -> Field:
    return Field(*rules, optional=True)


FIELDS = {
    "callingEnabled": _optional(boolean("callingEnabled")),
    "defaultProvider": _optional(enum_of("defaultProvider", ("zoom", "google_meet"))),
    "zoomEnabled": _optional(boolean("zoomEnabled")),
    "zoomAccountId": _optional(string("zoomAccountId", 255)),
    "zoomClientId": _optional(string("zoomClientId", 255)),
    "zoomClientSecret": _optional(string("zoomClientSecret", 500)),
    "googleMeetEnabled": _optional(boolean("googleMeetEnabled")),
    "googleClientId": _optional(string("googleClientId", 255)),
    "googleClientSecret": _optional(string("googleClientSecret", 500)),
    "googleRefreshToken": _optional(string("googleRefreshToken", 1000)),
    "googleCalendarId": _optional(string("googleCalendarId", 255, 1)),
}
