import { buildSeoMetadata } from "@/lib/seo";
import { TenantPaymentGatewaySettings } from "@/components/tenant/features/settings/TenantPaymentGatewaySettings";

export const metadata = buildSeoMetadata({
  title: "Payment Gateway",
  description: "Review and manage payment gateway in the Administration workspace of Klinivate EMR.",
  isProtected: true,
});

export default function Page() {
  return <TenantPaymentGatewaySettings />;
}

