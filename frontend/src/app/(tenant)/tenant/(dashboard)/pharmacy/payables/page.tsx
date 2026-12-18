import { buildSeoMetadata } from "@/lib/seo";
import { PayablesPage } from "@/components/tenant/features/pharmacy/PayablesPage";

export const metadata = buildSeoMetadata({
  title: "Purchase Bills",
  description:
    "Supplier bills, ageing, statements, payments and rate comparison in the Pharmacy workspace of Klinivate EMR.",
  isProtected: true,
});

export default function RoutePage() {
  return <PayablesPage />;
}
