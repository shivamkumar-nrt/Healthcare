import { buildSeoMetadata } from "@/lib/seo";
import { CompliancePage } from "@/components/tenant/features/pharmacy/CompliancePage";

export const metadata = buildSeoMetadata({
  title: "Compliance",
  description:
    "Schedule H1 register and batch recall tracing in the Pharmacy workspace of Klinivate EMR.",
  isProtected: true,
});

export default function RoutePage() {
  return <CompliancePage />;
}
