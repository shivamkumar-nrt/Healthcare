import { notFound } from "next/navigation";
import { TenantFrontendLayout } from "@/components/tenant/features/clinic-frontend/TenantFrontendLayout";
import { ClinicPublicProvider } from "@/components/tenant/features/clinic-frontend/clinic-public-context";
import {
  getServerPublicBranches,
  getServerPublicClinicSettingsOrNull,
  getServerPublicCmsNavigation,
} from "@/services/clinic-public.server";

export default async function LandingLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const [settings, branches] = await Promise.all([
    getServerPublicClinicSettingsOrNull(),
    getServerPublicBranches(),
  ]);
  if (!settings) {
    notFound();
  }

  return (
    <ClinicPublicProvider settings={settings} branches={branches}>
      <TenantFrontendLayout navigation={await getServerPublicCmsNavigation()}>
        {children}
      </TenantFrontendLayout>
    </ClinicPublicProvider>
  );
}
