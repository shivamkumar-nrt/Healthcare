"""Announcement entity: table mapping, column lists, list-query config and constants."""

from app.common.pipes.pagination import Config

TABLE = "announcements"
SELECT = (
    'id, title, message, type, status, audience, "targetRoleIds", "startAt", "endAt",'
    ' "isPriority", "showOnLogin", "allowDismiss", "viewsCount", "createdAt", "updatedAt"'
)
_SORTABLE = ("title", "type", "status", "audience", "isPriority", "showOnLogin", "allowDismiss",
             "viewsCount", "startAt", "endAt", "createdAt", "updatedAt")
PAGINATION = Config(
    columns={**{c: f'"{c}"' for c in _SORTABLE}, "message": "message", "tenantId": '"tenantId"'},
    sortable=_SORTABLE,
    searchable=("title", "message"),
    default_sort=(("updatedAt", "DESC"),),
    filterable={
        "tenantId": ("$eq",), "type": ("$eq", "$in"), "status": ("$eq", "$in"),
        "audience": ("$eq", "$in"), "isPriority": ("$eq",), "showOnLogin": ("$eq",),
        "allowDismiss": ("$eq",),
    },
)
COLUMNS = ("title", "message", "type", "status", "audience", "targetRoleIds", "startAt", "endAt",
           "isPriority", "showOnLogin", "allowDismiss")
# What maskSensitiveFields journals as {} because it holds a Date.
JOURNAL_DATES = ("startAt", "endAt")
EVENTS = {
    "created": ("announcement_created", "A new announcement has been published.",
                "View Announcement", "/communications/announcements"),
    "updated": ("announcement_updated", "This announcement has been updated.",
                "View Announcement", "/communications/announcements"),
    "deleted": ("announcement_deleted", "This announcement has been archived or removed.",
                None, None),
}
