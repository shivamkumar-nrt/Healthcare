import { buildSeoMetadata } from "@/lib/seo";
import { IPDReportsPage } from "@/components/tenant/features/ipd/IPDReportsPage";

export const metadata = buildSeoMetadata({
  title: "IPD Reports",
  description: "Occupancy, medication chart compliance, doctor visits and billing reports for in-patients in the IPD workspace of Klinivate EMR.",
  isProtected: true,
});

export default function Page() {
  return <IPDReportsPage />;
}
