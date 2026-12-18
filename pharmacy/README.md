# Twacha Pharmacy ERP

A standalone Next.js front-end for the pharmacy counter, running against the
Klinivate NestJS backend. It is a separate app from `frontend/` but the same
system: the same tenant, the same users, the same permissions, the same
database.

---

## How it talks to the backend

```
browser ──▶ /api/v1/...  ──▶  src/proxy.ts  ──▶  http://localhost:3010/api/v1/...
                                   │
                                   ├─ reads the httpOnly session cookie
                                   ├─ adds Authorization: Bearer <token>
                                   └─ adds x-tenant-subdomain
```

Three rules follow from that, and the code holds to all three:

- **Browser code never names the backend.** Every request is a relative
  `/api/v1/...` path. The backend origin exists only in `BACKEND_INTERNAL_URL`,
  which is server-side.
- **The page never touches the session token.** It lives in an httpOnly cookie
  the proxy sets on login and clears on logout or on any 401. Nothing in
  `src/` reads it.
- **The tenant comes from the host, not the client.** `xml.localtest.me:3020`
  resolves to tenant `xml`; a bare host falls back to
  `PHARMACY_TENANT_SUBDOMAIN`. A client-supplied tenant header is stripped
  before forwarding.

The cookie is named exactly as the main tenant frontend names it
(`auth_token__<tenant>`), so signing in to either app signs you in to both on
the same host, and signing out of either ends both.

---

## Running it

```bash
npm install
cp .env.example .env.development   # then fill in the values
npm run dev                        # http://localhost:3020
```

The backend must be running on `BACKEND_INTERNAL_URL` (`npm run start:dev` in
`../backend`, which listens on 3010).

| Command | What it does |
| --- | --- |
| `npm run dev` | Dev server on port 3020 |
| `npm run build` | Production build |
| `npm start` | Serve the build on port 3020 |
| `npm run typecheck` | `tsc --noEmit` |
| `npm run lint` | ESLint |

### Environment

| Variable | Side | Purpose |
| --- | --- | --- |
| `PORT` | server | 3020, to stay clear of the frontend (3000) and backend (3010) |
| `BACKEND_INTERNAL_URL` | server | Where the proxy forwards |
| `ROOT_DOMAIN` / `NEXT_PUBLIC_ROOT_DOMAIN` | both | Used to work the tenant out of the host |
| `PHARMACY_TENANT_SUBDOMAIN` | server | Tenant to assume on a bare host such as `localhost` |
| `NEXT_PUBLIC_RSA_PUBLIC_KEY` | browser | Encrypts credentials before they leave the page; must match the backend private key |
| `NEXT_PUBLIC_BASE_PATH` | both (build) | Path the app is mounted under, `/pharmacy` in production; empty in development |
| `NEXT_PUBLIC_EMR_ORIGIN` / `NEXT_PUBLIC_EMR_PORT` | browser (build) | Where sign-out returns the operator; `443` when the EMR sits behind TLS on the same host |

### Docker

The production image is built from `Dockerfile` as the `pharmacy` service of
the repo-root `docker-compose.yml`, alongside the backend, frontend and embedding
service, with values from the root `.env`:

```bash
# from the repo root
docker compose up -d --build            # the whole stack
docker compose up -d --build pharmacy   # just the terminal, on 127.0.0.1:3020
```

`NEXT_PUBLIC_*` values are inlined into the browser bundle, so they are build
args and changing one means rebuilding. The container runs as `node` on a
read-only filesystem, reaches the backend by service name (`http://backend:3010`), and is
meant to sit behind a TLS reverse proxy.

In production it is served from the EMR's own host, at
`https://<tenant>.<root domain>/pharmacy`: the EMR's reverse proxy sends
`/pharmacy` here and everything else to the EMR, so the tenant subdomain and the
session cookie are shared without a cross-origin hop. The EMR's Counter Terminal
tab follows `NEXT_PUBLIC_PHARMACY_TERMINAL_PATH=/pharmacy` in its own build. Any
URL built by hand in this app goes through `src/lib/basePath.ts`; `<Link>`, the
router and `redirect()` apply the base path themselves.

### Signing in

Use a Klinivate clinic account — the same email and password as the main app.
Credentials are RSA-encrypted in the browser, and the backend answers with
either a session or an OTP challenge, which the login screen handles inline.

---

## Layout

```
src/
  proxy.ts               the only place the session and tenant are handled
  app/
    login/               unauthenticated; outside the app shell
    (app)/               everything behind a session
  components/            screens and shared UI
  lib/
    http.ts              fetch + envelope unwrapping + 401 handling
    pharmacyApi.ts       one typed function per backend endpoint
    posTypes.ts          the counter's view of a sellable batch, and pricing
    rbacStore.tsx        session, permissions, active location, GST identity
    toast.tsx            "did that work?", in one place
    useLoadEffect.ts     load-on-mount with a staleness guard
    useTypeahead.ts      debounced lookup whose results follow the term
    format.ts            money, dates, expiry tone
```

### Permissions

Screens ask `hasAccess('CAN_CREATE_POS_BILL')` and similar. Those coarse keys
are mapped to real backend permission slugs in one table in
`src/lib/rbacStore.tsx`. Nothing here is a security boundary — the backend
re-checks every call — it decides what is worth putting on screen, and hides
navigation that would only lead to a 403.

---

## What each screen is backed by

| Screen | Backend |
| --- | --- |
| Dashboard | `pos/sales/dashboard`, `medicines/summary`, `batches`, `transfers/in-transit` |
| POS counter | `pos/checkouts`, `pos/held-bills`, `medicines`, `medicines/:id/batches`, `substitutions/options`, `discount-policies/mine`, `wallet/:patientId` |
| Touch counter | `medicines`, `pos/checkouts` |
| Prescription queue | `prescriptions/pending` |
| Inventory | `batches`, `medicines`, `stock-transactions`, `medicines/:id/stock-adjustments` |
| Purchase | `receipts/direct`, `purchase-returns`, `suppliers` |
| Suppliers | `suppliers` CRUD |
| Returns | `credit-notes`, `purchase-returns`, `write-offs` |
| Indents | `indents`, `department-stores` |
| Open vials | `vials` |
| Transfers | `pharmacies/transfers`, `transfers/in-transit`, `transfers/:id/receive` |
| Schedule H1 | `h1-register`, `recall/trace`, `recall/notify` |
| Refills | `refills/worklist`, `message-templates` |
| Reorder | `reorder-suggestions`, `purchase-orders/from-suggestions` |
| Khata | `reports/patient-credit`, `wallet/:patientId/top-up` |
| Reports | `pos/sales`, `pos/sales/dashboard`, `pos/sales/:id/invoice/pdf` |
| GST | `returns/gstr1`, `returns/gstr3b`, `returns/purchase-register` |
| Tally | `tally/export`, `tally/ledger-map` |
| Expenses | `accounting/vouchers`, `accounting/ledgers` |
| Commissions | `revenue-share/agreements`, `revenue-share/statement` |
| Audit trail | `reports/audit-trail` |
| Settings | `pos/settings`, `discount-policies`, `discount-approval-pin`, `gst-profile`, `roles`, `users` |

---

## Known gaps

- **Collecting an old bill.** The credit ledger can take money as an advance
  against the patient's account, but the API has no way to settle one specific
  outstanding invoice. Until it does, a counter collection is credited to the
  wallet and applied to the next bill.
- **Roles and staff are read-only here.** They are owned by the main Klinivate
  admin app. A second place to edit them is a second place for them to
  disagree.
- **Loose units are not sold.** A line is a whole number of the medicine's
  sales unit, which is what the checkout API accepts. Selling three tablets out
  of a strip needs the strip modelled as ten sellable units in the drug master.
