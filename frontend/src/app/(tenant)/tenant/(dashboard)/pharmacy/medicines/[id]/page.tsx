import { buildSeoMetadata } from "@/lib/seo";
import { ViewMedicinePage } from "@/components/tenant/features/pharmacy/ViewMedicinePage";

export const metadata = buildSeoMetadata({
  title: "Medicine Details",
  description: "Review and manage medicine details in the Pharmacy workspace of Klinivate EMR.",
  isProtected: true,
});

export default function RoutePage() {
  return <ViewMedicinePage />;
}

