import type { ReactNode } from "react";
import { RenderApp } from "@/components/shared/RenderApp";
import { TenantDashboardClientProviders } from "./TenantDashboardClientProviders";

export const dynamic = "force-dynamic";

// No session probe here on purpose: the Next proxy already validates the
// session for this request, and the backend authorizes every API call. The
// old profile fetch discarded its result and only burned the tenant's
// rate-limit budget on every page view.
export default function DashboardLayout({
  children,
}: {
  children: ReactNode;
}) {
  return (
    <RenderApp>
      <TenantDashboardClientProviders>{children}</TenantDashboardClientProviders>
    </RenderApp>
  );
}
