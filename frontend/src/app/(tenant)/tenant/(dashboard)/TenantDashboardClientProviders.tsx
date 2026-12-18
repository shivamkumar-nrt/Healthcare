"use client";

import { Suspense } from "react";
import type { ReactNode } from "react";
import { TenantDashboardLayout } from "@/components/tenant/dashboard/shell/TenantDashboardLayout";
import { RoleProvider } from "@/components/tenant/dashboard/contexts/RoleContext";
import { ThemeProvider } from "@/components/tenant/dashboard/contexts/ThemeContext";
import { TenantDashboardProvider } from "@/components/tenant/dashboard/tenant-dashboard-context";
import {
  PatientDetailModalHost,
  PatientDetailModalProvider,
} from "@/components/tenant/features/patients/patient-detail-modal-context";
import { PatientFormModalProvider } from "@/components/tenant/features/patients/patient-form-modal-context";

export function TenantDashboardClientProviders({
  children,
}: {
  children: ReactNode;
}) {
  return (
    <ThemeProvider>
      <RoleProvider>
        <TenantDashboardProvider>
          {/* Inside the record's provider, so the record can open the intake
              form over itself — its Edit action needs the form, and not the
              other way round. */}
          <PatientDetailModalProvider>
            <PatientFormModalProvider>
              <Suspense fallback={null}>
                <TenantDashboardLayout>{children}</TenantDashboardLayout>
              </Suspense>
              {/* The record dialog itself, drawn under the form's provider so
                  the profile inside it can open Edit over itself. */}
              <PatientDetailModalHost />
            </PatientFormModalProvider>
          </PatientDetailModalProvider>
        </TenantDashboardProvider>
        {/* Toasts come from the root layout's Toaster; a second one here
            showed every dashboard toast twice. */}
      </RoleProvider>
    </ThemeProvider>
  );
}
