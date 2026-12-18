# Production checklist

## Required environment

| Variable | Rule |
|---|---|
| `NODE_ENV` | `production` (turns the startup checks on) |
| `SECURITY_STRICT` | leave unset / `true` (`false` bypasses the checks) |
| `JWT_SECRET` | >= 32 chars (generator gives 64) |
| `TOTP_ENCRYPTION_KEY` | set; does not fall back to `JWT_SECRET` |
| `CORS_ORIGINS` | comma-separated explicit origins, never `*` |
| `SEED_ADMIN_PASSWORD`, `SEED_TENANT_USER_PASSWORD` | not the default, before seeding |
| `RSA_PRIVATE_KEY` | PEM, newlines as `\n` (login password transport) |
| `ALLOW_FALLBACK_OTP` | **must be unset** |
| `MJML_NODE_MODULES` | folder of a `node_modules` containing the real `mjml`; without it e-mail HTML is not byte-identical to NestJS |

## Generate

    .venv\Scripts\python scripts\gen_secrets.py                 # print only
    .venv\Scripts\python scripts\gen_secrets.py --out prod.env  # new file, never overwrites

Keep the file out of git. RSA key: `openssl genrsa -out rsa_private.pem 2048` and
`openssl rsa -in rsa_private.pem -pubout -out rsa_public.pem`; put the private PEM in
`RSA_PRIVATE_KEY` and the public one in the frontend. Store it in a secret manager, never in the repo.

## Verify (does not start the app, never prints values)

    .venv\Scripts\python scripts\check_prod_env.py prod.env     # or no argument: uses the current environment

Every line must say PASS.

## Deployment settings

- `THROTTLE_STORE=postgres` when running more than one instance (the default `memory` is per process).
- `TRUST_PROXY_HEADERS=true` only behind a proxy that overwrites `X-Forwarded-For`/`X-Real-IP`; also give
  uvicorn `--forwarded-allow-ips`.
- Security headers are on by default (`SECURITY_HEADERS`); terminate TLS at the proxy and send
  `Strict-Transport-Security` (HSTS) there if the app does not.
- Run with the same `TZ` as NestJS.

## Verify AI keys before go-live

Set the keys in the shell only (never in a file in the repo), then:

    .venv\Scripts\python scripts\smoke_ai.py --dry-run   # shows what would be called
    .venv\Scripts\python scripts\smoke_ai.py             # one tiny real call per configured provider

Providers: `ANTHROPIC_API_KEY` (Claude message), `GEMINI_API_KEY` (transcription with a generated tone),
`AI_EMBEDDING_SERVICE_URL` (embedding). Unset ones print SKIPPED. Output is PASS/FAIL with latency; keys are
redacted. `OPENAI_API_KEY` / `ASSEMBLYAI_API_KEY` are not used by this app. Note: platform-level keys stored in
the settings table override the environment at runtime; the script tests the environment keys.

## Backups

- Back up the PostgreSQL database (`pg_dump`, scheduled, restore tested) and the upload/storage folder.
- Back up secrets (`JWT_SECRET`, `TOTP_ENCRYPTION_KEY`, RSA key) separately in a secret manager: losing
  `TOTP_ENCRYPTION_KEY` makes stored 2FA and AI secrets unreadable; changing `JWT_SECRET` logs everyone out.
