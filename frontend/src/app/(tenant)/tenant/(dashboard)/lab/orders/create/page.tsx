import { buildSeoMetadata } from "@/lib/seo";
import { CreateLabOrderPage } from "@/components/tenant/features/lab/CreateLabOrderPage";

export const metadata = buildSeoMetadata({
  title: "Create Order",
  description: "Review and manage create order in the Lab workspace of Klinivate EMR.",
  isProtected: true,
});

export default function RoutePage() {
  return <CreateLabOrderPage />;
}

