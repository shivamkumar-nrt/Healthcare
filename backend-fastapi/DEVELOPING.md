# Developing the FastAPI backend

Layout rules and the request pipeline are in `ARCHITECTURE.md`. Reference module (copy its style): `app/modules/departments/`.

## Quick start

```
python -m venv .venv && .venv\Scripts\activate      # Linux/macOS: source .venv/bin/activate
pip install -r requirements-dev.txt
python scripts/dev.py            # creates .env (random JWT_SECRET) and runs uvicorn --reload on :3011
python scripts/dev.py --db       # same, plus a DISPOSABLE empty Postgres (apply migrations to it yourself)
```
Use only a local or throwaway database. Never point `.env` or tests at production data.

## Where does X go?

| I want to...                                   | Put it in                                         |
|-----------------------------------------------|---------------------------------------------------|
| add/change a URL, its permission, status code | `controller/<m>_controller.py`                    |
| business rule, uniqueness check, transaction  | `service/<m>_service.py`                          |
| any SQL (`text(`, `.execute(`)                | `repository/<m>_repository.py` only               |
| table name, column lists, sort/search/filter  | `entity/<m>_entity.py`                            |
| request body rules, import row limits         | `dto/<m>_dto.py`                                  |
| wire the module into the app                  | `module.py` (exports `router`; loader finds it)   |
| helper used by several modules (pdf, mail...) | `app/core/`                                       |
| auth, permission, validation, envelope, errors| `app/common/` (rarely edited)                  |
| big module, more code                         | more files in the same layer folders, e.g. `service/<m>_billing_service.py` |

## Add an API

Generator (recommended):
```
python scripts/new_module.py lab_tests                    # --table other_name, --dry-run to preview
python scripts/check_architecture.py --strict --folders
cp tests/templates/module_test_template.py tests/test_lab_tests.py   # edit FEATURE/BASE/BODY
```
It prints the `CREATE TABLE` it assumes (id, tenantId, name, description, isActive, createdAt,
updatedAt, deletedAt). Add that as a migration, seed the permissions
`tenant:lab_tests:read|create|update|delete`, then edit entity/dto/repository for your real columns.
It refuses to overwrite an existing module. No registration step: the loader in `app/main.py` serves every
`app/modules/<name>/module.py`.

Manual: create `module.py`, the five layer folders each with an empty `__init__.py`, then one file per layer.
Flow of one request (departments):
```python
# controller: parse, guard, call, wrap
@router.get("/{department_id}")
def get_department(department_id: str, request: Request, user: User = Depends(READ)):
    data = service.get_department(request.app.state.engine, user.tenant_id, _department_id(department_id))
    return success(data, "Department retrieved successfully")
# service: logic + transaction     -> with engine.begin() as conn: ... repo.insert(conn, values)
# repository: SQL only             -> conn.execute(text("SELECT ..."), {"tenant": tenant_id})
```
Import services as `from app.modules.<m>.service import <m>_service as service` and repositories as `... as repo`.

## Permission keys

`require_permission("tenant:<feature>:<action>")` from `app.common.guards.permission_guard`. Several keys
= any one is enough (departments: `require_permission("admin:user:read", "tenant:departments:read")`).
No arguments = signed-in only. Define each guard once at the top of the controller (`READ`, `CREATE`...)
and use `Depends(READ)`. Permission rows live in the `permissions` table; a role gets them via `role_permissions`.

## Validation

Declare a schema in `dto/`, apply in the controller:
```python
DEPARTMENT_BODY = {"name": String(120, required=True, min_length=2), "isActive": Boolean(), ...}
dto = validate(await read_json(request), DEPARTMENT_BODY)    # unknown fields and bad types give 400
```
Available: `String`, `Boolean`, `Number`, `Rule(test, message)`, `Checks` (`app/common/pipes/validation.py`).
Always `await read_json(request)`, never `request.json()`.

## Pagination

Entity declares a `Config` (columns, sortable, searchable, filterable, default_sort); the repository calls
`paginate(conn, query, PAGINATION, select=..., source="departments d", where=[SCOPED], params=...)`;
the controller passes `parse_query(request)` and returns `paginated(rows, meta, links, message)`.
Clients use `?page=&limit=&sortBy=name:DESC&search=...&filter.isActive=true`.
Only columns listed in the Config can be sorted/filtered, which is what keeps user input out of SQL.

## Errors

Raise, never return: `from app.common.filters.errors import bad_request, not_found, forbidden, unauthorized, ApiError`.
`raise not_found("Department not found")` -> 404, `bad_request("...")` -> 400, `ApiError(409, "...")` for others.
Filters turn these (and validation/unhandled errors) into the standard error body. Never build error JSON by hand.

## Response envelope

`success(data, "Message")` for one item/object, `paginated(rows, meta, links, "Message")` for lists
(`app/common/interceptors/response.py`). Dates through `iso_utc(value)`. Do not return bare dicts.

## Tenancy (security-critical)

Every query on tenant data filters by the caller's clinic: `user.tenant_id` comes from the verified token,
never from the request body or URL. Use the entity's `SCOPED` (`d."tenantId" = :tenant AND d."deletedAt" IS NULL`)
in selects and `WHERE id = :id AND "tenantId" = :tenant` in updates/deletes. A row from another clinic must
look like it does not exist (404). Validate ids with `is_uuid` before using them.
SQL always uses bound parameters (`:name`), never f-strings with user input.

## Testing

```
python -m pytest -q                          # DB tests skip themselves when no database is set
python -m pytest tests/test_new_module.py    # generator tests, no DB needed
export TEST_DATABASE_URL="postgresql://postgres:@127.0.0.1:<port>/postgres"   # migrated, disposable DB
python -m pytest tests/test_departments.py
```
- `python scripts/test_db.py <empty dir>` starts a disposable Postgres and prints its URL (`--stop` to stop). Migrations must be applied.
- `TEST_RSA_KEY` is a path to a PEM FILE (not the key text); only auth tests need it.
- `NEST_URL` (NestJS on the same DB) is OPTIONAL: it compares responses with NestJS. New modules do not need it.
- Template: `tests/templates/module_test_template.py`; helpers `tests/harness.py` (`director_clinic`, `Recorder`) and `tests/scenario.py`.
- Test the 403 (no permission), the 404 for another clinic's row, validation 400s, and the happy path.

## Naming rules

- Module folder: `snake_case`, plural noun (`lab_tests`); URL `/api/v1/lab-tests` (kebab-case); permission feature = module name.
- Files: `<module>_<layer>.py` inside the layer folder. Never `router.py`, never layer files at module root.
- Functions in service: `list_x`, `get_x`, `create_x`, `update_x`, `delete_x`; renaming one means updating every caller (other modules, tests).
- Constants UPPER_CASE (`PAGINATION`, `SCOPED`, `DEPARTMENT_BODY`); JSON keys camelCase as the DB columns are.

## Debugging tips

- `python scripts/check_architecture.py --strict --folders` says exactly which file broke a rule.
- 403 for everyone: the role lacks the permission row/grant, or the clinic's plan lacks the feature.
- 401 on every call: `JWT_SECRET` differs from the one that signed the token.
- A route missing: module has no `module.py`, or `module.py` does not export `router`.
- Run one test with output: `python -m pytest tests/test_x.py -x -q -s`.
- A generic 500: look at the uvicorn log; unhandled errors are logged with a traceback but the client only sees a generic message.

## Common mistakes

1. SQL in a service or controller (`text(`, `.execute(`). Move it to the repository.
2. Forgetting `"tenantId" = :tenant` on an UPDATE/DELETE/SELECT.
3. Taking tenant id from the request instead of `user.tenant_id`.
4. Building SQL with f-strings of user values (only constants like `TABLE`/`SELECT` may be interpolated).
5. `request.json()` instead of `await read_json(request)`; skipping `validate(...)`.
6. Blocking DB work directly in an `async def` route: use `await run_in_threadpool(service.fn, ...)` (or a plain `def` route).
7. Raising bare `HTTPException`/returning custom error dicts instead of the `ApiError` helpers.
8. Returning raw rows (UUID/datetime objects): convert with `str(id)` and `iso_utc(...)`.
9. Changing a service function signature without updating its callers and tests.
10. Pointing `.env`/`TEST_DATABASE_URL` at real data.
