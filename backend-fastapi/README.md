# Klinivate backend — FastAPI port

Module-by-module port of `E:\hims\backend` (NestJS). Same database, same JWT, same
response envelope. TypeORM still owns the schema and migrations.

## Ported

Every NestJS route is served here (1749 routes, same paths and order). Layout and rules:
[ARCHITECTURE.md](ARCHITECTURE.md); how to add code: [DEVELOPING.md](DEVELOPING.md).

## Folder structure

```
backend-fastapi/
├── app/
│   ├── main.py            builds the FastAPI app: error handlers, middleware, loads every module
│   ├── config.py          settings read from environment variables (.env)
│   ├── db.py              database engine (SQLAlchemy, same Postgres as NestJS)
│   ├── common/            the request pipeline every module shares (like NestJS src/common)
│   │   ├── guards/        login (JWT), tenant match, permissions, rate limit, subscription, login lockout
│   │   ├── interceptors/  response envelope (success/paginated), body size limit, security headers
│   │   ├── filters/       exception handlers: ApiError, validation, 404, unhandled 500
│   │   ├── pipes/         request validation, pagination query parsing, upload file-type check
│   │   └── startup_checks.py   refuses to start in production with weak secrets
│   ├── core/              shared helpers used by many modules: PDF, mail, Excel/CSV import,
│   │                      dates and money, pharmacy and blood-bank helpers, background-job scheduler
│   ├── modules/           one folder per feature (203 of them), all built the same way:
│   │   └── <name>/
│   │       ├── module.py        wiring: exports the router, the app loads this file
│   │       ├── controller/      HTTP routes only: read request, check permission, call service
│   │       ├── service/         business rules; no SQL
│   │       ├── repository/      all SQL queries
│   │       ├── entity/          table name, columns, SELECT lists, list-query config, constants
│   │       └── dto/             request validation schemas and import-row rules
│   ├── seeders/           first-time data (roles, permissions, plans, demo clinics), run by scripts/seed.py
│   └── data/              JSON catalogues shared with NestJS: permissions, navigation, email templates,
│                          feature categories, seed catalogs
├── tests/                 pytest; compares responses with NestJS when NEST_URL is set
│   │                      (helpers: harness.py, scenario.py, grants.py; templates/ has a test template)
├── scripts/               dev.py (local setup), new_module.py (generate a module), seed.py,
│                          test_db.py (disposable Postgres), check_architecture.py, import_sweep.py,
│                          find_unused.py, export_*.ts (regenerate catalogues from NestJS)
├── public/                files served at /public (same as NestJS); not committed
├── private/ private-storage/   files only an authorised endpoint can hand out; not committed
├── ARCHITECTURE.md        layout rules
├── DEVELOPING.md          how to add an API, permissions, tests, common mistakes
├── SECURITY.md            hardening beyond NestJS and its env switches
├── .env.example           every environment variable
├── requirements.txt / requirements-dev.txt   dependencies
└── pytest.ini, .pre-commit-config.yaml       test and commit-time checks
```

Where does my change go? New route: `controller/`. Business rule: `service/`. New query:
`repository/`. New table or column list: `entity/`. New request field or validation: `dto/`.
Something every module needs (auth, error format): `app/common/`.

## Commands (like the `nest` CLI)

    python manage.py g module invoices     # new module: controller, service, repository, entity, dto, module
    python manage.py dev --db              # run locally with a disposable Postgres
    python manage.py check                 # architecture rules
    python manage.py test tests/test_x.py  # run tests
    python manage.py --help                # all commands (seed, secrets, check-env)

## Run

    python -m venv .venv
    .venv\Scripts\python -m pip install -r requirements-dev.txt
    # set the variables listed in .env.example
    .venv\Scripts\python -m uvicorn --factory app.main:create_app --port 3011

Going live? See [PRODUCTION.md](PRODUCTION.md) (secrets, env checks, AI key smoke test).

## Test

`TEST_DATABASE_URL` must point to a **disposable** database with the TypeORM
migrations applied; the tests insert rows and do not remove them. Set `NEST_URL`
to compare every response with NestJS on the same database. Without these the
tests are skipped.

For the comparison, NestJS and pytest need the same values:

| NestJS | pytest |
|---|---|
| `JWT_SECRET=local-diff-test-secret` | (fixed in `tests/scenario.py`) |
| `MAIL_HOST=127.0.0.1 MAIL_PORT=3901` | `TEST_SMTP_PORT=3901` (the tests run the mail sink) |
| `MAIL_FROM_ADDRESS=noreply@example.test` | the same |
| `RSA_PRIVATE_KEY=<a throwaway key>` | `TEST_RSA_KEY=<path to that PEM file>` |

**Start NestJS with every outside-service key set to empty** (`ANTHROPIC_API_KEY`,
`GEMINI_API_KEY`, payment, SMS and storage keys). It reads `.env.development`, and
ordinary actions such as completing an appointment call AI providers in the background.
NestJS also writes uploaded test files under its own `public/` folder.

    .venv\Scripts\python -m pytest

## Blood Bank

Port of `modules-tenant/blood-bank`; the tables belong to the TypeORM migrations. Shared code is in
`app/core/blood_bank/`, routes in `app/modules/blood_bank_<area>/`.

## Permission catalogue

After permissions or plan features change in the NestJS backend, regenerate:

    cd E:\hims\backend
    npx tsx "E:\hims new\backend-fastapi\scripts\export_constants.ts"

## Before real traffic

- Run with the same `TZ` as NestJS: some columns hold local time.
- The rate limit is per process.
- `request.client` is the proxy's address unless uvicorn gets `--forwarded-allow-ips`.

## Disposable test database

    .venv\Scripts\python scripts\test_db.py <empty dir>        # prints the URL
    # in the NestJS backend, with DB_* pointing at it:
    npx tsx src/database/RunMigrations.ts

## Known differences from NestJS

- Departments: saving does not push the live "setup guide" update.
- Import reads `.csv`, `.xlsx` and `.xls` like SheetJS does (file content decides the reader;
  CSV text without a BOM is read as latin-1, as NestJS does). Date strings typed in CSV follow
  SheetJS's own date rules; a very unusual layout could still differ.
- E-mail HTML is byte-identical to NestJS when `MJML_NODE_MODULES` points at a `node_modules`
  folder holding `mjml` (and `node` is on the path, or `MJML_BIN` names it). Without them it
  falls back to `mrml` (same text and links, different markup).
- Live pushes (websocket, SSE from other services), several patient and staff messages, and
  the setup-guide refresh are not sent yet. PDFs and most AI routes are not ported.
- `/public/*` is served as NestJS does (no sign-in, same headers and error bodies; checked in
  `tests/test_public_files.py`), except that svg/html files also carry
  `X-Content-Type-Options: nosniff` and `Content-Security-Policy: default-src 'none';
  style-src 'unsafe-inline'; sandbox` (deliberate, against stored XSS).
- Stricter on purpose: file paths cannot leave the clinic's upload folder; the journey
  message templates of another clinic's patient answer 404; procedure sign-off and stock
  deduction lock the row; the admin dashboard and AI usage check the tenant subdomain.

## Behaviour copied from NestJS that looks wrong

Kept so the port matches; fix both sides together if wanted.

- Consultation services, procedures and packages: a record that already has a department cannot change or clear it. The update reports success and the old department stays.
- GST & Taxes: `ratePercent: null` on PATCH sets 0% and passes it on to services.
- Branches: `isActive: null` or `isPrimary: null` on update answers 500.
- Appointments: a referral cannot be reassigned once a doctor is set; the follow-up list
  `sortBy=referralDate` ascending sorts descending.
- Booking: two requests at once can use one package sitting; `assignedDoctorId` is not
  checked against the clinic.
- Patients: education canvas accepts an HTML file sent as an image and serves it from
  `/public` (stored XSS); prescription upload does not check whose appointment it is.
- A TypeORM save may never move `updatedAt`; ports differ on this and it is still to be
  checked (the comparison tests hide the field).
- Many lists have no tie-break, so rows with equal sort values can swap between calls.
