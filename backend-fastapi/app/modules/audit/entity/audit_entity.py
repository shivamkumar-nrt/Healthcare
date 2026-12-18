"""Audit log constants: the views, who may see sign-ins, device words."""

VIEWS = ("activity", "login-history", "data-changes")
# The routes also admit a dashboard reader, who must not see everyone's sign-ins.
LOGIN_HISTORY_PERMISSIONS = ("tenant:staff:read", "tenant:analytics.reports:operations")
DEVICES = (("Tablet", ("tablet", "ipad")), ("Mobile", ("mobile", "android", "iphone")))
