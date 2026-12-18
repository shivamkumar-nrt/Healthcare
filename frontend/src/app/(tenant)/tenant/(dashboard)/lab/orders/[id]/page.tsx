import { buildSeoMetadata } from "@/lib/seo";
import { ViewLabOrderPage } from "@/components/tenant/features/lab/ViewLabOrderPage";

export const metadata = buildSeoMetadata({
  title: "Order Details",
  description: "Review and manage order details in the Lab workspace of Klinivate EMR.",
  isProtected: true,
});

export default function RoutePage() {
  return <ViewLabOrderPage />;
}

