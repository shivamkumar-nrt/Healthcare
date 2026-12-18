import { buildSeoMetadata } from "@/lib/seo";
import { PaymentGatewaySettings } from "@/components/admin/pages/settings/PaymentGatewaySettings";

export const metadata = buildSeoMetadata({
  title: "Payment Gateway",
  description: "Manage payment gateway in the Settings area of the admin console.",
  isProtected: true,
});

export default function Page() {
  return <PaymentGatewaySettings />;
}

