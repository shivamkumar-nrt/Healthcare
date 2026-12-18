import { buildSeoMetadata } from "@/lib/seo";
import { RefillsPage } from "@/components/tenant/features/pharmacy/RefillsPage";

export const metadata = buildSeoMetadata({
  title: "Refills",
  description:
    "See who is due a refill and who needs a review appointment instead in the Pharmacy workspace of Klinivate EMR.",
  isProtected: true,
});

export default function RoutePage() {
  return <RefillsPage />;
}
