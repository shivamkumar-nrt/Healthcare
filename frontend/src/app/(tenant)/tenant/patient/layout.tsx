"use client";

import { Suspense } from "react";
import { usePathname } from "next/navigation";
import { RenderApp } from "@/components/shared/RenderApp";
import { RenderAuthShell } from "@/components/shared/RenderAuthShell";
import { PatientLayout } from "@/components/tenant/features/patient-portal/PatientLayout";
import { PatientPortalProvider } from "@/components/tenant/features/patient-portal/patient-portal-context";
import {
  isPatientAuthPortalPath,
  isPatientPublicPortalPath,
} from "@/lib/patient-portal-paths";

export default function PatientPortalLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const isPatientAuthRoute = isPatientAuthPortalPath(pathname);

  // Legal pages are open to everyone, so they render without the portal
  // shell (which needs a signed-in patient).
  if (isPatientAuthRoute || isPatientPublicPortalPath(pathname)) {
    return <RenderAuthShell>{children}</RenderAuthShell>;
  }

  return (
    <RenderApp>
    <PatientPortalProvider>
      {/* Every portal page now renders the shared desktop shell, which reads
          `?tenantSlug` through useSearchParams() — that needs a suspense
          boundary or the production build fails on the whole route group. */}
      <Suspense fallback={null}>
        <PatientLayout>{children}</PatientLayout>
      </Suspense>
    </PatientPortalProvider>
    </RenderApp>
  );
}
