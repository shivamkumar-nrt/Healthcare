"""Fail-fast production configuration checks (deliberate deviation from NestJS, see SECURITY.md).

Active only when NODE_ENV=production and SECURITY_STRICT is not "false".
"""

import os

DEFAULT_SEED_PASSWORD = "Password@1234"
MIN_JWT_SECRET = 32


class InsecureConfiguration(RuntimeError):
    pass


def _strict() -> bool:
    env = os.environ
    return (env.get("NODE_ENV", "").strip().lower() == "production"
            and env.get("SECURITY_STRICT", "true").strip().lower() != "false")


def production_problems(env=None, seeding: bool = False) -> list[str]:
    env = os.environ if env is None else env
    problems = []
    if len(env.get("JWT_SECRET", "")) < MIN_JWT_SECRET:
        problems.append(f"JWT_SECRET must be at least {MIN_JWT_SECRET} characters in production.")
    if not env.get("TOTP_ENCRYPTION_KEY", "").strip():
        problems.append("TOTP_ENCRYPTION_KEY must be set in production "
                        "(it no longer falls back to JWT_SECRET).")
    origins = [o.strip() for o in env.get("CORS_ORIGINS", "").split(",") if o.strip()]
    if not origins or "*" in origins:
        problems.append("CORS_ORIGINS must list explicit origins in production "
                        "('*' or unset allows every site).")
    if seeding:
        for name in ("SEED_ADMIN_PASSWORD", "SEED_TENANT_USER_PASSWORD"):
            if (env.get(name, "").strip() or DEFAULT_SEED_PASSWORD) == DEFAULT_SEED_PASSWORD:
                problems.append(f"{name} must be set to a non-default value before seeding "
                                f"in production (default is '{DEFAULT_SEED_PASSWORD}').")
    return problems


def assert_secure_startup(seeding: bool = False) -> None:
    """Raises InsecureConfiguration listing every problem; no-op outside strict production."""
    if not _strict():
        return
    problems = production_problems(seeding=seeding)
    if problems:
        raise InsecureConfiguration(
            "Refusing to start with an insecure production configuration:\n  - "
            + "\n  - ".join(problems) + "\nSet SECURITY_STRICT=false to bypass (not recommended).")
