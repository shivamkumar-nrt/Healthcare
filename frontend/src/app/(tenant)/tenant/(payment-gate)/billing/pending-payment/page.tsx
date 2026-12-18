import { buildSeoMetadata } from "@/lib/seo";
import { PendingPaymentGatePage } from "@/components/tenant/features/billing/PendingPaymentGatePage";

export const metadata = buildSeoMetadata({
  title: "Pending Payment",
  description: "Securely access pending payment in Klinivate EMR.",
  isProtected: true,
});

export default function RoutePage() {
  return <PendingPaymentGatePage />;
}

