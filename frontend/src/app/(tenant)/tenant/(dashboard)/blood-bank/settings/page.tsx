import { Suspense } from "react";
import { buildSeoMetadata } from "@/lib/seo";
import { BloodBankSettingsPage } from "@/components/tenant/features/blood-bank/BloodBankSettingsPage";

export const metadata = buildSeoMetadata({
  title: "Blood Bank Settings",
  description: "Configure Blood Bank settings, blood banks, masters and donation interval rules in Klinivate EMR.",
  isProtected: true,
});

export default function Page() {
  return (
    <Suspense fallback={null}>
      <BloodBankSettingsPage />
    </Suspense>
  );
}
