import { buildSeoMetadata } from "@/lib/seo";
import { AddSupplierPage } from "@/components/tenant/features/pharmacy/AddSupplierPage";

export const metadata = buildSeoMetadata({
  title: "Create Supplier",
  description: "Review and manage create supplier in the Pharmacy workspace of Klinivate EMR.",
  isProtected: true,
});

export default function RoutePage() {
  return <AddSupplierPage />;
}

