"""TeleCRM setting constants."""

import re

TABLE = "telecrm_integration_settings"
SCOPES = ("appointments", "patientBookings", "procedureBookings", "websiteFormData",
          "pharmacyFollowUps")
DEFAULT_SCOPES = {scope: scope == "websiteFormData" for scope in SCOPES}
NAME = re.compile(r"[A-Za-z][A-Za-z0-9_]*")
