"""Print a ready-to-paste block of strong production secrets.

    python scripts/gen_secrets.py              # prints to the terminal only
    python scripts/gen_secrets.py --out prod.env   # writes a new file, refuses to overwrite

Nothing is stored anywhere else. Keep the output out of git.
"""

import argparse
import base64
import secrets
import string
import sys
from pathlib import Path

SPECIALS = "@#$%&*!?"


def jwt_secret() -> str:
    return secrets.token_urlsafe(48)  # 64 url-safe characters (checks need >= 32; we promise >= 48)


def totp_key() -> str:
    # The app hashes the value with SHA-256 into an AES-256 key, so any high-entropy string works;
    # 32 random bytes in base64 is the conventional form.
    return base64.b64encode(secrets.token_bytes(32)).decode()


def strong_password(length: int = 20) -> str:
    """Upper, lower, digit and special (from the default policy set) are all guaranteed."""
    pools = [string.ascii_uppercase, string.ascii_lowercase, string.digits, SPECIALS]
    chars = [secrets.choice(p) for p in pools]
    allp = "".join(pools)
    chars += [secrets.choice(allp) for _ in range(length - len(chars))]
    secrets.SystemRandom().shuffle(chars)
    return "".join(chars)


def build_block() -> str:
    return "\n".join([
        "NODE_ENV=production",
        f"JWT_SECRET={jwt_secret()}",
        f"TOTP_ENCRYPTION_KEY={totp_key()}",
        f"SEED_ADMIN_PASSWORD={strong_password()}",
        f"SEED_TENANT_USER_PASSWORD={strong_password()}",
        "# CORS_ORIGINS must be explicit origins, never '*':",
        "CORS_ORIGINS=https://app.example.com,https://pharmacy.example.com",
        "# RSA_PRIVATE_KEY (login password transport) - generate once, keep the matching public key in the frontend:",
        "#   openssl genrsa -out rsa_private.pem 2048",
        "#   openssl rsa -in rsa_private.pem -pubout -out rsa_public.pem",
        "#   then set RSA_PRIVATE_KEY to the PEM with newlines written as \\n",
        "# THROTTLE_STORE=postgres    # when running more than one instance",
        "# TRUST_PROXY_HEADERS=true   # only behind a proxy that overwrites X-Forwarded-For",
        "",
    ])


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--out", help="write the block to this NEW file (never overwrites)")
    args = parser.parse_args(argv)
    block = build_block()
    if not args.out:
        sys.stdout.write(block)
        return 0
    path = Path(args.out)
    try:
        with open(path, "x", encoding="utf-8") as handle:
            handle.write(block)
    except FileExistsError:
        print(f"Refusing to overwrite existing file: {path}", file=sys.stderr)
        return 1
    print(f"Wrote {path}. Keep it out of git.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
