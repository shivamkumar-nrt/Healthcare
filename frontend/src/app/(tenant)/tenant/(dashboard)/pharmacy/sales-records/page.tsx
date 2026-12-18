import { buildSeoMetadata } from "@/lib/seo";
import { SalesRecordsPage } from "@/components/tenant/features/pharmacy/SalesRecordsPage";

export const metadata = buildSeoMetadata({
  title: "Sales Records",
  description: "Review and manage sales records in the Pharmacy workspace of Klinivate EMR.",
  isProtected: true,
});

export default function Page() {
  return <SalesRecordsPage />;
}

