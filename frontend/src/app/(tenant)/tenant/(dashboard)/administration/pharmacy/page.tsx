import { buildSeoMetadata } from "@/lib/seo";
import { TenantPharmacySettings } from "@/components/tenant/features/settings/TenantPharmacySettings";

export const metadata = buildSeoMetadata({
  title: "Pharmacy",
  description: "Choose who runs the pharmacy, hospital-wide and per branch, in the Administration workspace of Klinivate EMR.",
  isProtected: true,
});

export default function Page() {
  return <TenantPharmacySettings />;
}
