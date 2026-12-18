import { buildSeoMetadata } from "@/lib/seo";
import { ViewSupplierPage } from "@/components/tenant/features/pharmacy/ViewSupplierPage";

export const metadata = buildSeoMetadata({
  title: "Supplier Details",
  description: "Review and manage supplier details in the Pharmacy workspace of Klinivate EMR.",
  isProtected: true,
});

export default function RoutePage() {
  return <ViewSupplierPage />;
}

