"""IPD packages entity: tables and constants."""

import re

PACKAGES = "ipd_packages"
APPLIED = "ipd_admission_packages"
MAX_DAYS = 365
CODE = re.compile(r"[A-Za-z0-9][A-Za-z0-9_-]{1,29}")
PACKAGE_SOURCE = "ipd_package"
