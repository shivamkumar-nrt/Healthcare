import { buildSeoMetadata } from "@/lib/seo";
import { AddMedicinePage } from "@/components/tenant/features/pharmacy/AddMedicinePage";

export const metadata = buildSeoMetadata({
  title: "Create Medicine",
  description: "Review and manage create medicine in the Pharmacy workspace of Klinivate EMR.",
  isProtected: true,
});

export default function RoutePage() {
  return <AddMedicinePage />;
}

