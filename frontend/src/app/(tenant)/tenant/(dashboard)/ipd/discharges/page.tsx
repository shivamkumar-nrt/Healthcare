import { buildSeoMetadata } from "@/lib/seo";
import { DischargeListPage } from "@/components/tenant/features/ipd/DischargeListPage";

export const metadata = buildSeoMetadata({
  title: "Discharges",
  description: "Review and manage discharges in the IPD workspace of Klinivate EMR.",
  isProtected: true,
});

export default function Page() {
  return <DischargeListPage />;
}

