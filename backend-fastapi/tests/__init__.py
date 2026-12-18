
import os as _os

# Tests pick their client address with x-real-ip / x-forwarded-for.
_os.environ.setdefault("TRUST_PROXY_HEADERS", "true")
# Hardening deviations from NestJS are off for the NestJS-comparison tests (see SECURITY.md);
# tests/test_security_hardening.py turns them on explicitly.
_os.environ.setdefault("SECURITY_HEADERS", "false")
_os.environ.setdefault("UPLOAD_SNIFF", "false")
_os.environ.setdefault("SECURITY_STRICT", "false")
