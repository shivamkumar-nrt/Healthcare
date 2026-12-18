import { buildSeoMetadata } from "@/lib/seo";
import { LabOrdersPage } from "@/components/tenant/features/lab/LabOrdersPage";

export const metadata = buildSeoMetadata({
  title: "Orders",
  description: "Review and manage orders in the Lab workspace of Klinivate EMR.",
  isProtected: true,
});

export default function RoutePage() {
  return <LabOrdersPage />;
}

