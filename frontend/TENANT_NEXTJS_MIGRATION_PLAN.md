# Tenant Pure Next.js Migration Plan

Date: 2026-03-19
Owner: Tenant frontend migration
Goal: Remove legacy React Router host/workarounds and run tenant dashboard fully on Next.js app router without changing UI behavior.

## 1) Current State (Verified)

- Tenant routes are still mounted via legacy host:
  - `frontend/src/app/(tenant)/tenant/(dashboard)/calendar/schedule-calendar/page.tsx`
  - Uses `LegacyRouteHost`.
- Legacy routing stack still active:
  - `frontend/src/components/tenant/legacy/LegacyRouteHost.tsx`
  - `frontend/src/components/tenant/legacy/generated/legacy-route-registry`
  - `frontend/src/components/tenant/legacy/react-router-compat`
  - `frontend/src/components/tenant/legacy/app/App.tsx` (RouterProvider)
- UI components are now mostly unified to global imports (`@/components/ui/*`) across legacy pages.

## 1.1) Folder Structure (Current vs Target)

### Current (Mixed Legacy + Next)

```text
frontend/
  src/
    app/
      (tenant)/tenant/(dashboard)/**/page.tsx     # Many pages still proxy to LegacyRouteHost
    components/
      ui/*                                         # Global shared UI
      tenant/
        legacy/
          LegacyRouteHost.tsx
          generated/legacy-route-registry/*
          react-router-compat/*
          app/
            App.tsx                                # React RouterProvider root
            routes.tsx
            pages/tenant/**                        # Actual tenant page implementations
```

### Target (Pure Next.js)

```text
frontend/
  src/
    app/
      (tenant)/
        tenant/
          (dashboard)/
            layout.tsx                             # Tenant dashboard provider + shell
            calendar/schedule-calendar/page.tsx
            opd/appointments/page.tsx
            patients/**/page.tsx
            support/**/page.tsx
            settings/**/page.tsx
            ...                                    # All tenant routes, no legacy host
    components/
      ui/*                                         # Single UI source of truth
      tenant/
        features/
          schedule/*
          patients/*
          support/*
          settings/*
          ...                                      # Next-native feature components/hooks
        shared/*
```

### Folders to Remove at Final Cutover

```text
frontend/src/components/tenant/legacy/LegacyRouteHost.tsx
frontend/src/components/tenant/legacy/generated/legacy-route-registry/*
frontend/src/components/tenant/legacy/react-router-compat/*
frontend/src/components/tenant/legacy/app/App.tsx
frontend/src/components/tenant/legacy/app/routes.tsx
frontend/src/components/tenant/legacy/app/components/ui/*   # remove UI bridge/re-export layer
```

## 2) Non-Negotiables

- No UI regression (pixel and behavior parity).
- No route regression (existing URLs must keep working).
- No feature regression (forms, interactions, sidebars, quick actions).
- One component system (global `@/components/ui/*`).

## 3) Migration Strategy (Safe + Incremental)

Use **module-by-module cutover** to avoid breaking everything at once.

### Phase A: Schedule Module First (Pilot)

Scope:
- `calendar/schedule-calendar`
- Related schedule pages under tenant dashboard.

Tasks:
1. Create Next-native page wrappers that render migrated schedule components directly (no `LegacyRouteHost`).
2. Move schedule components from legacy app to Next-native feature folder (or keep temporary location but remove `react-router` dependency).
3. Replace `react-router` hooks in schedule scope:
   - `useNavigate` -> `useRouter` / `router.push`
   - `useParams` -> `useParams` from `next/navigation`
   - `useLocation` -> `usePathname` + `useSearchParams`
   - `useOutletContext` -> explicit props/context provider in Next layout
4. Keep same UI and existing interaction logic.
5. Add route parity checks for all schedule URLs.

Exit criteria:
- Schedule pages run without `LegacyRouteHost`.
- No visual/behavior mismatch in schedule flows.

### Phase B: Remaining Tenant Modules (Repeat)

Order recommendation:
1. OPD/appointments/schedule
2. Patients
3. Support
4. Settings/team
5. Pharmacy/Lab/Insurance/IPD/etc.

Per module repeat same pattern:
- Cut Next-native routes
- Remove `react-router` dependencies
- Verify route + UI parity

### Phase C: Decommission Legacy Routing

After all modules migrate:
1. Remove `LegacyRouteHost` usage from all tenant pages.
2. Remove `legacy-route-registry` and `react-router-compat`.
3. Remove tenant legacy `App.tsx` and related router setup.
4. Delete dead legacy routing utilities.

## 4) Architecture Target

- Routing: Next.js app router only (`frontend/src/app/(tenant)/tenant/...`).
- Navigation: `next/navigation` only.
- UI: `@/components/ui/*` only.
- Shared contexts: Next-compatible providers in tenant dashboard layout.
- Tenant feature code location: `frontend/src/components/tenant/features/*` (no `legacy` dependency).

## 5) Risks and Controls

Risk: Hidden dependence on `useOutletContext` in legacy pages.
Control: Add `TenantDashboardContext` provider in Next layout and migrate consumers module-wise.

Risk: URL mismatch during cutover.
Control: Maintain exact route paths and test each moved route manually.

Risk: Silent UX regressions.
Control: screenshot-based parity checks for each migrated page.

## 5.1) Shadcn Init + Component Migration Safety

Objective: prevent accidental overrides of existing customized UI components.

### Current Status

- `frontend/components.json` is now added manually (safe setup, no init side effects).
- Many components already exist under `frontend/src/components/ui/*`.

### Rules (Must Follow)

1. Do not run `shadcn init` in this repo (it can mutate globals/theme/UI files).
2. Never use `--overwrite` while adding components.
3. Treat existing `src/components/ui/*` files as source of truth.
4. If a new shadcn component is needed:
   - add only missing component files,
   - manually merge required changes,
   - do not auto-replace existing files.
5. Do not use re-export bridge pattern in tenant legacy UI files, e.g.:
   - `export * from '../../../../../ui/sheet'`
6. Import global UI directly in pages/components:
   - `@/components/ui/*`
7. No deep relative traversal imports (`../../..`) in tenant migration work.
   - Use aliases only:
     - `@/components/*`
     - `@/lib/*`
     - `@/hooks/*`
     - `@/app/*` (only when truly needed)

### If `components.json` Is Missing Again

Create it manually (do not init), then use add commands:

```bash
# from frontend/
npx shadcn@latest add <component-name>
```

### Safe Commands

From `frontend`:

```bash
npx shadcn@latest add <component-name>
```

If prompt says file already exists:
- select `No` (do not overwrite).

### Before/After Install Checklist

Before:
- confirm clean working tree for UI files.
- snapshot important UI files if needed.

After:
- review changed files manually.
- run lint: `npm run lint`.
- verify impacted pages visually.

### Optional Guardrail

Add a team convention:
- Any PR that changes `src/components/ui/*` must explicitly mention:
  - why change is needed,
  - which pages were visually re-verified.

## 6) Tomorrow Start Checklist (Fresh Chat)

1. Confirm branch and clean working tree.
2. Start with **Phase A / Schedule** only.
3. Replace `schedule-calendar/page.tsx` legacy host usage with direct Next component rendering.
4. Migrate any schedule page `react-router` hooks to `next/navigation`.
5. Run lint + route smoke test for schedule URLs.

## 7) Suggested Command Checklist

- Search legacy host usage:
  - `rg "LegacyRouteHost" frontend/src/app/(tenant)/tenant`
- Search react-router dependencies in tenant legacy:
  - `rg "from \"react-router\"" frontend/src/components/tenant/legacy/app/pages/tenant`
- Run lint:
  - `npm run lint` (from `frontend`)

## 8) Definition of Done (Final)

- Tenant dashboard works fully on Next.js routes.
- No tenant page requires `LegacyRouteHost`.
- No tenant page imports from `react-router`.
- UI parity maintained.
- Legacy routing layer removed.

## 9) Current Progress Snapshot (2026-03-20)

- Dashboard app-route scope is now legacy-host free:
  - `total page.tsx routes scanned`: `196`
  - `LegacyRouteHost refs`: `0`
  - `@/components/tenant/legacy*` imports in dashboard app routes: `0`
- Latest migrated feature wave:
  - `AllMediaPage` moved to Next-native feature path:
    - `src/components/tenant/features/media/AllMediaPage.tsx`
  - Repointed routes:
    - `src/app/(tenant)/tenant/(dashboard)/administration/media/page.tsx`
    - `src/app/(tenant)/tenant/(dashboard)/media/all-media/page.tsx`
- This keeps URL behavior unchanged while removing dashboard dependency on legacy media page wiring.
- Legacy shell decommission progress:
  - `LegacyRouteHost` is now `patient | clinic` only (tenant domain removed).
  - `tenantLegacyRoutes` removed from generated legacy registry.
  - `legacy-route-registry.tsx` now contains only patient + clinic route maps/imports.
  - `legacy/app/routes.tsx` no longer includes the `tenant-dashboard` route tree.
  - `react-router-compat.tsx` tenant-dashboard/schedule alias rewrite logic removed (compat navigation now pass-through).
  - `legacy/app/routes.tsx` import section cleaned: removed dead tenant-dashboard module imports; only admin + patient + clinic imports remain.
  - Removed unreachable legacy tenant dashboard component files:
    - `legacy/app/components/TenantDashboardLayout.tsx`
    - `legacy/app/components/TenantDashboardHome.tsx`
    - `legacy/app/components/TenantLiveChat.tsx`
    - `legacy/app/components/PharmacyPOS.tsx`
  - Removed orphan legacy router entrypoints:
    - `legacy/app/App.tsx`
    - `legacy/app/routes.tsx`
  - Removed orphan legacy admin-router components:
    - `legacy/app/components/DashboardLayout.tsx`
    - `legacy/app/components/DashboardHome.tsx`
    - `legacy/app/components/LoginPage.tsx`
    - `legacy/app/components/OtpVerificationPage.tsx`
    - `legacy/app/components/ErrorBoundary.tsx`
    - `legacy/app/components/RedirectToDashboard.tsx`
  - Removed additional orphan legacy components:
    - `legacy/app/components/AllDoctorsScheduleCalendar.tsx`
    - `legacy/app/components/SystemSettings.tsx`
  - Removed unreachable legacy page groups (non patient/clinic-frontend):
    - `legacy/app/pages/account/*`
    - `legacy/app/pages/cms/*`
    - `legacy/app/pages/communications/*`
    - `legacy/app/pages/crm/*`
    - `legacy/app/pages/media/*`
    - `legacy/app/pages/onboarding/*`
    - `legacy/app/pages/plans/*`
    - `legacy/app/pages/subscriptions/*`
    - `legacy/app/pages/support/*`
    - `legacy/app/pages/tenants/*`
    - `legacy/app/pages/users/*`
    - `legacy/app/pages/LandingPage.tsx`
