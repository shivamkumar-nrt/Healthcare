# Security notes

## Deliberate deviations from NestJS

Each one is on by default in production and switched off for the NestJS-comparison tests
(`tests/__init__.py` sets `SECURITY_HEADERS=false`, `UPLOAD_SNIFF=false`, `SECURITY_STRICT=false`).

| What | Why | Env var |
|---|---|---|
| Startup refuses to run in `NODE_ENV=production` with JWT_SECRET < 32 chars, no TOTP_ENCRYPTION_KEY, CORS_ORIGINS unset/`*` (`app/common/startup_checks.py`, called from `create_app`) | Weak secrets / open CORS are silent misconfigurations | `SECURITY_STRICT=false` bypasses |
| `scripts/seed.py` refuses default `Password@1234` seed passwords in production | Known default credentials | `SEED_ADMIN_PASSWORD`, `SEED_TENANT_USER_PASSWORD`; `SECURITY_STRICT=false` bypasses |
| No JWT_SECRET fallback for the TOTP/secret encryption key in production (`app/core/secret_crypto.py`, also used by auth TOTP secrets and patient intake decryption when `NODE_ENV=production`) | One leaked secret must not unlock both | `TOTP_ENCRYPTION_KEY`, `SECURITY_STRICT` |
| Security headers on all responses: nosniff, X-Frame-Options DENY, Referrer-Policy no-referrer, minimal Permissions-Policy; HSTS only for https (or `X-Forwarded-Proto: https` with `TRUST_PROXY_HEADERS=true`). Headers a route already set are kept. | Clickjacking/MIME sniffing hardening | `SECURITY_HEADERS=false` disables |
| Optional shared throttle store in Postgres (`security_throttle` table, created lazily) | Per-process counters are bypassed by running several instances | `THROTTLE_STORE=postgres` (default `memory`, identical to NestJS) |
| `LoginBackoff` on staff login (wired in `auth_service.login`, subject `login:<email lower>`; failures counted only on invalid credentials, success clears, 429 + `Retry-After`) | NestJS staff login has only the route throttle | on unless `SECURITY_STRICT=false`; `THROTTLE_STORE=postgres` shares counters |
| `check_upload` magic-byte sniffing, wired (as `check_known_upload`) into avatar data URLs, `/assets/upload`, staff documents, file manager, and patient/portal/lab documents via `create_document`. txt/doc/xls and svg are not verifiable and pass as before; insurance uploads keep their own signature check | Declared Content-Type/extension is attacker controlled | `UPLOAD_SNIFF=false` disables |
| `/public` svg/html get sandboxing CSP (pre-existing) | Uploaded markup must not run script | - |

## LoginBackoff (wired in auth/service; pattern for other logins)

```python
from app.common.guards.login_backoff import make_backoff
backoff = make_backoff(request.app.state.engine)   # create once, e.g. module-level/app.state
key = f"{tenant}:{email.strip().lower()}"
wait = backoff.check(key)
if wait:                      # before verifying the password
    raise ApiError(429, f"Too many attempts. Please wait {wait} seconds and try again.",
                   {"Retry-After": str(wait)})
...                           # verify password (and TOTP)
if not ok:
    backoff.failed(key); raise <the existing invalid-credentials error>
backoff.cleared(key)          # on success
```
Curve: failures 1-4 free, 5th locks 30s, then 60, 120, 240, capped at 300s. Check before verifying
so a locked key cannot be probed. Return the same 401 message for unknown users and count them too.
With `THROTTLE_STORE=postgres` the counters are shared across instances.

## Upload checks (wired; pattern for new upload paths)

```python
from app.common.pipes.upload_check import check_upload
mime = check_upload(data, declared_mime=file.content_type, filename=file.filename,
                    allowed={"image/png", "image/jpeg", "application/pdf"})  # raises ApiError(400)
```
Call it after reading the bytes and before storing; store/serve using the returned `mime`.
Supported: png, jpeg, gif, webp, pdf, xlsx, docx, csv (heuristic text check).

## Dependency audit

Run `python -m pip_audit -r requirements.txt` regularly.
