import { buildSeoMetadata } from "@/lib/seo";
import { ExpiryManagementPage } from "@/components/tenant/features/pharmacy/ExpiryManagementPage";

export const metadata = buildSeoMetadata({
  title: "Batches & Expiry",
  description:
    "Track batches by expiry and quarantine expired stock in the Pharmacy workspace of Klinivate EMR.",
  isProtected: true,
});

export default function RoutePage() {
  return <ExpiryManagementPage />;
}
