# Backend architecture

Layered like NestJS / Spring. Behaviour is identical to the NestJS backend; only the file layout differs.

```
app/
  common/            cross-cutting request pipeline (NestJS order)
    guards/             throttle, JWT auth, tenant match, permission, subscription
    interceptors/       response envelope (success/paginated), body limit
    filters/            exception handlers (ApiError, validation, HTTP, unhandled)
    pipes/              request validation, pagination/query parsing
  core/                 shared domain helpers used by many modules (pdf, mail, tabular, dto rules ...)
  modules/<name>/
    module.py                         wiring: exports `router` (the loader serves this)
    controller/<name>_controller.py   HTTP routes only: parse request, guard, call service, wrap response
    service/<name>_service.py         business logic only; opens engine connections/transactions
    repository/<name>_repository.py   ALL SQL for the module (text(...), execute); no business rules
    entity/<name>_entity.py           table name, columns, SELECT lists, pagination Config, constants
    dto/<name>_dto.py                 request validation schemas and import-row rules
  main.py               builds the app, installs filters/interceptors, loads each module.py
```

Rules (enforced by `python scripts/check_architecture.py --strict --folders`):

1. A module has `module.py`, a `controller/` and a `service/` folder. No `router.py`.
2. SQL (`text(`, `.execute(`) appears only in repository files.
3. A controller never imports sqlalchemy and holds no business rules.
4. Large modules add more files inside the same layer folders (`service/<name>_billing_service.py`,
   `repository/<name>_billing_repository.py`). Every file lives in exactly one layer folder.
5. `service` public function names and signatures stay the same unless every caller is updated
   (other modules and tests import them).
6. No behaviour change: same routes, permissions, throttles, validation messages, SQL results.

## Developer workflow

Day-to-day how-to (where code goes, adding an API, permissions, testing) is in `DEVELOPING.md`.

- New module: `python scripts/new_module.py <snake_name>` (see DEVELOPING.md).
- Local run: `python scripts/dev.py` (optionally `--db` for a disposable Postgres).
- Checks run by `.pre-commit-config.yaml`:
  `python scripts/check_architecture.py --strict --folders`, ruff, `pytest`.
- Reference module for the final layout: `app/modules/departments/`.
